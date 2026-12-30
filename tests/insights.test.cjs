'use strict';
// All events are synthetic. No files, personal sessions or network connections are used.
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/parser.js');
require('../src/insights.js');

const H = 3600000, D = 24 * H;
const end = Date.parse('2026-12-30T09:45:30+08:00');
const start = end - 30 * D, pivot = end - 15 * D;
const metrics = ['n', 'fresh', 'read', 'out'];
const add = rows => Object.fromEntries(metrics.map(k => [k, rows.reduce((s, r) => s + r[k], 0)]));
const row = (time, more = {}) => ({
  provider: 'Codex', time, role: 'main', input: 8, read: 20, write: 0, output: 5,
  effort: 'high', session: 's', root: 'r', ...more
});
const q = (time, used, reset, minutes = 10080) => ({time, used, reset, minutes, role: 'main'});
const run = (rows, limits=[], until=end) => TDInsights.report({rows, limits, stats:{}}, until);

test('报告 · 北京时间整 30 天左闭右开，跨本地午夜拆分，边界两天标为部分日期', () => {
  const midnight = Date.parse('2026-12-01T00:00:00+08:00');
  const times = [start-1, start, midnight-1, midnight, pivot-1, pivot, end-7*D-1, end-7*D, end-1, end];
  const data = run(times.reverse().map(t => row(t)), [
    q(start-1,13,start+D), q(start,20,start+D), q(end-1,24,end+D), q(end,45,end+D)
  ]);
  assert.equal(data.start,start);
  assert.equal(data.end,end);
  assert.equal(data.daily.length,31);
  assert.deepEqual(data.daily.filter(d=>d.partial).map(d=>d.day), ['2026-11-30','2026-12-30']);
  assert.deepEqual([data.daily[0].work.n,data.daily[1].work.n,data.daily.at(-1).work.n],[2,1,1]);
  assert.deepEqual([data.work.n,data.previous.n,data.recent.n,data.recent7.n],[8,4,4,2]);
  assert.deepEqual(data.week.map(w=>w.first),[20,24]);
  assert.deepEqual(add(data.daily.map(x=>x.work)),data.work);
  const cutoff = Date.parse('2026-12-30T00:00:00+08:00');
  const whole = run([row(cutoff-30*D),row(cutoff-1),row(cutoff)],[],cutoff);
  assert.equal(whole.daily.length,30);
  assert.ok(whole.daily.every(d=>!d.partial));
  assert.equal(whole.work.n,2);
});

test('报告 · 主会话、工作子代理和自动审核分别归类，按日、强度及两半窗口合计均守恒', () => {
  const data = run([
    row(pivot-1),
    row(pivot,{role:'review',agent:true,input:300,session:'review'}),
    row(pivot+H,{role:'subagent',agent:true,input:27,effort:'low',session:'child'}),
    row(pivot+H,{role:'main',session:'未知',root:'',read:0}),
    row(end-1,{provider:'Claude Code',input:888888})
  ]);
  assert.deepEqual(data.roles.map(r=>r.n),[2,1,1]);
  assert.deepEqual(data.work,{n:3,fresh:43,read:40,out:15});
  assert.deepEqual(data.all,{n:4,fresh:343,read:60,out:20});
  assert.deepEqual(add(data.roles),data.all);
  assert.deepEqual(add(data.roles.slice(0,2)),data.work);
  assert.deepEqual(add([data.previous,data.recent]),data.work);
  assert.deepEqual(add(data.efforts),data.work);
  for (let i=0;i<3;i++) assert.deepEqual(add(data.daily.map(d=>d.roles[i])),data.roles[i]);
  assert.equal(data.threads,2);
  assert.deepEqual([data.roots,data.mapped,data.top[0].work.n,data.top[0].sub.n],[1,2,2,1]);
  assert.equal(data.top[0].concurrent,3);
});

test('报告 · 从解析到聚合只允许统计量与预设名称，排除自定义模型、强度、目录和所有原 ID', () => {
  const parser = TDParser.create({detail:true});
  parser.startFile();
  const values = ['PRIVATE-SESSION','PRIVATE-ROOT','PRIVATE-TURN','PRIVATE-PARENT','PRIVATE-RESPONSE',
    'PRIVATE-MODEL','PRIVATE-VERSION','PRIVATE-EFFORT','/private/PRIVATE-PATH',
    'PRIVATE-TEXT','PRIVATE-FILE','PRIVATE-PROJECT','PRIVATE-STAT'];
  const [id,root,turn,parent,response,model,version,effort,cwd,secret] = values;
  for (const e of [
    {type:'session_meta',payload:{id,cwd,cli_version:version,parent_thread_id:parent,base_instructions:{text:secret}}},
    {type:'turn_context',payload:{turn_id:turn,root_turn_id:root,model,effort}},
    {type:'token_usage_record',timestamp:pivot,payload:{thread_id:id,response_id:response,model,
      usage:{input_tokens:23,cached_input_tokens:15,output_tokens:5,reasoning_output_tokens:2}}},
    {type:'event_msg',timestamp:pivot,payload:{type:'token_count',rate_limits:{primary:{
      used_percent:20,window_minutes:10080,resets_at:(end+H)/1000}}}}
  ]) parser.line(JSON.stringify(e));
  const parsed = parser.finish();
  assert.equal(parsed.rows[0].root,root);
  assert.equal(parsed.rows[0].model,model);
  assert.equal(parsed.rows[0].effort,effort);
  parsed.stats.custom = 'PRIVATE-STAT';
  const data = TDInsights.report(parsed,end,{files:1,name:'PRIVATE-FILE',bytes:'PRIVATE-PROJECT'},true);
  assert.equal(data.demo,true);
  assert.equal(data.roles[1].n,1);
  assert.equal(data.work.fresh,8);
  assert.equal(data.work.out,5);
  assert.equal(data.top[0].effort,'其他或未知');
  assert.equal(data.efforts[0].key,'其他或未知');
  assert.equal(data.io.files,1);
  assert.equal(data.io.bytes,0);
  for(const marker of values) assert.ok(!JSON.stringify(data).includes(marker));
});

test('报告 · 间隔 4 小时与未缓存输入 5 万均含边界，跨日及起点前基线按会话独立计算', () => {
  const t = Date.parse('2026-12-12T23:15:00+08:00');
  const data = run([
    row(start-4*H,{session:'a'}),
    row(start,{session:'a',input:50000}),
    row(t,{session:'b'}),
    row(t+H,{session:'b',role:'review'}),
    row(t+4*H,{session:'b',input:60000}),
    row(t,{session:'c'}),
    row(t+4*H-1,{session:'c',input:70000}),
    row(t,{session:'d'}),
    row(t+5*H,{session:'d',input:49999,read:200000}),
    row(t,{session:'未知'}),row(t+5*H,{session:'未知',input:80000}),
    row(end-4*H,{session:'e'}),row(end,{session:'e',input:80000})
  ].reverse());
  assert.deepEqual(data.gaps,{n:3,fresh:159999,read:200040,out:15});
  assert.deepEqual(data.bursts,{n:2,fresh:110000,read:40,out:10});
});

test('报告 · 周额度重置时间在 120 秒内抖动时合并，按观测时间排序，下降和超过 100% 的峰值原样保留', () => {
  const reset = end+D;
  const data=run([row(pivot), row(pivot+H)],[
    q(pivot+H,90,reset),
    q(pivot+200,112.5,reset+120000),
    q(pivot+100,100,reset+40000),
    q(pivot,42,reset+90000),
    q(pivot+H+1,98,reset,300),
    q(pivot+H+2,105,reset+1000,300),
    q(pivot+H+3,88,reset+2000,300),
    q(pivot+H+6000,3,reset+120001),
    q(pivot+H+7000,1,reset+7*D),
    q(pivot+H+8000,60,reset,60)
  ]);
  assert.equal(data.week.length,3);
  assert.deepEqual(data.week[0],{start:pivot,end:pivot+H,first:42,last:90,max:112.5,count:4,hit:pivot+100});
  assert.equal(data.week[1].hit,0);
  assert.deepEqual(data.top[0].meter,[42,90]);
  assert.equal(data.five.length,1);
  assert.deepEqual([data.five[0].max,data.five[0].last,data.five[0].hit],[105,88,pivot+H+2]);
});

test('报告 · 跨重置、窗口读数倒退或只有单次观测时不显示任务区间额度差', () => {
  const jobs = [row(pivot), row(pivot+H)];
  for(const points of [
    [q(pivot,30,end),q(pivot+H,51,end+7*D)],
    [q(pivot,30,end),q(pivot+H,19,end)],
    [q(pivot,30,end)],
    []
  ]) assert.ok(!Object.hasOwn(run(jobs,points).top[0],'meter'));
});

test('报告 · 根任务达到 100 次计为重型，榜单截断不改变根任务总数与已匹配数', () => {
  const rows=[];
  for (let i=0;i<12;i++) {
    const calls=i===0?100:i===1?99:1;
    for (let j=0;j<calls;j++)rows.push(row(pivot+j,{root:'r-'+i,role:j%2?'subagent':'main'}));
  }
  const data=run(rows);
  assert.equal(data.heavy,1);
  assert.equal(data.heavyCalls,100);
  assert.equal(data.mapped,209);
  assert.equal(data.roots,12);
  assert.equal(data.top.length,10);
  assert.equal(data.top[0].sub.n,50);
  assert.equal(data.top[0].work.n,100);
  assert.equal(data.top[1].work.n,99);
});

test('报告 · 窗口为空、只有审核或其他工具时拒绝产生误导报告，溢出计数也会中止', () => {
  for(const rows of [[],[row(end)],[row(pivot,{role:'review'})],[row(pivot,{provider:'Claude Code'})]]) {
    assert.throws(()=>run(rows), /Codex/);
  }
  assert.throws(()=>run([row(pivot,{input:Number.MAX_SAFE_INTEGER})]), /安全/);
});
