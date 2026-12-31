(() => {
  'use strict';
  const HOUR=3600000, DAY=24*HOUR;
  // Resolve text at render/export time. Comparison keys and the team format stay language-neutral.
  const localize=(zh,en)=>globalThis.TDLocale?.lang==='en'?en:zh;
  const names={
    get fresh(){return localize('新增输入','Fresh input')},
    get read(){return localize('缓存读取','Cache reads')},
    get write(){return localize('缓存写入','Cache writes')},
    get output(){return localize('输出','Output')},
    get total(){return localize('总用量','Total usage')}
  };
  const keys=Object.keys(names);
  const count=(r,k)=> k==='fresh'?r.input+r.write:k==='total'?r.input+r.write+r.read+r.output:r[k];
  const blank=()=>({n:0,input:0,write:0,read:0,output:0,agents:0,reviews:0});
  function plus(t,r,group=false){
    t.n+=group?r.n:1;
    t.agents+=group?r.agents:Number(r.role==='subagent'||(!r.role&&r.agent));
    t.reviews+=group?r.reviews:Number(r.role==='review');
    for (const k of ['input','read','write','output']) {
      t[k]+=r[k];
      if (!Number.isSafeInteger(t[k])||t[k]<0) throw Error(localize('用量数字超出安全范围，请检查日志。','A token count is outside the safe range. Check your logs.'));
    }
    if (!Number.isSafeInteger(count(t,'total'))) throw Error(localize('用量合计超出安全范围。','The token total exceeds the safe integer limit.'));
  }
  const ratio=(a,b)=>b?a/b:null;
  const pct=(a,b)=>a?(b-a)/a:null;
  const hit=t=>ratio(t.read,t.input+t.write+t.read);
  const versionOk=v=>typeof v==='string'&&/^\d{1,4}\.\d{1,4}(?:\.\d{1,4})?$/.test(v);
  const iso=t=>new Date(t).toISOString().slice(0,16);
  function defaults(rows){
    const versions=new Map();
    let lo=Infinity,hi=-Infinity;
    for(const r of rows){
      if (versionOk(r.version)) versions.set(r.version,Math.min(versions.get(r.version)??Infinity,r.time));
      lo=Math.min(lo,r.time);hi=Math.max(hi,r.time);
    }
    const list=[...versions.keys()].sort((x,y)=>versions.get(x)-versions.get(y));
    const len=hi-lo;
    const mid=lo+len/2;
    const center=Math.max(Math.floor(lo/60000)*60000+60000, Math.floor(mid/60000)*60000);
    let pivot=center, hours=720;
    if(len>=60*DAY) pivot=(Math.floor(hi/DAY)-29)*DAY;
    else for(const h of [1,5,24,72,168,336,360,720]){
      const whole=Math.round(mid/DAY)*DAY;
      const valid=p=>lo<p&&p<=hi&&p-h*HOUR<=lo&&hi<p+h*HOUR;
      if(h>=24&&valid(whole)){pivot=whole;hours=h;break}
      if(valid(center)){hours=h;break}
    }
    if(len<60000&&center>hi){hours=1;pivot=Math.floor(lo/60000)*60000}
    return {list,mode:list.length>1?'version':'time',a:list.at(-2),b:list.at(-1),pivot,hours};
  }
  function select(r,c){
    if(c.mode==='version') return r.version===c.a?'a':r.version===c.b?'b':null;
    const d=r.time-c.pivot;
    return d< -c.hours*HOUR||d>=c.hours*HOUR?null:d<0?'a':'b';
  }
  function compare(rows,c){
    const groups=new Map(), a=blank(), b=blank(), events=[];
    if(c.mode==='version'&&c.a===c.b)throw Error(localize('请选两个不同的版本。','Choose two different versions.'));
    if(c.mode==='time'&&(!Number.isFinite(c.pivot)||!c.hours))throw Error(localize('请设置分界时间。','Choose a time boundary.'));
    for(const r of rows){
      const side=select(r,c);
      if(!side)continue;
      const key=JSON.stringify([r.project,r.model,r.role??r.agent]);
      if(!groups.has(key))groups.set(key,{project:r.project,model:r.model,agent:r.agent,role:r.role,a:blank(),b:blank()});
      plus(groups.get(key)[side],r);
      plus(side==='a'?a:b,r);
      events.push({side,r});
    }
    const list=[...groups.values()];
    let matched=0, covered=0, base=0;
    const within=Object.fromEntries(keys.map(k=>[k,0]));
    for(const g of list){
      g.match=Boolean(g.a.n&&g.b.n&&g.model&&g.project&&g.model!=='未知'&&g.project!=='未知');
      if(!g.match)continue;
      matched++; covered+=g.b.n; base+=g.a.n;
      for(const k of keys)within[k]+=count(g.b,k)-g.b.n*count(g.a,k)/g.a.n;
    }
    return {a,b,matched,covered,base,within,groups:list,events};
  }
  // Use A as the reference. Residual includes new, disappeared and unidentifiable groups.
  function explain(s,k){
    const x=count(s.a,k), y=count(s.b,k), both=!!(s.a.n&&s.b.n);
    const change=both?y-x:null;
    const volume=both?Math.round((s.b.n-s.a.n)*x/s.a.n):null;
    const unit=both&&s.covered?Math.round(s.within[k]):null;
    const mix=both?change-volume-(unit||0):null;
    return {x,y,change,volume,unit,mix,coverage:ratio(s.covered,s.b.n)};
  }
  function bins(s,k){
    if(!s.events.length)return [];
    let lo=Infinity,hi=-Infinity;
    for(const {r} of s.events){lo=Math.min(lo,r.time);hi=Math.max(hi,r.time)}
    const stride=hi-lo<2*HOUR?5*60000:hi-lo<2*DAY?HOUR:Math.max(1,Math.ceil((hi-lo)/(30*DAY)))*DAY;
    const start=Math.floor(lo/stride)*stride;
    const slots=Array.from({length:Math.floor((hi-start)/stride)+1},(_,i)=>({time:start+i*stride,stride,a:0,b:0,n:0}));
    for(const {side,r} of s.events){const t=slots[Math.floor((r.time-start)/stride)];t[side]+=count(r,k);t.n++}
    return slots;
  }
  function scope(provider,c,demo){
    if(!['Claude Code','Codex'].includes(provider)||typeof demo!=='boolean')throw Error(localize('未知数据源','Unknown data source.'));
    const review=provider==='Codex'?{includeAudit:c.includeAudit===true}:{};
    if(c.mode==='version'&&versionOk(c.a)&&versionOk(c.b)&&c.a!==c.b)return {provider,demo,...review,mode:c.mode,a:c.a,b:c.b};
    if(c.mode==='time'&&Number.isSafeInteger(c.pivot)&&c.pivot>0&&c.pivot<32503680000000&&[1,5,24,72,168,336,360,720].includes(c.hours))
      return {provider,demo,...review,mode:c.mode,pivot:c.pivot,hours:c.hours};
    throw Error(localize('请使用标准版本号或选择按时间对比。','Use standard version numbers or compare by time.'));
  }
  function labels(c){
    const fmt=t=>iso(t).replace('T',' ');
    return c.mode==='version'?[c.a,c.b]:[fmt(c.pivot-c.hours*HOUR)+' → '+fmt(c.pivot),fmt(c.pivot)+' → '+fmt(c.pivot+c.hours*HOUR)];
  }
  const check=(v,limit=1e13)=>{if(!Number.isSafeInteger(v)||v<0||v>limit)throw Error(localize('汇总数字无效','The summary contains an invalid number.'));return v};
  function compact(t){
    const z=blank();
    for(const key in z)z[key]=check(t[key]);
    if(!z.n||z.agents+z.reviews>z.n||count(z,'total')<1)throw Error(localize('需要两侧均有用量的汇总','Both sides of the comparison need usage data.'));
    return z;
  }
  // Allowlist fields at BOTH boundaries. Never serialize originals, row labels or open text.
  function pack(c,s){
    const cfg=scope(c.provider,c,c.demo), a=compact(s.a),b=compact(s.b);
    if((a.reviews||b.reviews)&&!cfg.includeAudit)throw Error(localize('自动审核统计与汇总设置不一致。','Automated review counts conflict with the summary settings.'));
    const covered=check(s.covered,b.n),base=check(s.base,a.n),matched=check(s.matched,Math.min(covered,base));
    if((!matched&&(covered||base)))throw Error(localize('匹配数异常','The matched group count is invalid.'));
    const within={};
    for(const k of keys){
      const d=s.within[k];
      if(!Number.isFinite(d)||(!matched&&d!==0)||Math.abs(d)>1e15||d>count(b,k)+0.001||d< -count(a,k)*covered-0.001)throw Error(localize('分组数据异常','The group statistics are invalid.'));
      within[k]=Number(d.toFixed(6));
    }
    if(Math.abs(within.fresh+within.read+within.output-within.total)>0.01)throw Error(localize('汇总不一致','The summary totals do not add up.'));
    return {format:'TraceDelta/1',cfg,a,b,covered,base,matched,within};
  }
  function merge(files){
    if(!files.length)throw Error(localize('请选择汇总文件。','Choose at least one summary file.'));
    const a=blank(),b=blank(),within=Object.fromEntries(keys.map(k=>[k,0])),seen=new Set(),items=[];
    let cfg,matched=0,covered=0,base=0;
    for(const f of files){
      if(f?.format==='TraceDelta/1' && f.a && f.a.reviews===undefined)throw Error(localize('旧版团队文件没有独立审核统计。请在 1.1 或更高版本重新导出。','This older team file lacks separate review counts. Export it again with TraceDelta 1.1 or later.'));
      if(f?.format!=='TraceDelta/1'||!f.cfg||!f.a||!f.b||!f.within)throw Error(localize('需要 TraceDelta 导出的 JSON 汇总文件。','Choose a JSON summary exported by TraceDelta.'));
      if(f.cfg.provider==='Codex'&&typeof f.cfg.includeAudit!=='boolean')throw Error(localize('请在 1.1 或更高版本重新导出带自动审核设置的汇总。','Export the summary again with TraceDelta 1.1 or later to include the automated review setting.'));
      const s=pack(f.cfg,f);
      if(cfg?.provider==='Codex'&&s.cfg.provider==='Codex'&&cfg.includeAudit!==s.cfg.includeAudit)throw Error(localize('自动审核设置不同，请统一后重新导出。','The automated review settings differ. Use the same setting and export again.'));
      if(cfg&&JSON.stringify(cfg)!==JSON.stringify(s.cfg))throw Error(localize('请只合并同一工具、同一对比范围的汇总。示例和真实数据须分开。','Use summaries with the same tool and comparison range. Keep demo data separate from real data.'));
      cfg=s.cfg;
      const key=JSON.stringify(s);
      if(seen.has(key))continue;
      seen.add(key);items.push(s);
      plus(a,s.a,true);plus(b,s.b,true);
      for(const k of keys)within[k]+=s.within[k];
      matched+=s.matched;covered+=s.covered;base+=s.base;
    }
    return {cfg,a,b,covered,base,matched,within,items,skipped:files.length-items.length};
  }
  function report(c,s){
    const cfg=scope(c.provider,c,c.demo), [x,y]=labels(cfg);
    const records=s.items?localize(
      '团队汇总 · '+s.items.length+' 份，已排除 '+s.skipped+' 份相同汇总',
      'Team summary · '+s.items.length+' unique '+(s.items.length===1?'file':'files')+' · '+s.skipped+' duplicate'+(s.skipped===1?'':'s')+' excluded'
    ):localize('个人复盘','Personal report');
    const out=['# TraceDelta · '+cfg.provider+' · '+records,''];
    if(cfg.demo)out.push(localize('> 示例 · 全部为虚构日志。','> Demo · All logs are synthetic.'),'');
    out.push(cfg.mode==='version'
      ?localize('按版本比较，所选版本的记录跨度可能不同。','Version comparison. Each version may cover a different length of time.')
      :localize('按时间比较，UTC，包含起点、不含终点。','Time comparison in UTC. Each interval includes its start and excludes its end.'));
    if(cfg.provider==='Codex'){
      out.push('',cfg.includeAudit?localize('包含自动审核。','Automated reviews included.'):localize('不含自动审核。','Automated reviews excluded.'));
    }
    out.push('',localize('- A 基准 ','- A · Baseline ')+x,localize('- B 对照 ','- B · Comparison ')+y,'',
      localize('| 观测项 | A | B | B − A |','| Metric | A | B | B − A |'),'|---|---:|---:|---:|');
    const row=(n,u,v)=>'| '+[n,u,v,v-u].join(' | ')+' |';
    out.push(row(localize('记录数','Records'),s.a.n,s.b.n),
      row(localize('其中工作子代理','Working subagent records'),s.a.agents,s.b.agents),
      row(localize('其中自动审核','Automated review records'),s.a.reviews,s.b.reviews));
    const show=keys.filter(k=>cfg.provider!=='Codex'||k!=='write');
    for(const k of show)out.push(row(names[k],count(s.a,k),count(s.b,k)));
    out.push('',localize('## 总差值拆解（token）','## Breakdown of the change in tokens'),'',
      localize('| 指标 | 记录数变化 | 同组单次变化 | 组合及未匹配 |',
        '| Metric | Record volume | Per-call change in matched groups | Mix and unmatched groups |'),'|---|---:|---:|---:|');
    for(const k of show){
      const z=explain(s,k);
      out.push('| '+[names[k],z.volume,z.unit??localize('不可比','Not comparable'),z.mix].join(' | ')+' |');
    }
    const coverage=localize(
      '按项目目录、模型、代理角色匹配。'+s.matched+' 组。A 覆盖 '+s.base+'/'+s.a.n+'，B 覆盖 '+s.covered+'/'+s.b.n+'。',
      'Matched groups · '+s.matched+'. Groups are matched by project directory, model and agent role. Coverage · A '+s.base+'/'+s.a.n+', B '+s.covered+'/'+s.b.n+'.'
    );
    out.push('',coverage+(s.items?localize('各份文件独立匹配，再合计。',' Matching was done separately in each file before combining the results.'):''),
      '',localize('以 A 的全局均值计算记录数变化。用 B 的各组记录数加权同组均值差，剩余归入组合及未匹配。仅作描述，不代表版本因果。',
        'The volume effect uses the overall mean in A. The per-call effect weights each matched group’s change in mean usage by its record count in B. The remainder includes changes in group mix and unmatched records. This comparison cannot establish that a version caused the change.'),'',
      (cfg.provider==='Codex'
        ?localize('新增输入 = 输入减缓存读取。Codex 未单列缓存写入，旧版累计差可能涵盖多次调用。','Fresh input = input − cache reads. Codex does not report cache writes separately. A delta in older cumulative logs may span several calls. ')
        :localize('新增输入 = 普通输入 + 缓存写入。','Fresh input = regular input + cache writes. '))+
      localize('总用量 = 新增输入 + 缓存读取 + 输出。缺失的日志未计入。各类型定价可能不同。','Total usage = fresh input + cache reads + output. Missing records are excluded. Rates may differ by token type.'),'',
      localize('以上为所选本地记录，无法据此计算订阅扣减或真实账单。若提交支持工单，请服务方核对相应窗口、重置与额外用量。',
        'Selected local records cannot determine subscription deductions or actual charges. If you contact support, ask the provider to check usage windows, resets and extra usage.'));
    return out.join('\n');
  }
  globalThis.TD={HOUR,DAY,names,keys,count,ratio,pct,hit,defaults,iso,compare,explain,bins,scope,labels,pack,merge,report};
})();
