'use strict';
// A minimal DOM for the pure offline renderer. All measurements are synthetic.
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {spawnSync}=require('node:child_process');
const path=require('node:path');
const {render}=require('../report.cjs');
const {data}=require('../example.cjs')();

function openReport(lang,locale,d=data){
  const html=render(d,lang);
  const nodes=new Map(), listeners={};
  const staticLabels=Array.from(html.matchAll(/data-zh="([^"]*)" data-en="([^"]*)"/g),m=>({dataset:{zh:m[1],en:m[2]}}));
  function node(){
    return {
      dataset:{}, attrs:{},children:[],textContent:'',
      setAttribute(k,v){this.attrs[k]=v},
      classList:{toggle(){}},
      get innerHTML(){return this.html||''},
      set innerHTML(s){
        this.html=s;
        this.children=Array.from(s.matchAll(/<button[^>]*>/g),([tag])=>{
          const b=node();
          b.dataset.key=tag.match(/data-key="([^"]+)"/)?.[1];
          return b;
        });
      },
      querySelectorAll(){return this.children}
    };
  }
  for(const [,id] of html.matchAll(/\bid="([a-zA-Z]+)"/g))nodes.set(id,node());
  const byId=id=>nodes.get(id);
  const document={
    documentElement:{dataset:{lang:html.match(/data-lang="([^"]+)"/)[1]}},
    getElementById:byId,
    querySelectorAll:()=>staticLabels
  };
  byId('payload').textContent=html.match(/id="payload" type="application\/json">(.+?)<\/script>/)[1];
  const window={addEventListener:(k,fn)=>listeners[k]=fn, print(){}};
  const navigator={language:locale,languages:[locale]};
  vm.runInNewContext(html.match(/<script>([\s\S]+?)<\/script>/)[1],{document,window,innerWidth:1250,navigator});
  const change=lang=>{byId('reportLang').value=lang;byId('reportLang').onchange()};
  return {document,byId,html,staticLabels,change,listeners,navigator};
}

test('Report · browser languages, explicit language and dynamic switching',()=>{
  const r=openReport('auto','zh-TW');
  assert.equal(r.document.documentElement.lang,'zh-CN');
  assert.match(r.byId('summary').innerHTML,/工作调用/);
  assert.ok(r.staticLabels.length>12);
  assert.ok(r.staticLabels.every(n=>n.textContent===n.dataset.zh));
  r.navigator.languages=['fr-FR'];r.listeners.languagechange();
  assert.equal(r.document.documentElement.lang,'en');
  assert.match(r.document.title,/30-day report/);
  assert.match(r.byId('summary').innerHTML,/Work calls/);
  assert.ok(r.staticLabels.every(n=>n.textContent===n.dataset.en));
  r.change('zh');r.listeners.languagechange();
  assert.match(r.document.title,/30 天复盘/);
  assert.equal(openReport('en','zh-CN').document.documentElement.lang,'en');
  assert.equal(openReport('zh','en-GB').document.documentElement.lang,'zh-CN');
  assert.equal(openReport(undefined,'en-GB').document.documentElement.lang,'en');
});

test('Report · preserves values and selected date, metric, reviews and quota window when switching',()=>{
  const r=openReport('zh','en');
  const $=r.byId;
  $('metrics').children[1].onclick();
  $('windows').children[1].onclick();
  $('reviews').onchange({target:{checked:true}});
  $('chart').children[3].onclick();
  const before=$('payload').textContent;
  r.change('en');
  assert.equal($('payload').textContent,before);
  assert.equal($('chart').children[3].attrs['aria-pressed'],'true');
  assert.match($('metrics').innerHTML,/data-key="fresh" class="active"/);
  assert.match($('windows').innerHTML,/data-key="five" class="active"/);
  assert.match($('focus').innerHTML,/Bars include reviews/);
  assert.ok($('focus').innerHTML.includes(data.daily[3].day));
  for(const id of ['summary','metrics','focus','roles','ideas','coverage','tasks','windows','meter','effort','audit']){
    assert.doesNotMatch($(id).innerHTML+$(id).textContent,/\p{Script=Han}/u,id);
  }
  r.change('zh');
  assert.match($('focus').innerHTML,/已叠加审核/);
  assert.equal($('chart').children[3].attrs['aria-pressed'],'true');
  assert.match($('windows').innerHTML,/5 小时窗口/);
});

test('Report · unsupported language, unknown effort and missing observations stay safe and localized',()=>{
  const d={...data,top:[],week:[],five:[],efforts:[{key:'其他或未知',n:1}]};
  const r=openReport('en"><img src=x>','de',d);
  assert.match(r.html,/data-lang="auto"/);
  assert.doesNotMatch(r.html,/<img src=x>/);
  assert.match(r.byId('tasks').innerHTML,/no root task IDs/);
  assert.match(r.byId('meter').innerHTML,/No matching quota snapshots/);
  assert.match(r.byId('effort').innerHTML,/Other or unknown/);
  r.change('zh');
  assert.match(r.byId('meter').innerHTML,/没有对应额度快照/);
});

test('CLI · --help and invalid --lang do not scan the machine',()=>{
  const cli=(...args)=>spawnSync(process.execPath,[path.resolve(__dirname,'../report.cjs'),...args],{
    encoding:'utf8',env:{CODEX_HOME:path.resolve(__dirname,'not-a-log-directory')}
  });
  const help=cli('--help');
  assert.equal(help.status,0);
  assert.match(help.stdout,/--lang auto\|zh\|en/);
  for(const args of [['--lang','fr'],['--lang']]){
    const bad=cli(...args);
    assert.equal(bad.status,1);
    assert.match(bad.stderr,/--lang must be auto, zh or en/);
  }
  const none=cli('--lang','en');
  assert.equal(none.status,1);
  assert.match(none.stderr,/No readable session logs/);
});
