// The UI language lives only in this tab. Usage data and imported strings never
// enter the translation table. Bind static labels before the first render.
(() => {
  'use strict';
  const options = ['auto', 'zh', 'en'];
  const listeners = new Set();
  function detect(browser = globalThis.navigator) {
    const primary = browser?.languages?.[0] || browser?.language || '';
    return /^zh(?:[-_]|$)/i.test(primary) ? 'zh' : 'en';
  }
  let preference = 'auto', lang = detect();
  const t = (zh, en) => lang === 'zh' ? zh : en;
  const doc = globalThis.document;
  const control = doc?.getElementById('language');
  const staticLabels = doc ? [...doc.querySelectorAll('[data-zh][data-en]')] : [];
  const accessible = doc ? [...doc.querySelectorAll('[data-aria-zh][data-aria-en]')] : [];
  function paint() {
    if (!doc) return;
    doc.documentElement.lang = t('zh-CN', 'en');
    doc.title = 'TraceDelta · ' + t('编程助手用量复盘', 'Coding assistant usage');
    for (const item of staticLabels) item.textContent = t(item.dataset.zh, item.dataset.en);
    for (const item of accessible) item.setAttribute('aria-label', t(item.dataset.ariaZh, item.dataset.ariaEn));
    if (control) {
      control.value = preference;
      control.title = t('显示语言 · 跟随浏览器时使用首选语言', 'Language · Auto follows your browser');
      control.options[0].textContent = t('自动 · 中文', 'Auto · English');
    }
  }
  function select(value) {
    if (!options.includes(value)) return;
    preference = value;
    const next = value === 'auto' ? detect() : value;
    const changed = lang !== next;
    lang = next;
    paint();
    if (changed) for (const notify of listeners) notify(lang);
  }
  globalThis.TDLocale = Object.freeze({
    get lang() { return lang; },
    get preference() { return preference; },
    t, detect, select,
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  });
  control?.addEventListener('change', () => select(control.value));
  globalThis.addEventListener?.('languagechange', () => {
    if (preference === 'auto') select('auto');
  });
  paint();
})();
