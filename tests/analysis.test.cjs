'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/analysis.js');
require('../src/demo.js');
require('../src/parser.js');
const {TD, TDParser, TDDemo} = globalThis;

// 仅用虚构事件，时间戳固定为 UTC，避免机器时区和当前时间改变结果。
const pivot = Date.UTC(2026, 11, 8);
const cfg = {provider: 'Claude Code', demo: true, mode: 'version', a: '1.0', b: '2.0'};
const byTime = {provider: 'Claude Code', demo: true, mode: 'time', pivot, hours: 168};
const row = (side, input, extra = {}) => ({
  provider: cfg.provider, time: pivot + (side === 'a' ? -60000 : 0),
  version: cfg[side], model: 'fictional-model', project: '/sample/P', agent: false,
  input, write: 0, read: 0, output: 0, ...extra
});
const parse = files => {
  const parser = TDParser.create();
  for (const file of files) {
    parser.startFile();
    file.trimEnd().split('\n').forEach(parser.line);
  }
  return parser.finish();
};
const asFile = (rows, c = cfg) => TD.pack(c, TD.compare(rows, c));
const roundTrip = x => JSON.parse(JSON.stringify(x));
const metrics = ['fresh', 'read', 'write', 'output', 'total'];

function checkBalance(s) {
  for (const metric of metrics) {
    const d = TD.explain(s, metric);
    assert.equal(d.y - d.x, d.change, metric);
    assert.equal(d.volume + (d.unit ?? 0) + d.mix, d.change, metric);
  }
}

test('新增输入含缓存写入，总量只算一次，零分母不显示百分比', () => {
  const item = row('a', 30, {read: 50, write: 20, output: 7});
  assert.equal(TD.count(item, 'fresh'), 50);
  assert.equal(TD.count(item, 'total'), 107);
  assert.equal(TD.hit(item), 0.5);
  assert.equal(TD.hit(row('a', 0)), null);
  assert.equal(TD.pct(0, 7), null);
  assert.equal(TD.pct(40, 10), -0.75);
});

test('按 B 侧记录数加权组内均值差，角色不同、新增、消失或未知组不匹配', () => {
  const rows = [
    row('a', 10), row('a', 20), row('a', 30, {project: 'Q'}),
    row('a', 100, {project: 'old'}), row('a', 10, {model: '未知'}),
    row('b', 20), row('b', 40, {project: 'Q'}), row('b', 50, {project: 'Q'}),
    row('b', 105, {project: 'new'}), row('b', 20, {model: '未知'}),
    row('b', 35, {agent: true})
  ];
  const s = TD.compare(rows, cfg);
  assert.deepEqual([s.matched, s.base, s.covered, s.b.agents], [2, 3, 3, 1]);
  assert.deepEqual(s.groups.filter(g => g.match).map(g => g.project).sort(), ['/sample/P', 'Q']);
  // 同组单次变化 = 1 × (20 - 15) + 2 × (45 - 30) = 35。
  assert.deepEqual(TD.explain(s, 'fresh'), {
    x: 170, y: 270, change: 100, volume: 34, unit: 35, mix: 31, coverage: 0.5
  });
  checkBalance(s);
});

test('无匹配不等同于单次变化为零，新增与消失的影响保留在剩余项', () => {
  for (const [left, right] of [
    [{project: '未知'}, {project: '未知'}],
    [{model: '未知'}, {model: '未知'}],
    [{project: '1/2', model: '3'}, {project: '1', model: '2/3'}],
    [{}, {agent: true}], [{}, {model: 'other'}]
  ]) {
    const s = TD.compare([row('a', 18, left), row('b', 12, right)], cfg);
    assert.deepEqual([s.matched, s.covered, s.base], [0, 0, 0]);
    const d = TD.explain(s, 'total');
    assert.deepEqual([d.unit, d.coverage, d.mix], [null, 0, -6]);
    assert.match(TD.report(cfg, s), /不可比/);
    checkBalance(s);
  }
  assert.equal(TD.explain(TD.compare([row('a', 5), row('b', 5)], cfg), 'total').unit, 0);
});

test('任一侧缺失时不计算差异，也不允许生成可合并文件', () => {
  for (const rows of [[], [row('a', 1)], [row('b', 1)]]) {
    const s = TD.compare(rows, cfg);
    for (const metric of metrics) {
      const d = TD.explain(s, metric);
      assert.deepEqual([d.change, d.unit, d.mix, d.volume], [null, null, null, null]);
    }
    assert.throws(() => TD.pack(cfg, s));
  }
  assert.deepEqual(TD.bins(TD.compare([], cfg), 'total'), []);
});

test('不同分组权重和舍入下，五项指标始终守恒，按时段聚合不丢记录', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const rows = Array.from({length: 11 + seed}, (_, i) => row(i % 3 ? 'a' : 'b', 1 + i % 7, {
      project: 'project-' + (i % 5), read: (seed * i) % 157, write: i % 4, output: i % 11,
      agent: i % 7 === 1, time: pivot + i * [60000, TD.HOUR, 2 * TD.DAY][seed % 3]
    }));
    const s = TD.compare(rows, cfg);
    checkBalance(s);
    for (const k of metrics) {
      const bins = TD.bins(s, k);
      const sum = field => bins.reduce((n, bin) => n + bin[field], 0);
      assert.deepEqual([sum('a'), sum('b'), sum('n')], [TD.count(s.a, k), TD.count(s.b, k), rows.length]);
    }
  }
});

test('UTC 两个相邻时间窗包含起点、排除终点，分界事件只归 B', () => {
  const c = {...byTime, hours: 1};
  const offsets = [-TD.HOUR - 1, -TD.HOUR, -1, 0, TD.HOUR - 1, TD.HOUR];
  const s = TD.compare(offsets.map((delta, i) => row('a', 2 ** i, {time: pivot + delta})), c);
  assert.deepEqual([s.a.n, s.b.n, s.a.input, s.b.input], [2, 2, 6, 24]);
  assert.deepEqual(TD.labels(c), ['2026-12-07 23:00 → 2026-12-08 00:00', '2026-12-08 00:00 → 2026-12-08 01:00']);
  assert.throws(() => TD.compare([], {...c, pivot: NaN}));
  assert.throws(() => TD.scope(c.provider, {...c, hours: -1}, true));
});

test('单版本默认分界避免把恰处于档位边界的另一端排除', () => {
  const start = Date.UTC(2026, 11, 1, 8, 0, 15);
  for (const hours of [2, 10, 47, 48, 145, 675]) {
    const rows = [start, start + hours * TD.HOUR].map(time => row('a', 1, {time}));
    const c = TD.defaults(rows);
    assert.equal(c.mode, 'time');
    const s = TD.compare(rows, c);
    assert.deepEqual([s.a.n, s.b.n], [1, 1], '跨度 ' + hours + ' 小时');
  }
});

test('按版本首次出现时间列出选项，无视未知版本和额外版本，不要求输入已排序', () => {
  const rows = ['1.9', '2.0', '1.0', '未知', '2.0', '1.0-rc'].map((version, i) =>
    row('a', i + 1, {time: pivot + i * TD.HOUR, version})).reverse();
  const c = TD.defaults(rows);
  assert.deepEqual(c.list, ['1.9', '2.0', '1.0']);
  assert.deepEqual([c.mode, c.a, c.b], ['version', '2.0', '1.0']);
  const s = TD.compare(rows, c);
  assert.deepEqual([s.a.n, s.b.n, s.a.input, s.b.input], [2, 1, 7, 3]);
  assert.throws(() => TD.compare(rows, {...cfg, b: cfg.a}));
});

test('虚构隐私标记不进入汇总 JSON 或 Markdown，团队导入再次按白名单清理', () => {
  const bait = 'FICTIONAL_PRIVATE_MARKER';
  const lines = ['a', 'b'].map((side, i) => JSON.stringify({
    type: 'assistant', timestamp: new Date(pivot + i * 60000).toISOString(),
    version: cfg[side], cwd: '/example/' + bait, sessionId: bait, requestId: bait + i,
    message: {id: bait + i, model: bait, content: [{text: bait}], usage: {input_tokens: i + 1}}
  })).join('\n');
  const {rows} = parse([lines]);
  const s = TD.compare(rows, cfg);
  assert.equal(s.matched, 1);
  assert.ok(rows.every(r => !('content' in r) && !('message' in r)));
  const clean = TD.pack({...cfg, notes: bait}, s);
  const dirty = roundTrip(clean);
  dirty.cfg.notes = dirty.a.path = dirty.b.session = dirty.within.prompt = dirty.message = bait;
  const team = TD.merge([dirty, clean]);
  assert.equal(team.skipped, 1);
  for (const output of [JSON.stringify(clean), JSON.stringify(team), TD.report(cfg, s), TD.report(team.cfg, team)]) {
    assert.ok(!output.includes(bait));
  }
  for (const edits of [{provider: bait}, {a: '1.0\n' + bait}, {b: '<img>'}, {demo: 'true'}]) {
    assert.throws(() => TD.merge([{...clean, cfg: {...cfg, ...edits}}]));
  }
});

test('拒收未知格式、错位范围、非数值、异常记录计数和不守恒的团队文件', () => {
  const f = asFile([row('a', 2), row('b', 4)]);
  assert.throws(() => TD.merge([]));
  for (const bad of [null, {}, {format: 'TraceDelta/1'}, {...f, format: 'TraceDelta/2'}]) {
    assert.throws(() => TD.merge([bad]));
  }
  for (const changed of [{provider: 'Codex'}, {demo: false}, {b: '3.0'}, byTime]) {
    assert.throws(() => TD.merge([f, {...f, cfg: {...cfg, ...changed}}]));
  }
  for (const [path, value] of [
    ['a.n', 0], ['a.input', -1], ['a.agents', 2], ['b.output', 1.25],
    ['b.read', '0'], ['b.n', Number.MAX_SAFE_INTEGER], ['b.input', null],
    ['base', 2], ['covered', 2], ['matched', 0], ['matched', 2],
    ['within.total', 0], ['within.read', NaN], ['within.fresh', Infinity],
    ['within.write', 42], ['within.output', -10]
  ]) {
    const bad = roundTrip(f);
    const keys = path.split('.');
    const last = keys.pop();
    keys.reduce((obj, key) => obj[key], bad)[last] = value;
    assert.throws(() => TD.merge([bad]), path);
  }
});

test('团队按文件独立匹配，去重不受字段顺序影响，重复文件不扩大覆盖率', () => {
  const first = asFile([row('a', 10), row('b', 20)]);
  const second = asFile([row('a', 15), row('b', 9, {project: 'Q'})]);
  const reordered = Object.fromEntries(Object.entries(roundTrip(first)).reverse());
  const team = TD.merge([first, second, reordered]);
  assert.deepEqual([team.items.length, team.skipped, team.a.n, team.b.n], [2, 1, 2, 2]);
  assert.deepEqual([team.matched, team.base, team.covered], [1, 1, 1]);
  assert.deepEqual(TD.explain(team, 'total'), {
    x: 25, y: 29, change: 4, volume: 0, unit: 10, mix: -6, coverage: 0.5
  });
  checkBalance(team);
});

test('虚构演示通过真实 JSONL 解析、去重、分组、按周对比和导出，分别核对两种工具', () => {
  const {rows, stats} = parse(Object.values(TDDemo()));
  assert.deepEqual([rows.length, stats.invalid, stats.duplicates], [504, 0, 4]);
  const expected = [
    ['Claude Code', '2.1.100', '2.1.101', 6, 24, 51,
      [107171, 234464], [1332045, 1808582, 476537, 333011, 78568, 64958]],
    ['Codex', '0.171.0', '0.172.0', 3, 0, 0,
      [76171, 150840], [1223870, 1765684, 541814, 305968, 235028, 818]]
  ];
  for (const [provider, a, b, groups, subA, subB, fresh, totals] of expected) {
    const subset = rows.filter(r => r.provider === provider);
    const versions = TD.defaults(subset);
    assert.deepEqual([versions.a, versions.b], [a, b]);
    for (const options of [versions, byTime]) {
      const c = TD.scope(provider, options, true);
      const s = TD.compare(subset, c);
      assert.deepEqual([s.a.n, s.b.n, s.a.agents, s.b.agents, s.matched], [112, 140, subA, subB, groups]);
      assert.deepEqual([TD.count(s.a, 'fresh'), TD.count(s.b, 'fresh')], fresh);
      const d = TD.explain(s, 'total');
      assert.deepEqual([d.x, d.y, d.change, d.volume, d.unit, d.mix], totals);
      assert.equal(d.coverage, 1);
      checkBalance(s);
      const team = TD.merge([roundTrip(TD.pack(c, s))]);
      for (const metric of metrics) assert.deepEqual(TD.explain(team, metric), TD.explain(s, metric));
      assert.match(TD.report(team.cfg, team), /虚构/);
    }
  }
});

test('团队 · 同一范围不可混合含审核与不含审核的 Codex 文件，即使某成员没有审核记录', () => {
  const rows = ['a','b'].map(side=>row(side,20,{provider:'Codex'}));
  const c = {...cfg, provider:'Codex'};
  const off=asFile(rows,c), on=asFile(rows,{...c,includeAudit:true});
  assert.equal(off.cfg.includeAudit,false);
  assert.equal(on.cfg.includeAudit,true);
  assert.throws(()=>TD.merge([off,on]),/自动审核设置不同/);
  assert.match(TD.report(on.cfg,TD.merge([on])),/包含自动审核/);
  assert.throws(()=>TD.merge([{...on,cfg:c}]),/重新导出/);
  assert.throws(()=>TD.merge([{...off,a:{...off.a,reviews:1}}]),/不一致/);
});
