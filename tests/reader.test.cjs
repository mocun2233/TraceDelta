'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {Readable} = require('node:stream');
const zlib = require('node:zlib');
require('../src/reader.js');
require('../src/parser.js');
const {TDReader,TDParser} = globalThis;
const timestamp = '2026-12-03T06:00:00+08:00';
const meta = {type:'session_meta', payload:{id:'example', cwd:'/合成/例子😀',cli_version:'1.1.0',base_instructions:'PRIVATE'}};
const ctx = {type:'turn_context',payload:{model:'示例模型', effort:'high',developer_instructions:'PRIVATE'}};
const usage = {input_tokens:123, cached_input_tokens:80, output_tokens:22, reasoning_output_tokens:2, other:'PRIVATE'};
const now = {type:'token_usage_record',timestamp,payload:{thread_id:'example',response_id:'r1',usage}};
const old = {type:'event_msg',timestamp,payload:{type:'token_count',info:{last_token_usage:usage}}};
const ll = {type:'event_msg',timestamp,payload:{type:'token_count',info:null,rate_limits:{
  primary:{used_percent:53, window_minutes:300,resets_at:1796900000,secret:'PRIVATE'},secret:'PRIVATE'
}}};
const assistant = {type:'assistant',timestamp,message:{id:'m2',model:'合成模型',
  content:['PRIVATE'],usage:{input_tokens:66,output_tokens:1}}};
const marker = {type:'tracedelta_example',synthetic:true};
const encode = (a,sep='\n')=>Buffer.from(a.map(v=>typeof v==='string'?v:JSON.stringify(v)).join(sep));
async function run(chunks, opts) {
  const p=TDParser.create();
  p.startFile();
  const reader=await TDReader.read(chunks,p,opts);
  const result=p.finish();
  assert.equal(result.stats.lines,reader.lines);
  assert.equal(result.stats.oversized,reader.oversized);
  return {...result,reader};
}

test('逐字节分块、用户态复用同一缓冲区、中英字符和 emoji、BOM、CRLF 与无换行结尾',async()=>{
  const src=Buffer.concat([Buffer.from('\ufeff'),encode([marker,meta,ctx,now,old,ll,assistant],'\r\n')]);
  async function* reused(){
    const b=new Uint8Array(1);
    for(const c of src){b[0]=c;yield b}
  }
  const got=await run(reused());
  assert.deepEqual(got,await run([src]));
  assert.equal(got.reader.example,true);
  assert.equal(got.reader.bytes,src.length);
  assert.equal(got.reader.lines,7);
  const c=got.rows.find(r=>r.provider==='Codex');
  assert.deepEqual([c.project,c.model,c.input,c.read,c.output],['/合成/例子😀','示例模型',43,80,22]);
  assert.equal(got.rows.length,2);
  assert.equal(got.stats.invalid,0);
});

test('保留旧快照、空 info 限额、Claude 和 Codex；审计回调不透传正文',async()=>{
  const events=[];
  const result=await run([encode([meta,ctx,old,ll,assistant,now,'{"type":"user","message":"PRIVATE"}'])],
    {onEvent:e=>events.push(e)});
  assert.deepEqual(events.map(e=>e.type),['session_meta','turn_context','event_msg','event_msg','token_usage_record']);
  assert.equal(events[3].payload.rate_limits.primary.used_percent,53);
  assert.equal(events[4].payload.usage.input_tokens,123);
  assert.doesNotMatch(JSON.stringify(events),/PRIVATE/);
  assert.equal(result.rows.length,2);
  const codex=await run([encode([meta,ctx,old,assistant])],{codexOnly:true});
  assert.equal(codex.rows.length,1);
  assert.equal(codex.rows[0].read,80);
});

test('120 MiB 单行跨 1,920 个块只记录一次超限，之后的正常用量不受影响',async()=>{
  const block=Buffer.alloc(65536,97);
  const prefix='{"timestamp":"2026-10-10T00:00:00Z","ordinal":2,"type":"response_item","payload":{"type":"function_call_output","output":"';
  async function* make(){
    yield encode([meta,ctx,prefix]);
    for (let i=0;i<1920;i++)yield block;
    yield Buffer.from('"}}\r');
    yield Buffer.from('\n');
    yield encode([now]);
  }
  let checked=0;
  const {rows,reader,stats}=await run(make(),{check(){checked++}});
  assert.ok(checked>=1924);
  assert.equal(rows.length,1);
  assert.equal(rows[0].input,43);
  assert.equal(reader.lines,4);
  assert.equal(reader.maxLineBytes,120*1024*1024+prefix.length+4);
  assert.equal(reader.oversizedIgnored,1);
  assert.equal(reader.oversized,1);
  assert.equal(stats.invalid,1);
});

test('按 UTF-16 单位而非字节截断，中英边界行分别计数，末行可超限',async()=>{
  const max=4194304;
  const head='{"type":"session_meta","payload":{"id":"a","pad":"',end='"}}';
  const huge=Buffer.from(head+'新'.repeat(max-head.length-end.length)+end);
  const opts={check(){}};
  const {reader,stats}=await run([huge.subarray(0,1),huge.subarray(1),Buffer.from('\r\n'),huge,Buffer.from(' ')],opts);
  assert.equal(reader.lines,2);
  assert.equal(reader.oversized,1);
  assert.equal(reader.oversizedIgnored,0);
  assert.equal(stats.invalid,1);
  assert.equal(stats.ignored,1);
});

test('坏 UTF-8、截断、空行各自计数，下一行恢复正常读取',async()=>{
  const {reader,stats,rows}=await run([Buffer.from([0xe8,0xb1]),Buffer.from('\n\n{broken\n'),encode([now]),Buffer.from('\n')]);
  assert.equal(stats.invalid,2);
  assert.equal(reader.invalidUtf8,1);
  assert.equal(reader.lines,4);
  assert.equal(rows.length,1);
  assert.equal((await run([new Uint8Array(0)])).reader.lines,0);
});

test('过滤大块非用量输出，不把嵌套 type 当作真实消息类型',async()=>{
  const pad='z'.repeat(2500);
  const other={timestamp,ordinal:2,type:'response_item',payload:{type:'function_call_output',output:pad}};
  const e={type:'event_msg',payload:{type:'item_completed',nested:{type:'token_count',txt:pad}}};
  const outside={payload:{foo:{type:'response_item',txt:pad},...old.payload},timestamp,type:'event_msg'};
  const {reader,rows}=await run([encode([meta,other,e,outside])]);
  assert.equal(reader.fastIgnored,2);
  assert.equal(rows.length,1);
  assert.equal(rows[0].input,43);
});

test('中断信号结束流且不提交未读完的行，损坏上游错误向调用方传递',async()=>{
  let done=false;let n=0;
  async function* endless(){try{while(true)yield Buffer.alloc(30,97)}finally{done=true}}
  await assert.rejects(run(endless(),{check(){if(++n===3)throw Error('stop')}}),/stop/);
  assert.equal(done,true);
  const damaged=async function*(){yield encode([meta,old]);throw Error('partial')};
  await assert.rejects(run(damaged()),/partial/);
  await assert.rejects(run(['invalid']),/字节流/);
});

test('上游 gzip 与 Zstandard 流解压可直接对接，结果与未压缩数据完全一致',async()=>{
  const src=encode([marker,meta,ctx,ll,now,old,assistant]);
  const plain=await run([src]);
  const codecs=[[zlib.gzipSync,zlib.createGunzip]];
  if (typeof zlib.zstdCompressSync === 'function') codecs.push([zlib.zstdCompressSync,zlib.createZstdDecompress]);
  for(const [compress,make] of codecs){
    const compressed=compress(src);
    const bytes=Readable.from([compressed.subarray(0,7),compressed.subarray(7)]).pipe(make());
    assert.deepEqual(await run(bytes),plain);
  }
});

test('合成 12 GiB 以上的流大小不受 32 位计数或旧 512 MiB 上限影响',async()=>{
  // Reuse a single 1 MiB chunk. This exercises boundaries without filling disk.
  const chunk=Buffer.alloc(1024*1024,0x78);
  const prefix=Buffer.from('{"type":"response_item","payload":{"type":"function_call_output","output":"');
  const tail=Buffer.from('"}}\n');
  const rec=encode([now]);
  async function* stream() {
    for(let i=0;i<104;i++){
      yield prefix;
      for(let j=0;j<120;j++)yield chunk;
      yield tail;
    }
    yield rec;
  }
  const {reader,rows}=await run(stream(),{codexOnly:true});
  assert.equal(reader.bytes,104*(prefix.length+120*chunk.length+tail.length)+rec.length);
  assert.equal(reader.oversizedIgnored,104);
  assert.equal(reader.lines,105);
  assert.equal(rows.length,1);
  assert.equal(rows[0].input,43);
});
