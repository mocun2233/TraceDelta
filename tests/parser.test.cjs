'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/parser.js');

const when = i => new Date(Date.UTC(2026, 11, 1, 12, i)).toISOString();
const codex = (input, cached, output) => ({
  input_tokens: input, cached_input_tokens: cached,
  output_tokens: output, total_tokens: input + output
});
const count = (i, sum, last) => ({
  type: 'event_msg', timestamp: when(i), payload: {type: 'token_count',
    info: {total_token_usage: sum, last_token_usage: last}}
});
const meta = id => ({type: 'session_meta', payload: {id, cwd: '/tmp/example', cli_version: '0.180.0'}});
const modern = (i, id, usage) => ({
  type: 'token_usage_record', timestamp: when(i), payload: {
    thread_id: 't1', response_id: id, usage, model: 'example-model', thread_token_usage: usage
  }
});
const claude = (id, usage) => ({
  type: 'assistant', timestamp: when(0), requestId: 'req' + id, sessionId: 'sample',
  message: { id: 'msg' + id, model: 'example-claude', usage }
});
function parse(...files) {
  const p = TDParser.create();
  for (const rows of files) {
    p.startFile();
    for (const row of rows) p.line(row == null || typeof row === 'string' ? row : JSON.stringify(row));
  }
  const output = p.finish();
  assert.equal(p.finish(), output);
  const {lines, invalid, ignored, duplicates} = output.stats;
  assert.equal(lines, invalid + ignored + duplicates + output.rows.length);
  return output;
}
const numbers = r => [r.input, r.read, r.write, r.output];

// 以下均为合成测试数据。复用公开 Issue 中的数值，用于校验手算结果。
test('Claude · 跨文件副本、分段响应和末尾全零快照仅算一次', () => {
  // https://github.com/anthropics/claude-code/issues/95555
  const full = {input_tokens: 2, cache_creation_input_tokens: 977, cache_read_input_tokens: 316685,
    output_tokens: 5175, cache_creation: {ephemeral_1h_input_tokens: 977, ephemeral_5m_input_tokens: 0}};
  const x = {...claude('x', full), isSidechain: true, version: '2.1.237', cwd: '/demo'};
  const {rows, stats} = parse([claude('x', {...full, output_tokens: 3}), x],
    [{...x, sessionId: 'fork'}, claude('x', {input_tokens: 0, output_tokens: 0})]);
  assert.equal(stats.duplicates, 3);
  assert.deepEqual(rows, [{provider: 'Claude Code', time: Date.parse(when(0)), model: 'example-claude',
    version: '2.1.237', project: '/demo', session: 'sample', agent: true,
    input: 2, read: 316685, write: 977, output: 5175}]);
});

test('Claude · 合成消息、无用元数据与正文不进入结果，无 ID 时可识别完整副本', () => {
  const x = {type: 'assistant', timestamp: when(1), message: {
    usage: {input_tokens: 10}, content: [{text: 'PRIVATE-PROMPT'}]}, instructions: 'PRIVATE-OTHER'};
  const {rows, stats} = parse([x, {type: 'user', content: 'PRIVATE-USER'},
    {...x, message: {...x.message, model: '<synthetic>'}}], [x]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].project, '未知');
  assert.equal(rows[0].session, '未知');
  assert.equal(stats.duplicates, 1);
  assert.equal(stats.ignored, 2);
  assert.ok(!JSON.stringify({rows, stats}).includes('PRIVATE'));
});

test('Codex · 显式本次值不叠加累计量，缓存读和思考量均不重复入账', () => {
  // https://github.com/openai/codex/issues/67148
  const sum = {...codex(3024977, 2986624, 8657), reasoning_output_tokens: 184};
  const last = {...codex(173406, 172928, 4130), reasoning_output_tokens: 9};
  const ctx = {type: 'turn_context', payload: {model: 'sample', cwd: '/demo'}};
  const {rows, stats} = parse([meta('t'), ctx, count(1, sum, last), count(2, sum, last)]);
  assert.equal(stats.duplicates, 1);
  assert.deepEqual(rows, [{provider: 'Codex', time: Date.parse(when(1)), model: 'sample',
    version: '0.180.0', project: '/demo', session: 't', agent: false,
    input: 478, read: 172928, write: 0, output: 4130}]);
});

test('Codex · 分文件乱序导入按线程重排、累计差分、重置及重复快照', () => {
  const a = count(1, codex(110, 100, 2));
  const b = count(2, codex(160, 120, 5));
  const c = count(3, codex(30, 25, 4));
  const {rows, stats} = parse([meta('t'), b, c], [meta('t'), a, b], [meta('t'), count(4, codex(30, 25, 4))]);
  assert.deepEqual(rows.map(numbers), [[10, 100, 0, 2], [30, 20, 0, 3], [5, 25, 0, 4]]);
  assert.equal(stats.duplicates, 2);
  assert.equal(stats.resets, 1);
});

test('Codex · 本次值可补充累计值中断，不污染其他线程、其他文件', () => {
  const x = meta('sub');
  x.payload.source = {subagent: {thread_spawn: {}}};
  const {rows} = parse([x, count(1, codex(100, 20, 1)), count(2, null, codex(20, 10, 2)),
    count(3, codex(140, 50, 5)), meta('main'), count(4, codex(140, 50, 5))],
    [count(5, codex(80, 60, 5))]);
  assert.deepEqual(rows.map(numbers), [
    [80, 20, 0, 1], [10, 10, 0, 2], [0, 20, 0, 2], [90, 50, 0, 5], [20, 60, 0, 5]
  ]);
  assert.deepEqual(rows.map(r => r.agent), [true, true, true, false, false]);
  assert.equal(rows[4].project, '未知');
});

test('Codex · 新版逐响应和旧版同时写入优先逐响应，response_id 跨文件去重', () => {
  // https://github.com/openai/codex/blob/main/codex-rs/protocol/src/protocol.rs#L2685
  const u = codex(350, 125, 8);
  const r = modern(1, 'resp1', u);
  const {rows, stats} = parse([meta('t1'), count(1, u, u), r, modern(2, 'resp2', u)],
    [meta('t1'), r], [meta('t2'), count(3, u)]);
  assert.equal(stats.shadowed, 1);
  assert.equal(stats.duplicates, 2);
  assert.deepEqual(rows.map(x => x.session), ['t1', 't1', 't2']);
  assert.deepEqual(rows.map(numbers), Array(3).fill([225, 125, 0, 8]));
});

test('Codex · 无文件头的节选也不叠加逐响应，初次仅有单次值时建立累计基线', () => {
  const u = codex(40, 30, 2);
  const {rows, stats} = parse([count(1, u, u), modern(1, 'r', u)],
    [meta('t2'), count(2, null, u), count(3, codex(70, 40, 5))]);
  assert.deepEqual(rows.map(numbers), [[10, 30, 0, 2], [10, 30, 0, 2], [20, 10, 0, 3]]);
  assert.equal(stats.shadowed, 1);
});

test('Codex · 子线程排除继承上下文，解析器不会遗留元数据或对话内容', () => {
  const m = meta('t1');
  Object.assign(m.payload, {subagent_history_start_ordinal: 4, thread_source: 'subagent',
    base_instructions: {text: 'PRIVATE-INSTRUCTIONS'}});
  const u = codex(200, 110, 15);
  const {rows} = parse([m, {...modern(1, 'a', u), ordinal: 3}, {...modern(2, 'b', u), ordinal: 4}]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].agent, true);
  assert.equal(rows[0].time, Date.parse(when(2)));
  assert.ok(!JSON.stringify(rows).includes('PRIVATE'));
});

test('异常输入 · 超长、截断、字段类型错误、负数、越界缓存、非法时间均排除', () => {
  const good = claude(1, {input_tokens: 2});
  const {rows, stats} = parse(['x'.repeat(4 * 1024 * 1024 + 1), null, '{', '[]', '   ',
    claude(2, {input_tokens: -1}), claude(3, {input_tokens: '9'}),
    claude(4, {output_tokens: 1.5}), claude(5, {output_tokens: Number.MAX_SAFE_INTEGER + 1}),
    {...good, timestamp: '2026-02-31T00:00:00Z'}, {...good, timestamp: 'not a date'},
    count(1, codex(4, 5, 0)), count(2, {}, null), '\ufeff' + JSON.stringify(good) + '\r']);
  assert.equal(stats.oversized, 2);
  assert.equal(stats.invalid, 12);
  assert.equal(stats.ignored, 1);
  assert.equal(rows.length, 1);
});

test('时区与混合来源 · UTC 偏移归一、同一时刻不同来源都保留', () => {
  const {rows} = parse([{...claude(1, {input_tokens: 7}), timestamp: '2026-12-01T20:00:00+08:00'},
    count(0, codex(1, 0, 1))]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].time, rows[1].time);
  assert.deepEqual(parse([]).rows, []);
});
