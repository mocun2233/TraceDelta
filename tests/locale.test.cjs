'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup(language, languages) {
  const events = {};
  const browser = { language, languages };
  const ctx = vm.createContext({
    navigator: browser,
    addEventListener(name, handler) { events[name] = handler; }
  });
  for (const name of ['i18n','analysis']) {
    const script = fs.readFileSync(path.join(__dirname, '../src', name+'.js'), 'utf8');
    vm.runInContext(script, ctx);
  }
  return { locale: ctx.TDLocale, labels: ctx.TD.names, events, browser };
}

test('auto selects Chinese for zh locales, English for other primary languages', () => {
  for (const tag of ['zh','zh-Hans','zh-TW','ZH_hant_HK','zh-CN']) {
    assert.equal(setup(tag).locale.lang, 'zh', tag);
  }
  for (const tag of ['en','en-US','fr','az','zhx',undefined]) {
    assert.equal(setup(tag).locale.lang,'en',tag);
  }
  assert.equal(setup('en', ['zh-Hans-CN','en']).locale.lang, 'zh');
  assert.equal(setup('zh-CN', ['fr','zh-CN']).locale.lang, 'en');
  assert.equal(setup('zh-CN', []).locale.lang, 'zh');
});

test('manual selection survives languagechange, auto resumes it, and listener removal works', () => {
  const {locale,events,browser,labels} = setup('en-US');
  const changes = [];
  const unsubscribe = locale.onChange(v=>changes.push(v));
  assert.equal(locale.preference, 'auto');
  assert.equal(locale.t('检查','Check'),'Check');
  assert.match(labels.fresh,/fresh/i);
  locale.select('zh');
  assert.equal(labels.fresh, '新增输入');
  events.languagechange();
  locale.select('not-a-language');
  assert.equal(locale.lang, 'zh');
  assert.equal(locale.preference, 'zh');
  locale.select('auto');
  assert.equal(locale.lang, 'en');
  browser.language='zh-Hant';
  events.languagechange();
  assert.equal(locale.lang, 'zh');
  unsubscribe();
  locale.select('en');
  assert.deepEqual(changes, ['zh','en','zh']);
});

test('the app and report templates block outbound connections and have no third-party assets', () => {
  for (const name of ['shell','report']) {
    const page=fs.readFileSync(path.join(__dirname, '../src', name+'.html'),'utf8');
    assert.match(page,/connect-src 'none'/);
    assert.match(page,/form-action 'none'/);
    assert.doesNotMatch(page,/<(?:script|link|iframe|img|form)\b[^>]*\b(?:src|href|action)\s*=/i);
  }
});
