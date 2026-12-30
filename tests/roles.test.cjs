'use strict';
// Only synthetic metadata. These tests do not read session files.
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/parser.js');
const when = n => Date.UTC(2026, 11, 26, 1, n);
const header = (id, data = {}, ordinal) => ({
  type: 'session_meta', ordinal, payload: {id, cwd: '/sim/' + id, ...data}
});
const child = (extra = {}) => header('child', {
  parent_thread_id: 'parent', source: {subagent: {thread_spawn: {parent_thread_id: 'parent'}}},
  subagent_history_start_ordinal: 6, ...extra
}, 0);
const turn = (ordinal, model='sample') => ({
  type: 'turn_context', ordinal,
  payload: { model, turn_id: 'turn-01', root_turn_id: 'root-01', effort: 'high' }
});
const u = (n=1) => ({
  input_tokens: 50*n, cached_input_tokens: 40*n, output_tokens: 12*n,
  reasoning_output_tokens: 5*n
});
const direct = (thread, i, ordinal, extra={}) => ({
  type: 'token_usage_record', ordinal, timestamp: when(i),
  payload: {thread_id: thread, response_id: 'response-' + i, usage: u(), ...extra}
});
const budget = (used=23) => ({ limit_id: 'codex',
  primary: { window_minutes: 300, used_percent: used, resets_at: when(240) / 1000 },
  secondary: { window_minutes: 10080, used_percent: 41.5, resets_at: when(9000) }
});
const snap = (i, ordinal, info, limits=budget()) => ({
  type: 'event_msg', ordinal, timestamp: when(i),
  payload: { type: 'token_count', info, rate_limits: limits }
});
function parse(files, detail = true) {
  const p = TDParser.create({detail});
  for (const file of files) {
    p.startFile();
    for (const record of file) p.line(JSON.stringify(record));
  }
  const result = p.finish();
  const {lines, invalid, duplicates, ignored} = result.stats;
  assert.equal(lines, invalid + duplicates + ignored + result.rows.length);
  assert.equal(result, p.finish());
  return result;
}

test('Codex · 子头之后的父头、模型、快照均在继承区，边界后保留子调用', () => {
  const data = [[child(), header('parent',{thread_source:'user'},1), turn(2, 'copied'),
    direct('parent', 1, 3), snap(2, 4, {total_token_usage: u()}), turn(6), direct('child', 3, 7),
    snap(4, 8, {total_token_usage: u()})]];
  const {rows, stats, limits} = parse(data);
  assert.equal(stats.inheritedHeaders, 1);
  assert.equal(stats.inheritedRows, 3);
  assert.equal(stats.shadowed, 1);
  assert.equal(rows.length, 1);
  const r = rows[0];
  assert.deepEqual([r.session,r.project,r.agent,r.role,r.model,r.parent],['child','/sim/child',true,'subagent','sample','parent']);
  assert.deepEqual([r.turn,r.root,r.effort,r.reasoning,r.response],['turn-01','root-01','high',5,'response-3']);
  assert.deepEqual([r.input,r.read,r.output],[10,40,12]);
  assert.equal(limits.length, 2);
  assert.ok(limits.every(l=>l.time===when(4) && l.role==='subagent'));
  const plain = parse(data,false);
  assert.equal(plain.rows[0].role,r.role);
  assert.equal(plain.rows[0].agent,r.agent);
  assert.ok(!Object.hasOwn(plain,'limits'));
  assert.ok(!/turn-01|root-01|high|parent|response-3|copied/.test(JSON.stringify(plain)));
});

test('Codex · 没有 ordinal 的父头按 ID 识别，随后真实新会话仍然可切换', () => {
  for (const n of [undefined, 0]) {
    const files = [[child({subagent_history_start_ordinal:undefined}), header('parent',{},n),
      direct('parent',1),turn(),direct('child',2),header('other'),direct('other',3)]];
    const {rows,stats} = parse(files);
    assert.equal(stats.inheritedHeaders, 1);
    assert.deepEqual(rows.map(r=>[r.session,r.role]),[['child','subagent'],['other','main']]);
    assert.equal(rows[1].effort,'未知');
  }
});

test('Codex · 不同文件乱序，显式 thread_id 与后到头部关联，副本只计一次', () => {
  const events = [header('main'),direct('child',1),direct('main',2),direct('review',3)];
  const rest = [child(),header('parent',{},1),direct('child',1,8),
    header('review',{thread_source:'guardian_review',parent_thread_id:'main'},0),
    direct('review',3,2)];
  for(const order of [[events,rest],[rest,events]]) {
    const {rows,stats} = parse(order);
    assert.equal(stats.duplicates,2);
    assert.deepEqual(rows.map(r=>[r.role,r.project,r.parent]),[
      ['subagent','/sim/child','parent'],['main','/sim/main',''],['review','/sim/review','main']]);
    assert.deepEqual(parse(order,false).rows.map(r=>r.role),['subagent','main','review']);
  }
});

test('Codex · 区分审核、普通 fork、显式工作子代理和独立创建线程', () => {
  const records = [
    [header('a',{forked_from_id:'previous'}),direct('a',1)],
    [header('b',{thread_source:'agent_created_thread'}),direct('b',2)],
    [header('c',{source:'sub_agent'}),direct('c',3)],
    [header('d',{thread_source:'subagent'}),direct('d',4)],
    [header('e',{source:{subagent:'guardian_review'}}),direct('e',5)],
    [header('f'),direct('f',6,1,{model:'codex-auto-review'})],
    [header('g',{source:{sub_agent:{thread_spawn:{parent_thread_id:'a'}}}}),direct('g',7)],
    [header('h',{parent_thread_id:'a'}),direct('h',8)]
  ];
  const {rows} = parse([records.flat()]);
  assert.deepEqual(rows.map(r=>r.role),['main','main','subagent','subagent','review','review','subagent','subagent']);
  assert.equal(rows[6].parent,'a');
  assert.deepEqual(rows.map(r=>r.agent),[false,false,true,true,true,true,true,true]);
});

test('Codex · 无 info 也保留额度，排除其他产品、非法值与重复快照', () => {
  const f = [header('t'),snap(1,1,null),snap(2,2,null,{...budget(),limit_id:'another'}),
    snap(3,3,null,{primary:budget(9).primary}),snap(4,4,null,{primary:budget(-1).primary})];
  const {rows,limits} = parse([f,f]);
  assert.equal(rows.length,0);
  assert.deepEqual(limits,[
    {time:when(1),minutes:300,used:23,reset:when(240),role:'main'},
    {time:when(1),minutes:10080,used:41.5,reset:when(9000),role:'main'},
    {time:when(3),minutes:300,used:9,reset:when(240),role:'main'}
  ]);
});

test('Codex · 旧快照推理值按累计差和重置处理，保持输出包含关系', () => {
  const {rows} = parse([[header('old'),turn(),snap(1,2,{total_token_usage:u(3)}),
    snap(2,3,{total_token_usage:u(5)}),snap(3,4,{total_token_usage:u(1)})]]);
  assert.deepEqual(rows.map(r=>[r.reasoning,r.output]),[[15,36],[10,24],[5,12]]);
});
