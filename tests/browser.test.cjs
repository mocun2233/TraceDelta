// SPDX-License-Identifier: MIT
// All inputs are generated here. No disk files, network or browser session.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {File, Blob} = require('node:buffer');
const zlib = require('node:zlib');
require('../src/parser.js');
require('../src/reader.js');
require('../src/zstd.js');
require('../src/browser.js');
const {load} = globalThis.TDBrowser;
const MiB = 1024 * 1024;
const stamp = '2026-12-10T11:23:45Z';
const marker = {type: 'tracedelta_example', synthetic: true};
const header = (id, extra = {}) => ({
  type: 'session_meta', ordinal: 0, payload: {id, cwd:'/demo/模拟', ...extra}
});
const record = (id, ordinal = 3) => ({
  type: 'token_usage_record', timestamp: stamp, ordinal,
  payload: {thread_id: id, response_id: 'response-' + id, model: 'sample',
    usage: {input_tokens: 250, cached_input_tokens: 200, output_tokens: 10}}
});
const lines = (...items) => Buffer.from(items.map(e => JSON.stringify(e)).join('\n') + '\n');
const encode = (body, ext) => /^(?:gz|gzip)$/i.test(ext) ? zlib.gzipSync(body)
  : /^(?:zst|zstd)$/i.test(ext) ? zlib.zstdCompressSync(body) : body;
const file = (name, text) => new File([encode(text, name.split('.').at(-1))], name);

test('浏览器导入 · 混合明文、gzip 和 JS Zstd 后的角色、额度、去重与进度', async () => {
  const main = lines(header('main'), record('main'));
  const child = lines(
    header('child',{parent_thread_id:'main', thread_source:'subagent', subagent_history_start_ordinal:3}),
    {...header('main'),ordinal:1}, record('main',2), record('child'),
    {type:'event_msg',ordinal:4,timestamp:stamp,payload:{type:'token_count',info:null,
      rate_limits:{limit_id:'codex',primary:{used_percent:23,window_minutes:300,resets_at:1800000000}}}}
  );
  const review = lines(header('audit',{thread_source:'guardian_review'}), record('audit'), record('audit'));
  const inputs = [file('a.JSONL',main), file('b.ndjson.GZIP',child), file('c.jsonl.zstd',review)];
  const progress = [];
  const {parsed, io, skipped, samples} = await load(inputs, undefined, (...args)=>progress.push(args));
  assert.equal(skipped,0);
  assert.equal(samples,0);
  assert.equal(io.files,3);
  assert.equal(io.compressed,2);
  assert.equal(io.bytes,inputs.reduce((s,f)=>s+f.size,0));
  assert.equal(io.expanded,main.length+child.length+review.length);
  assert.equal(io.biggest,Math.max(...inputs.map(f=>f.size)));
  assert.equal(io.maxLineBytes,Math.max(...[main,child,review].flatMap(b=>
    b.toString().split('\n').map(l=>Buffer.byteLength(l)))));
  assert.deepEqual(progress.at(-1),[3,3,io.bytes,io.bytes]);
  assert.ok(progress.every(([i,n,done,total],j)=>i<=n && done<=total &&
    (!j || progress[j-1][2]<done)));
  assert.deepEqual(parsed.rows.map(r=>[r.session,r.role,r.input,r.read,r.output]).sort(), [
    ['audit','review',50,200,10],['child','subagent',50,200,10],['main','main',50,200,10]
  ]);
  assert.deepEqual(parsed.limits.map(w=>[w.role,w.used,w.minutes]),[['subagent',23,300]]);
  assert.equal(parsed.stats.inheritedHeaders,1);
  assert.equal(parsed.stats.inheritedRows,1);
  assert.equal(parsed.stats.duplicates,1);
  assert.equal(parsed.stats.lines,10);
  assert.equal(parsed.stats.invalid,0);
});

test('浏览器导入 · 压缩后的示例标记仍有效，拒绝与无标记日志混用', async () => {
  const a=file('a.jsonl.zst',lines(marker,header('a'),record('a')));
  const b=file('b.ndjson.gz',lines(marker,header('b'),record('b')));
  const regular=file('c.ndjson',lines(header('c'),record('c')));
  const result=await load([a,b]);
  assert.equal(result.samples,2);
  assert.equal(result.parsed.rows.length,2);
  for(const list of [[a,regular],[regular,b]])await assert.rejects(load(list),/分开导入/);
  assert.equal((await load([regular])).samples,0);
});

test('浏览器导入 · 跳过无关扩展名，绝不读取其内容或计入字节数', async () => {
  let touches=0;
  const unsupported=['notes.txt','report.json','other.zst','archive.tar.gz','a.ndjson.zip','a.jsonl.gz.bak']
    .map(name=>({name,size:999,slice(){touches++;throw Error('unexpected read')}}));
  await assert.rejects(load(unsupported),/jsonl/);
  const good=file('sample.jsonl',lines(header('x'),record('x')));
  const result=await load([...unsupported,good]);
  assert.equal(touches,0);
  assert.equal(result.skipped,unsupported.length);
  assert.equal(result.io.bytes,good.size);
  assert.equal(result.io.files,1);
});

test('浏览器导入 · 第二个压缩文件截断时整批失败，旧统计保持不变', async () => {
  const first=file('first.jsonl',lines(header('first'),record('first')));
  const previous=await load([first]);
  const saved=JSON.stringify(previous);
  for(const ext of ['gz','zst']){
    const bytes=encode(lines(header('b'),record('b')),ext);
    const broken=new File([bytes.subarray(0,bytes.length-2)],'truncated.jsonl.'+ext);
    await assert.rejects(load([first,broken]),/第 2 个文件读取失败/);
    const intact=file('intact.ndjson.'+ext,lines(header('b'),record('b')));
    const next=await load([intact]);
    assert.deepEqual(next.parsed.rows.map(r=>r.session),['b']);
    assert.equal(JSON.stringify(previous),saved);
  }
});

test('浏览器导入 · 取消时停止后续分块，透传取消信号', async () => {
  let calls=0;
  const chunk=new Blob([new Uint8Array(MiB)]);
  const input={name:'abort.jsonl',size:MiB*5,slice(){calls++;return chunk}};
  const stopped=new Error('stop');
  await assert.rejects(load([input],()=>{if(calls)throw stopped}),e=>e===stopped);
  assert.equal(calls,1);
});

test('浏览器导入 · 文件选择后长度变化时拒绝短读', async () => {
  const bytes=lines(header('x'),record('x'));
  const input={name:'modified.jsonl',size:bytes.length+1,slice:()=>new Blob([bytes])};
  await assert.rejects(load([input]),/第 1 个文件读取失败/);
});

test('浏览器导入 · 虚拟 File 超过 512 MiB，按需分片，保留超长行后的用量', async () => {
  const blocks=513;
  const first=Buffer.alloc(MiB,97);
  first.write('{"type":"response_item","payload":{"type":"function_call_output","output":"');
  const firstBlob=new Blob([first]);
  const blockBlob=new Blob([Buffer.alloc(MiB,97)]);
  const endBlob=new Blob(['"}}\n',lines(header('end'),record('end'))]);
  let calls=0;
  // The virtual file stores two blocks and a tail. File.slice returns a real
  // Blob, so the adapter must handle the same asynchronous reads as the UI.
  class VirtualFile extends File {
    get size(){return blocks*MiB+endBlob.size}
    arrayBuffer(){throw Error('whole-file read')}
    slice(start,end){
      assert.equal(start,calls*MiB);
      assert.ok(end-start<=MiB);
      calls++;
      return start===0?firstBlob:start===blocks*MiB?endBlob:blockBlob;
    }
  }
  const input=new VirtualFile([],'huge.jsonl');
  const {io,parsed}=await load([input]);
  assert.equal(calls,blocks+1);
  assert.equal(io.bytes,input.size);
  assert.equal(io.expanded,input.size);
  assert.equal(io.biggest,input.size);
  assert.equal(io.maxLineBytes,blocks*MiB+3);
  assert.equal(io.oversizedIgnored,1);
  assert.equal(parsed.stats.oversized,1);
  assert.equal(parsed.stats.lines,3);
  assert.deepEqual(parsed.rows.map(r=>[r.session,r.input]),[['end',50]]);
});
