// Bundle in a single, inspectable HTML file. All inputs are public source files.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,'src',name),'utf8');
const inline=name=>JSON.stringify(read(name)).replace(/</g,'\\u003c');
const modules=['i18n','parser','reader','zstd','browser','analysis','insights','template','demo','app'];
const js='globalThis.TDReportPage=(data,lang)=>TDTemplate('+['report.html','report.css','report.js'].map(inline).join(',')+',data,lang);\n'+modules.map(k=>read(k+'.js')).join('\n');
new vm.Script(js);new vm.Script(read('report.js'));
if(/<\/script/i.test(js))throw Error('Unescaped closing tag');
const html=read('shell.html').replace('/*STYLE*/',()=>read('style.css')).replace('/*JS*/',()=>js);
const out=path.resolve(process.argv[2]||'TraceDelta.html');
if(fs.existsSync(out)&&fs.readFileSync(out,'utf8')!==html)throw Error('File exists. Choose another path, e.g. node build.cjs next.html');
if(!fs.existsSync(out))fs.writeFileSync(out,html,{flag:'wx'});
console.log('Build OK');
