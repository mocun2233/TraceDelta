// Build reproducible public fixtures entirely from synthetic events.
'use strict';
const z=require('node:zlib'),fs=require('node:fs'),path=require('node:path');
const {render}=require('./report.cjs');
function example(){
  const end=Date.UTC(2026,7,30,16),parser=TDParser.create({detail:true});
  const rows=[JSON.stringify({type:'tracedelta_example',synthetic:true})];
  const volume=[32,28,44,72,27,0,20,42,97,67,84,61,73,28,39,47,87,122,93,57,27,69,143,81,225,134,59,76,133,82];
  let seed=419,calls=0;
  const rand=n=>((seed=Math.imul(seed,1664525)+1013904223>>>0)%n);
  function put(type,time,payload,ordinal){rows.push(JSON.stringify({timestamp:new Date(time).toISOString(),ordinal,type,payload}))}
  for(let day=0;day<30;day++){
    const t=end-(30-day)*86400000+9*3600000;
    for(const role of ['user','subagent','guardian_review']){
      const id=role+'-'+day;
      const meta={id,cwd:'/fictional/studio',thread_source:role,cli_version:day<15?'0.10.0':'0.11.0'};
      if(role!=='user'){meta.parent_thread_id='user-'+day;meta.subagent_history_start_ordinal=3}
      put('session_meta',t,meta,0);
      if(role!=='user')put('session_meta',t,{id:'user-'+day,thread_source:'user'},1);
      const count=Math.floor(volume[day]*(role==='user'?1:role==='subagent'?(day===24?.75:.34):.16));
      const effort=role==='guardian_review'?'low':['medium','high','high','xhigh','ultra'][day%5];
      put('turn_context',t,{model:role==='guardian_review'?'codex-auto-review':'sample-engine',effort},3);
      for(let n=0;n<count;n++){
        const moment=t+n*18500+rand(1000)+(n>=count/2?5*3600000:0);
        const cached=10000+rand(91000);
        const root='task-'+day+'-'+(day===24?1:Math.floor(n/55));
        const usage={input_tokens:cached+300+rand(2400)+(n===Math.ceil(count/2)?65000:0),cached_input_tokens:cached,output_tokens:100+rand(470)};
        put('token_usage_record',moment,{thread_id:id,turn_id:id+'-'+n,root_turn_id:root,response_id:'example-'+calls++,usage},4+n*2);
        const h=n>=count/2?1:0;
        put('event_msg',moment+20,{type:'token_count',info:null,rate_limits:{limit_id:'codex',
          primary:{window_minutes:300,used_percent:Math.min(100,Math.floor((moment-t-h*5*3600000)/20000)),resets_at:(t+(5+h*5)*3600000)/1000},
          secondary:{window_minutes:10080,used_percent:Math.floor(day%7*12+(moment-t)/3600000),resets_at:(end-(30-7*(Math.floor(day/7)+1))*86400000)/1000}}},5+n*2);
      }
    }
  }
  parser.startFile();rows.forEach(x=>parser.line(x));
  const text=rows.join('\n')+'\n',compressed=z.zstdCompressSync(Buffer.from(text));
  const io={bytes:compressed.length,expanded:Buffer.byteLength(text),files:1,compressed:1,biggest:compressed.length,
    maxLineBytes:rows.reduce((max,line)=>Math.max(max,Buffer.byteLength(line)),0)};
  return {text,compressed,data:TDInsights.report(parser.finish(),end,io,true)};
}
module.exports=example;
if(require.main===module){
  const out=process.argv[2]||'examples';fs.mkdirSync(out,{recursive:true});
  const {compressed,data}=example();
  fs.writeFileSync(path.join(out,'synthetic.jsonl.zst'),compressed,{flag:'wx'});
  fs.writeFileSync(path.join(out,'synthetic.html'),render(data),{flag:'wx'});
}
