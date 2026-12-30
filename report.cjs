#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),z=require('node:zlib');
require('./src/parser.js');require('./src/reader.js');require('./src/insights.js');
const extensions=/\.(?:jsonl|ndjson)(?:\.zst|\.zstd|\.gz|\.gzip)?$/i;
function inventory(dirs,end,native=true){
  const out=[],seen=new Set(),start=end-30*86400000,cut=new Date(start-86400000).toISOString().slice(0,10);
  function visit(p,arch,depth){
    if(seen.has(p))return;
    seen.add(p);
    const st=fs.lstatSync(p);
    if(st.isSymbolicLink())return;
    if(st.isDirectory()){
      for(const e of fs.readdirSync(p,{withFileTypes:true})){
        if(e.isDirectory()&&(!native||/^\d{2,4}$/.test(e.name)))visit(path.join(p,e.name),arch,depth+1);
        if(e.isFile()&&extensions.test(e.name)&&(!native||e.name.startsWith('rollout-')))visit(path.join(p,e.name),arch,depth+1);
      }
    }else if(st.isFile()&&st.size&&extensions.test(p)){
      if(native&&st.mtimeMs<start&&path.basename(p).slice(8,18)<cut)return;
      out.push({path:p,size:st.size,arch,encoding:/\.(?:zst|zstd)$/i.test(p)?'zstd':/\.(?:gz|gzip)$/i.test(p)?'gzip':'plain'});
    }
  }
  for(const d of dirs){
    const p=path.resolve(d);
    if(native&&!fs.existsSync(p))continue;
    visit(p,path.basename(p)==='archived_sessions',0);
  }
  return out;
}
async function scan({dirs=[],end=Date.now(),js=false,progress}={}){
  const home=process.env.CODEX_HOME||path.join(os.homedir(),'.codex');
  const list=inventory(dirs.length?dirs:['sessions','archived_sessions'].map(d=>path.join(home,d)),end,!dirs.length);
  if(!list.length)throw Error('未找到可读的会话日志');
  const parser=TDParser.create({detail:true}),io={files:0,compressed:0,bytes:0,expanded:0,biggest:0,archived:0,oversizedIgnored:0,maxLineBytes:0};
  let examples=0;
  for(const f of list){
    parser.startFile();
    const raw=fs.createReadStream(f.path,{start:0,end:f.size-1,flags:fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0),highWaterMark:1024*1024});
    let bytes=raw;
    try{
      if(f.encoding==='zstd'&&(js||!z.createZstdDecompress)){
        require('./src/zstd.js');bytes=TDZstd.decode(raw);
      }else if(f.encoding!=='plain'){
        const dec=f.encoding==='zstd'?z.createZstdDecompress():z.createGunzip();
        raw.on('error',e=>dec.destroy(e));bytes=raw.pipe(dec);
      }
      const stat=await TDReader.read(bytes,parser,{codexOnly:true});
      if(raw.bytesRead!==f.size)throw Error('short read');
      io.expanded+=stat.bytes;io.oversizedIgnored+=stat.oversizedIgnored;
      io.maxLineBytes=Math.max(io.maxLineBytes,stat.maxLineBytes);
      examples+=Number(stat.example);
    }catch{
      throw Error('第 '+(io.files+1)+' 个文件读取或解压失败（'+f.encoding+'），未写入部分报告。');
    }finally{raw.destroy()}
    io.files++;io.compressed+=Number(f.encoding!=='plain');io.bytes+=f.size;io.biggest=Math.max(io.biggest,f.size);io.archived+=Number(f.arch);
    progress?.(io.files,list.length);
  }
  if(examples&&examples!==list.length)throw Error('请勿混合示例和其他文件');
  return {parsed:parser.finish(),io,demo:examples>0};
}
function render(data){
  const read=name=>fs.readFileSync(path.join(__dirname,'src',name),'utf8');
  return TDTemplate(read('report.html'),read('report.css'),read('report.js'),data);
}
require('./src/template.js');
async function main(){
  const args=process.argv.slice(2);
  if(args.includes('--help')){console.log('node report.cjs [--input DIR_OR_FILE ...] [--end ISO_WITH_TIMEZONE] [--out NEW.html] [--js-zstd]');return}
  let end=Date.now(),out='',js=false;const dirs=[];
  for(let j=0;j<args.length;j++){
    if(args[j]==='--input'&&args[j+1])dirs.push(args[++j]);
    else if(args[j]==='--end'&&args[j+1]){const v=args[++j];end=/T.+(?:Z|[+-]\d\d:\d\d)$/.test(v)?Date.parse(v):NaN}
    else if(args[j]==='--out'&&args[j+1])out=args[++j];
    else if(args[j]==='--js-zstd')js=true;
    else throw Error('参数不正确，运行 node report.cjs --help');
  }
  if(!Number.isFinite(end))throw Error('截止时间须包含时区');
  if(!out)out='TraceDelta-local-'+new Date(end).toISOString().slice(0,19).replace(/:/g,'-')+'.html';
  if(!/\.html$/i.test(out)||fs.existsSync(out))throw Error('请选择尚不存在的 .html 输出文件。');
  const {parsed,io,demo}=await scan({dirs,end,js,progress:(i,n)=>{if(i%100===0||i===n)console.error('Reading '+i+'/'+n)}});
  const data=TDInsights.report(parsed,end,io,demo);
  fs.writeFileSync(out,render(data),{flag:'wx',mode:0o600});
  console.log('已生成本地报告。工作调用 '+data.work.n+' 次，自动审核 '+data.roles[2].n+' 次。');
}
module.exports={scan,render,inventory};
if(require.main===module)main().catch(e=>{console.error(e.code?'文件操作失败（'+e.code+'）':e.message);process.exitCode=1});

