(() => {
  globalThis.TDTemplate=(html,css,script,data)=>html
    .replace('/*THEME*/',()=>css)
    .replace('/*PAYLOAD*/',()=>JSON.stringify(data).replace(/</g,'\\u003c'))
    .replace('/*RENDER*/',()=>script);
})();
