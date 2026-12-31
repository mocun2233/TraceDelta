(() => {
  globalThis.TDTemplate=(html,css,script,data,lang='auto')=>{
    // Only these three literals may enter the document attributes.
    const initial=lang==='zh'||lang==='en'?lang:'auto';
    return html
      .replace('/*LANG*/',initial==='zh'?'zh-CN':'en')
      .replace('/*INITIAL*/',initial)
      .replace('/*TITLE*/',initial==='zh'?'TraceDelta · Codex 30 天复盘':'TraceDelta · Codex 30-day report')
      .replace('/*THEME*/',()=>css)
      .replace('/*PAYLOAD*/',()=>JSON.stringify(data).replace(/</g,'\\u003c'))
      .replace('/*RENDER*/',()=>script);
  };
})();
