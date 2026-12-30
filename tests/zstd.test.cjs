'use strict';
// Entirely generated inputs. The Node codec is the reference encoder, never the decoder.
const test=require('node:test');
const assert=require('node:assert/strict');
const z=require('node:zlib');
require('../src/zstd.js');

function compress(input,level=3,checksum=1,window=18){
  return z.zstdCompressSync(input,{params:{
    [z.constants.ZSTD_c_compressionLevel]:level,
    [z.constants.ZSTD_c_checksumFlag]:checksum,
    [z.constants.ZSTD_c_windowLog]:window
  }});
}
async function* stream(bytes,stride){
  yield new Uint8Array(0);
  for(let i=0;i<bytes.length;i+=stride)
    yield new Uint8Array(bytes.buffer,bytes.byteOffset+i,Math.min(stride,bytes.length-i));
}
async function unpack(bytes,stride=511){
  const arr=[];
  for await(const block of TDZstd.decode(stream(bytes,stride))){
    assert.ok(block.length<=131072);
    arr.push(block);
  }
  return Buffer.concat(arr);
}
function synthetic(size,alphabet){
  const bytes=Buffer.alloc(size);
  let x=1234567;
  for(let i=0;i<size;i++){
    x=(Math.imul(x,1664525)+1013904223)>>>0;
    bytes[i]=(x>>>16)%alphabet;
  }
  return bytes;
}
test('浏览器 Zstd · 空帧、小帧、二进制、单字节输入与不存在原生解码器',async()=>{
  for(const expected of [Buffer.alloc(0),Buffer.from('测'),synthetic(4123,256),synthetic(2243,7),Buffer.alloc(8080,67)]){
    for(const checksum of [0,1])assert.deepEqual(await unpack(compress(expected,3,checksum),1),expected);
  }
});
test('浏览器 Zstd · 多帧和可跳过帧叠加',async()=>{
  const skip=Buffer.from([0x5e,0x2a,0x4d,0x18,3,0,0,0,3,4,5]);
  const first=synthetic(2100,15);
  const second=Buffer.from('编号｜空文件不是日志内容\n'.repeat(680));
  const file=Buffer.concat([skip,compress(first),skip,compress(second),skip]);
  assert.deepEqual(await unpack(file,7),Buffer.concat([first,second]));
});
test('浏览器 Zstd · 多块、滚动历史、UTF-8 日志、不同压缩等级',async()=>{
  const expected=Buffer.from(Array.from({length:5900},(_,i)=>JSON.stringify({
    type:'event_msg',ordinal:i,timestamp:new Date(1730000000000+1000*i).toISOString(),
    payload:{type:'token_count',info:{last_token_usage:{input_tokens:i+11,cached_input_tokens:i,output_tokens:i%1007}}},
    note:'完全虚构的日志行'
  })).join('\n'));
  for(const level of [-2,1,3,12])assert.deepEqual(await unpack(compress(expected,level,1,16),1223),expected);
});
test('浏览器 Zstd · 多种熵分布及重复表解码',async()=>{
  for(const alphabet of [4,29,127,256]){
    const expected=synthetic(270235,alphabet);
    assert.deepEqual(await unpack(compress(expected,6,1,18),997),expected);
  }
});
test('浏览器 Zstd · 截断、校验异常、未知格式、字典和异常窗口显式失败',async()=>{
  const c=compress(synthetic(9137,31));
  for(const n of [0,3,5,8,c.length>>1,c.length-1]){
    await assert.rejects(unpack(c.subarray(0,n)),/Zstd/);
  }
  const broken=Buffer.from(c);broken[broken.length-1]^=128;
  await assert.rejects(unpack(broken),/校验/);
  await assert.rejects(unpack(Buffer.from('test')),/标识/);
  const magic=Buffer.from([0x28,0xb5,0x2f,0xfd]);
  await assert.rejects(unpack(Buffer.concat([magic,Buffer.from([0x21,1,4])])),/字典/);
  await assert.rejects(unpack(Buffer.concat([magic,Buffer.from([0,0xff])])),/窗口/);
});
test('浏览器 Zstd · 按需消费，不预读后续帧，取消后释放输入流',async()=>{
  let next=false,closed=false;
  async function* source(){
    try {
      yield compress(Buffer.alloc(4096,102));
      next=true;
      yield compress(Buffer.alloc(500,100));
    } finally {closed=true}
  }
  for await(const b of TDZstd.decode(source())){
    assert.equal(b.length,4096);break;
  }
  assert.equal(next,false);assert.equal(closed,true);
});
