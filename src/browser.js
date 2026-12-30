(() => {
  'use strict';
  const allowed = /\.(?:jsonl|ndjson)(?:\.(?:zst|zstd|gz|gzip))?$/i;
  async function* chunks(file,progress,check){
    const block=1024*1024;
    for(let i=0;i<file.size;i+=block){
      check();
      const b=new Uint8Array(await file.slice(i,i+block).arrayBuffer());
      if(b.length!==Math.min(block,file.size-i))throw Error('文件读取不完整');
      await progress(b.length);
      yield b;
    }
  }
  async function* gzip(input){
    if(typeof DecompressionStream==='undefined')throw Error('请使用支持 gzip 的现代浏览器。');
    const it=input[Symbol.asyncIterator]();
    const stream=new ReadableStream({
      async pull(controller){const p=await it.next();if(p.done)controller.close();else controller.enqueue(p.value)},
      cancel(){return it.return?.()}
    }).pipeThrough(new DecompressionStream('gzip'));
    const r=stream.getReader();
    try{for(;;){const {value,done}=await r.read();if(done)break;yield value}}
    finally{await r.cancel().catch(()=>{});r.releaseLock()}
  }
  async function load(list,check=()=>{},progress=()=>{}){
    const files=list.filter(f=>allowed.test(f.name));
    if(!files.length)throw Error('请选择 .jsonl 或 .ndjson，会话日志也可以用 Zstandard 或 gzip 压缩。');
    const size=files.reduce((s,f)=>s+f.size,0);
    const parser=TDParser.create({detail:true});
    const io={files:files.length,compressed:0,bytes:size,expanded:0,biggest:0,oversizedIgnored:0,maxLineBytes:0};
    let samples=0,done=0,last=0;
    for(const [i,f] of files.entries()){
      check();parser.startFile();
      const compressed=/\.(zst|zstd|gz|gzip)$/i.exec(f.name)?.[1]?.toLowerCase();
      const input=chunks(f,async n=>{
        done+=n;
        if(performance.now()-last>70||done===size){
          progress(i+1,files.length,done,size);
          await new Promise(r=>setTimeout(r,0));last=performance.now();check();
        }
      },check);
      try{
        const stream=!compressed?input:compressed.startsWith('z')?TDZstd.decode(input):gzip(input);
        const stat=await TDReader.read(stream,parser,{check});
        if(stat.example)samples++;
        io.compressed+=Number(!!compressed);
        io.biggest=Math.max(f.size,io.biggest);io.expanded+=stat.bytes;
        io.oversizedIgnored+=stat.oversizedIgnored;io.maxLineBytes=Math.max(io.maxLineBytes,stat.maxLineBytes);
      }catch(e){
        check();
        throw Error('第 '+(i+1)+' 个文件读取失败。'+(compressed?'请核对压缩格式、完整性和解码窗口。':'请检查本地文件权限。')+' 已保留上一批结果。');
      }
    }
    check();
    if(samples&&samples!==files.length)throw Error('请分开导入示例和其他日志。');
    return {parsed:parser.finish(),io,samples,skipped:list.length-files.length};
  }
  globalThis.TDBrowser={load};
})();
