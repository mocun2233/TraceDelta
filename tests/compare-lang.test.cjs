// SPDX-License-Identifier: MIT
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {File} = require('node:buffer');
require('../src/analysis.js');
require('../src/parser.js');
require('../src/reader.js');
require('../src/browser.js');
const {TD, TDBrowser} = globalThis;
const language = lang => { globalThis.TDLocale = {lang}; };
test.afterEach(() => { delete globalThis.TDLocale; });
const config = {provider:'Codex', mode:'version', a:'1.0', b:'1.1', includeAudit:true, demo:true};
const pivot = Date.UTC(2026, 7, 15);
const row = (version, extra={}) => ({
  version, time:version === '1.0' ? pivot-60000 : pivot, input:20, read:30, output:10, write:0,
  project:'PRIVATE-directory', model:'PRIVATE-model', role:'main', ...extra
});
const rows = [row('1.0'), row('1.1'), row('1.1',{role:'review'})];
const cleanEnglish = text => assert.doesNotMatch(text, /\p{Script=Han}|PRIVATE-/u);

test('Markdown changes language in place without changing counts or the team JSON', () => {
  const summary = TD.compare(rows,config);
  const names = TD.names;
  const original = TD.pack(config,summary);
  const chinese = TD.report(config,summary);
  assert.match(chinese,/包含自动审核/);
  language('en');
  assert.equal(names.fresh,'Fresh input');
  const english = TD.report(config,summary);
  cleanEnglish(english);
  assert.match(english,/Personal report/);
  assert.match(english,/Automated reviews included/);
  assert.match(english,/Automated review records \| 0 \| 1 \| 1/);
  assert.doesNotMatch(english,/\| Cache writes \|/);
  const other = TD.pack(config,summary);
  assert.deepEqual(other,original);
  const team = TD.merge([other,original]);
  assert.equal(team.skipped,1);
  const exported = TD.report(team.cfg,team);
  cleanEnglish(exported);
  assert.match(exported,/Team summary · 1 unique file · 1 duplicate excluded/);
  language('zh');
  assert.equal(names.fresh,'新增输入');
  assert.equal(chinese,TD.report(config,summary));
  assert.match(TD.report(team.cfg,team),/团队汇总/);
});

test('Claude time comparisons translate cache writes and unmatched groups without leaking project labels', () => {
  const cfg = {provider:'Claude Code',mode:'time',hours:1,pivot,demo:false};
  const summary = TD.compare([row('1.0',{write:2}),row('1.1',{project:'未知',write:4})],cfg);
  language('en');
  const text = TD.report(cfg,summary);
  cleanEnglish(text);
  assert.match(text,/Time comparison in UTC/);
  assert.match(text,/Cache writes \| 2 \| 4 \| 2/);
  assert.match(text,/Not comparable/);
  assert.doesNotMatch(text,/Demo ·/);
  language('zh');
  assert.match(TD.report(cfg,summary),/不可比/);
});

test('Invalid data and browser import failures use the active language and omit the file name', async () => {
  const short = {name:'PRIVATE-file.jsonl',size:10,slice:()=>new File([],'empty')};
  language('en');
  assert.throws(()=>TD.merge([]),/Choose at least one/);
  assert.throws(()=>TD.merge([{format:'TraceDelta\/1',cfg:config}]),/JSON summary/);
  assert.throws(()=>TD.compare([row('1.0',{input:-1})],config),/safe range/);
  assert.throws(()=>TD.compare([row('1.0',{input:Number.MAX_SAFE_INTEGER})],config),/integer limit/);
  await assert.rejects(TDBrowser.load([]),/Choose .jsonl/);
  await assert.rejects(TDBrowser.load([short]),e=>{
    cleanEnglish(e.message);
    return e.message.includes('Could not read file 1');
  });
  language('zh');
  await assert.rejects(TDBrowser.load([short]),/第 1 个文件读取失败/);
  assert.throws(()=>TD.merge([]),/请选择汇总文件/);
});
