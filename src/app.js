(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const fmt=n=>n==null?'—':n.toLocaleString('en-US',{maximumFractionDigits:1});
  const signed=n=>n==null?'—':(n>0?'+':'')+fmt(n);
  const percent=n=>n==null?'—':fmt(n*100)+'%';
  const tiny=n=>n>=1e9?fmt(n/1e9)+'B':n>=1e6?fmt(n/1e6)+'M':n>=1e3?fmt(n/1e3)+'k':fmt(n);
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const icon=(k)=>{
    const paths={
      upload:'M4 16v4h16v-4M12 15V3m-5 5 5-5 5 5',
      export:'M4 16v4h16v-4M12 3v12m-5-5 5 5 5-5',
      arrow:'M4 12h16m-6-6 6 6-6 6',
      help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 2.8c-1 .5-1 1-1 2M12 17h.01',
      lock:'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3',
      stack:'m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
      call:'M3 12h4l3-8 4 16 3-8h4',
      avg:'M4 20V9M10 20V4M16 20v-8M22 20V7',
      cache:'M4 10a8 8 0 1 1 1 7M4 4v6h6M12 8v4l3 2'
    };
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>';
  };
  document.querySelectorAll('[data-icon]').forEach(e=>e.innerHTML=icon(e.dataset.icon));
  let data=null,team=null,tab='personal',cfg,summary,metric='fresh',configs={},provider='',allGroups=false,busy=false;
  const metricOptions=()=>TD.keys.filter(k=>cfg.provider!=='Codex'||k!=='write').map(k=>'<option value="'+k+'" '+(metric===k?'selected':'')+'>'+TD.names[k]+'</option>').join('');
  const set=(id,fn)=>{$(id).onclick=fn};
  const msg=t=>{$('message').hidden=!t;$('message').textContent=t};
  function modal(title,body){
    $('dialogTitle').textContent=title;$('dialogBody').innerHTML=body;
    if(!$('modal').open)$('modal').showModal();
  }
  set('close',()=>$('modal').close());
  function help(){
    modal('用量复盘怎么读', `<h3>1　选对日志</h3>
    <p>在导入窗口选择一个或多个JSONL（可选 gzip 或 Zstd 压缩），尽量同时选上主会话和子代理。macOS 文件选择器可按 ⌘⇧G 跳到 <code>~/.claude/projects</code> 或 <code>~/.codex/sessions</code>。仅选会话目录，不要选择整个用户目录。支持 .jsonl、.ndjson 及其 .zst、.zstd、.gz、.gzip 压缩文件。逐块解压，不会在磁盘生成日志副本。</p>
    <h3>2　设置基准 A 和对照 B</h3>
    <p>按版本会使用这两版的全部已导入记录，持续时间可能不同。按时间会在 UTC 分界点前后取同等时长，分界点归 B。空窗口代表缺少记录，换一个范围再比较。</p>
    <h3>3　区分工作量和单次变化</h3>
    <p>新增输入指普通输入加缓存写入。总用量还包含缓存读取和输出。缓存读取占比 = 缓存读取 ÷ 全部输入。Codex 未单列缓存写入。每条可用记录视为一次调用，旧日志的累计差可能涵盖多次调用。</p>
    <p>调用次数变化 = 次数差 × A 整体均值。同组单次变化 = 各匹配组的均值差 × 该组 B 次数后求和。其余差额包含组合变化和未匹配组。各项取整，余数归入最后一项。</p>
    <p>同组要求项目目录、模型和主／子代理标记相同。缺少目录或模型的记录不参与匹配，缺少子代理标记则归入主会话。匹配并不保证任务完全相同，也不能证明服务商调整了扣费。</p>
    <h3>4　30 天图报与隐私</h3><p>选择 Codex 后，30 天图报会下载独立 HTML，以本批最后一条用量或额度记录为终点回看 720 小时，按北京时间汇总。自动审核独立显示。命令行可指定截止时刻。只有覆盖两侧的对比才能导出团队文件。</p>
    <p>日志只在本页内存中处理。界面显示本机目录末段和模型，导出只含范围和汇总数字。可识别的版本、时间和行为规模仍可能敏感。清空或关闭本页可释放本页数据。</p>`);
  }
  set('help',help);
  function delta(a,b,pt=false){
    if(a==null||b==null)return '';
    const d=pt?(b-a)*100:TD.pct(a,b);
    const cls=d==null||Math.abs(d)<0.000001?'neutral':(d>0)!==pt?'rise':'down';
    const label=d==null?(b?'基准为 0':'持平'):signed(pt?d:d*100)+(pt?' 个百分点':'%');
    return '<span class="pill '+cls+'">'+label+'</span>';
  }
  function statsTiles(s){
    const {x,y}=TD.explain(s,metric);
    const tile=(k,name,a,b,pt=false)=>{
      const format=pt?percent:fmt;
      return `<div class="kpi"><div class="kl"><i>${icon(k)}</i>${name}</div><div class="val"><strong class="big">${format(b)}</strong>${delta(a,b,pt)}</div><small>基准 A &nbsp; ${format(a)}</small></div>`;
    };
    return '<div class="kpis">'+tile('stack',TD.names[metric]+' · B',s.a.n?x:null,s.b.n?y:null)+tile('call','调用次数 · B',s.a.n||null,s.b.n||null)+tile('avg','每次调用 · B',TD.ratio(x,s.a.n),TD.ratio(y,s.b.n))+tile('cache','缓存读取占比 · B',TD.hit(s.a),TD.hit(s.b),true)+'</div>';
  }
  function chart(s){
    const bins=TD.bins(s,metric);
    const top=Math.max(1,...bins.map(t=>t.a+t.b));
    const base=10**Math.floor(Math.log10(top/4));
    const scale=Math.ceil(top/4/base)*base*4;
    const stride=bins[0].stride;
    const by=stride>=TD.DAY?(stride/TD.DAY===1?'天':stride/TD.DAY+' 天'):stride===TD.HOUR?'小时':'5 分钟';
    const step=Math.ceil(bins.length/(innerWidth<600?5:14));
    const cols=bins.map(({time,a,b,n},i)=>{
      const date=TD.iso(time),tick=stride>=TD.DAY?date.slice(5,10).replace('-','/'):date.slice(11);
      const label=date.replace('T',' ')+' UTC · '+n+' 次';
      return `<div class="col ${i>=bins.length/2?'late':''}" tabindex="0" aria-label="${label} A ${a} B ${b}"><span class="bars">${b?'<em class="b" style="height:'+b/scale*100+'%"></em>':''}${a?'<em class="a" style="height:'+a/scale*100+'%"></em>':''}</span>${i%step?'':'<span class="tick">'+tick+'</span>'}<span class="tip">${label}<br>A &nbsp; ${fmt(a)}<br>B &nbsp; ${fmt(b)}</span></div>`;
    }).join('');
    const guides=[4,3,2,1,0].map(x=>'<div class="guide"><span>'+tiny(scale*x/4)+'</span></div>').join('');
    const peak=bins.reduce((m,t)=>t.a+t.b>m.a+m.b?t:m);
    const [a,b]=TD.labels(cfg);
    return `<section class="panel"><div class="panelhead"><h2>用量趋势</h2><select id="metric" aria-label="分析指标">${metricOptions()}</select></div>
      <div class="legend"><span><b class="dot a"></b>A　${a}</span><span><b class="dot b"></b>B　${b}</span><span class="spacer">token / ${by}</span></div>
      <div class="chart"><div class="lines">${guides}</div><div class="columns">${cols}</div></div>
      <div class="note">${top===1&&!peak.a&&!peak.b?'该指标未记录用量':('峰值区间始于 '+TD.iso(peak.time).replace('T',' ')+' UTC，合计 '+fmt(peak.a+peak.b)+' token')}。空白可能是日志缺失。</div>
    </section>`;
  }
  function breakdown(s){
    const z=TD.explain(s,metric);
    const parts=[['调用次数变化',z.volume],['同组单次变化',z.unit],['组合及未匹配',z.mix]];
    const largest=Math.max(1,...parts.map(x=>Math.abs(x[1])));
    const bar=([name,value])=>`<div class="effect"><div class="row"><span>${name}</span><strong>${value==null?'不可比':signed(value)}</strong></div><div class="track"><b class="${value<0?'negative':''}" style="width:${Math.abs(value||0)/largest*100}%"></b></div></div>`;
    const key=parts.slice().sort((a,b)=>(b[1]-a[1])*Math.sign(z.change))[0][0];
    const weak=z.coverage<.5||s.base<5||s.covered<5;
    const advice=!s.matched?'没有可匹配的组。请补充相同项目、模型和角色的日志。':weak?'匹配样本偏少。请扩大窗口后再判断。':z.change===0?'总量持平。各项增减可能相互抵消。':({
      '调用次数变化':'调用次数影响最大。先核对两侧覆盖时长和并行任务数。',
      '同组单次变化':s.items?'同组单次变化影响最大。建议成员分别核对高用量会话。':'同类调用的单次变化影响最大。点击下方项目查看高用量会话。',
      '组合及未匹配':'组合及未匹配的影响最大。先核对新增项目、模型或子代理。'
    })[key];
    return `<section class="panel"><div class="panelhead"><h2>差异拆解</h2><button id="explain" class="detail">计算方法 ${icon('help')}</button></div>
    <div class="row"><span class="difference">${signed(z.change)}</span><span class="muted">token　B − A</span></div>
    <div class="effects">${parts.map(bar).join('')}</div>
    <div class="insight ${weak?'warn':''}">B 侧 ${percent(z.coverage)} 的调用可匹配。<br>${advice}</div></section>`;
  }
  function table(s){
    const arr=s.items?s.items.map((v,i)=>({...v,name:'汇总 '+String(i+1).padStart(2,'0'),match:v.covered>0})):s.groups;
    const n=x=>TD.count(x,metric);
    const order=arr.slice().sort((g,h)=>Math.abs(n(h.b)-n(h.a))-Math.abs(n(g.b)-n(g.a)));
    const chosen=order.slice(0,allGroups?500:6);
    const lines=chosen.map((g,i)=>{
      const u=TD.ratio(n(g.a),g.a.n),v=TD.ratio(n(g.b),g.b.n);
      const label=g.name?g.name+'<small>匹配 '+percent(TD.ratio(g.covered,g.b.n))+'</small>':('<bdi>'+esc(g.project.split(/[\\/]/).filter(Boolean).pop()||'未知')+'</bdi> · '+(g.role==='review'?'自动审核':g.agent?'子代理':'主会话')+'<small>'+esc(g.model)+'</small>');
      return `<tr><td>${s.items?label:`<button class="group" data-row="${i}">${label}</button>`}</td><td>${fmt(g.a.n)} → ${fmt(g.b.n)}</td><td>${fmt(n(g.a))}</td><td>${fmt(n(g.b))}</td><td><b>${signed(n(g.b)-n(g.a))}</b></td><td>${fmt(u)} → ${fmt(v)}</td><td>${g.match?delta(u,v):'不可比'}</td></tr>`;
    }).join('');
    return `<section class="panel tableblock"><div class="panelhead"><h2>${s.items?'各份汇总':'项目与模型'} <small>　${order.length} ${s.items?'份':'组'}</small></h2><span class="muted">${TD.names[metric]} · 按总差值绝对值排序</span></div><div class="tbl"><table><thead><tr><th>${s.items?'按文件顺序编号':'目录末段 / 角色'}</th><th>调用 A → B</th><th>基准 A</th><th>对照 B</th><th>总差值</th><th>单次 A → B</th><th>单次变化</th></tr></thead><tbody>${lines}</tbody></table></div>
      <div class="note">${order.length>6?'<button class="detail" id="more">'+(allGroups?'收起':'查看更多（最多 500 组）')+'</button>　':''}${s.items?'仅合并各自的统计值，不跨设备匹配。':'点击目录查看高用量会话。按完整目录、模型和角色分组。'} 只有一侧或缺少分组信息时，单次变化不可比。</div></section>`;
  }
  function inspect(index){
    const s=summary;
    const n=x=>TD.count(x,metric);
    const g=s.groups.slice().sort((g,h)=>Math.abs(n(h.b)-n(h.a))-Math.abs(n(g.b)-n(g.a)))[index];
    const sessions=new Map();
    for(const {side,r} of s.events){
      if(r.project!==g.project||r.model!==g.model||r.agent!==g.agent||r.role!==g.role)continue;
      const k=JSON.stringify([side,r.session]);
      if(!sessions.has(k))sessions.set(k,{side,id:r.session,time:r.time,n:0,value:0});
      const t=sessions.get(k);
      t.n++;t.time=Math.min(r.time,t.time);t.value+=n(r);
    }
    const top=[...sessions.values()].sort((t,u)=>u.value-t.value).slice(0,10);
    const lines=top.map(t=>'<tr><td>'+t.side.toUpperCase()+' · '+TD.iso(t.time).replace('T',' ')+'<small>'+esc(t.id==='未知'?'未知会话，合并显示':t.id.slice(0,18))+'</small></td><td>'+t.n+'</td><td>'+fmt(t.value)+'</td></tr>').join('');
    const cols=['fresh','read','output'];
    if(cfg.provider==='Claude Code')cols.splice(1,0,'write');
    const detail=cols.map(k=>'<tr><td>'+(k==='write'?'其中 · ':'')+TD.names[k]+'</td><td>'+fmt(TD.ratio(TD.count(g.a,k),g.a.n))+'</td><td>'+fmt(TD.ratio(TD.count(g.b,k),g.b.n))+'</td></tr>').join('');
    const add=g.match?Math.round(n(g.b)-g.b.n*n(g.a)/g.a.n):null;
    const hint=g.match?'按 B 的调用次数计算，单次用量变化对应 '+signed(add)+' token。':'缺少可比数据，无法拆出同组单次变化。';
    modal('会话明细 · '+TD.names[metric],'<p class="path">'+esc(g.project)+'<br>'+esc(g.model)+' · '+(g.role==='review'?'自动审核':g.agent?'子代理':'主会话')+'</p><div class="insight">'+hint+'</div><h3>每次调用的平均用量</h3><div class="tbl"><table><thead><tr><th>类型</th><th>A</th><th>B</th></tr></thead><tbody>'+detail+'</tbody></table></div><h3>本组用量最高的会话 · 最多 10 条</h3><div class="tbl"><table><thead><tr><th>首条记录 UTC / ID 前缀</th><th>调用</th><th>token</th></tr></thead><tbody>'+lines+'</tbody></table></div><p class="note">ID 前缀和完整目录仅供本机定位，不写入报告。会话按 A、B 分开统计，缺少 ID 的记录在同侧合并。</p>');
  }
  function totals(s){
    const metrics=TD.keys.filter(k=>cfg.provider!=='Codex'||k!=='write');
    return `<section class="panel tableblock"><div class="panelhead"><h2>用量构成</h2><span class="muted">单位 · token</span></div><div class="tbl"><table><thead><tr><th>类型</th><th>基准 A</th><th>对照 B</th><th>差值</th></tr></thead><tbody>${metrics.map(k=>{const x=TD.count(s.a,k),y=TD.count(s.b,k);return '<tr><td>'+(k==='write'?'其中 · ':'')+TD.names[k]+'</td><td>'+fmt(x)+'</td><td>'+fmt(y)+'</td><td>'+signed(y-x)+'</td></tr>'}).join('')}</tbody></table></div>
    <p class="note">新增输入 = 普通输入 + 缓存写入。缓存写入已计入新增输入。总用量还包括缓存读取和输出。工作子代理 A / B 为 ${s.a.agents} / ${s.b.agents} 次，自动审核 ${s.a.reviews} / ${s.b.reviews} 次。</p></section>`;
  }
  function empty(title,body,button){
    return `<div class="empty"><h2>${title}</h2><p>${body}</p><div class="row"><button class="btn primary" id="start">${button}</button></div></div>`;
  }
  function refresh(){
    msg('');$('report').disabled=true;
    const multi=tab==='team', source=multi?team:data;
    $('personal').classList.toggle('active',!multi);$('team').classList.toggle('active',multi);
    $('title').textContent=multi?'团队汇总':'用量复盘';
    $('tag').hidden=!source;$('clear').hidden=!data&&!team;
    $('example').hidden=multi||!!data?.builtin;
    $('importLabel').textContent=multi?'导入汇总':'导入日志';
    $('controls').hidden=multi||!data;
    $('quality').hidden=multi||!data;
    $('monthly').hidden=multi||!data||provider!=='Codex'||!data.by.Codex?.some(r=>r.role!=='review');
    $('includeLabel').hidden=multi||!data||provider!=='Codex'||!data.by.Codex?.some(r=>r.role==='review');
    if(!source){
      $('status').textContent=multi?'合并多个设备的统计数字，原始日志留在各自电脑上。':'比较 Claude Code 或 Codex 在两段时间、两个版本下的用量。';
      $('content').innerHTML=multi?empty('从个人复盘导出团队 JSON','成员各自在“用量复盘”选择同一工具和范围，点击“导出报告”下载团队 JSON。收齐后在这里一次选择多份汇总。','选择汇总文件'):empty('导入两段时间的会话日志','可以选择多个 JSONL 文件或一个会话目录（含 Zstd 或 gzip）。页面只在本机分析，关闭后不保存。','选择日志');
      set('start',()=>$('import').click());summary=null;cfg=null;return;
    }
    try{
      if(multi){summary=team;cfg=team.cfg}
      else{
        const rows=provider==='Codex'&&!$('includeAudit').checked?data.by[provider].filter(r=>r.role!=='review'):data.by[provider], c=configs[provider];
        $('providers').innerHTML=Object.keys(data.by).map(k=>'<button class="'+(k===provider?'active':'')+'">'+k+'</button>').join('');
        for(const b of $('providers').children)b.onclick=()=>{provider=b.textContent;allGroups=false;refresh()};
        $('mode').value=c.mode;
        $('mode').options[0].disabled=c.list.length<2;
        $('times').hidden=c.mode!=='time';$('versions').hidden=c.mode!=='version';
        for(const key of ['a','b']){
          const select=$('v'+key);
          select.innerHTML=c.list.map(v=>'<option>'+v+'</option>').join('');
          select.value=c[key]||'';
        }
        $('pivot').value=TD.iso(c.pivot);$('hours').value=c.hours;
        cfg=TD.scope(provider,{...c,includeAudit:$('includeAudit').checked},data.demo);
        summary=TD.compare(rows,c);
        const t=data.stats;
        $('qualityLabel').textContent='解析详情　'+data.files+' 个文件（'+(data.io?.compressed||0)+' 份压缩） · '+fmt(t.lines)+' 行 · '+fmt(data.rows.length)+' 条有效用量 · '+fmt(t.duplicates)+' 条重复或重叠 · '+fmt(t.invalid-(data.io?.oversizedIgnored||0))+' 条异常';
        $('qualityText').textContent='全批次共忽略 '+fmt(t.ignored)+' 行非用量等记录。另跳过 '+t.oversized+' 行超长记录，其中 '+(data.io?.oversizedIgnored||0)+' 行可判定与用量无关。跳过 '+(t.inheritedHeaders||0)+' 个继承文件头。Codex 累计下降 '+t.resets+' 次，重叠中有 '+t.shadowed+' 条快照因存在逐次用量而跳过。混合版本或残缺日志可能漏计。'+(data.skipped?'另有 '+data.skipped+' 个不支持的文件被跳过。':'');
      }
      const s=summary;
      if(cfg.provider==='Codex'&&metric==='write')metric='fresh';
      $('tag').classList.toggle('real',!cfg.demo);$('tag').textContent=cfg.demo?'示例数据':'本地数据';
      const dates=multi?TD.labels(cfg).join(' / '):TD.iso(data.by[provider][0].time).slice(0,10)+' 至 '+TD.iso(data.by[provider].at(-1).time).slice(0,10);
      $('status').textContent=multi?cfg.provider+(cfg.provider==='Codex'?(cfg.includeAudit?' · 含自动审核':' · 不含自动审核'):'')+' · '+dates+' · '+s.items.length+' 份汇总，排除 '+s.skipped+' 份重复':dates+'　·　已选 '+fmt(s.a.n+s.b.n)+' / '+fmt(data.by[provider].length)+' 次调用　·　'+s.matched+' 个可比组'+(cfg.mode==='version'?'　·　两版本覆盖时长可能不同':'　·　时间以 UTC 为准');
      const ok=!!(s.a.n&&s.b.n);
      $('report').disabled=!ok;
      if(!multi){const bad=data.stats.invalid-(data.io?.oversizedIgnored||0);
        if(bad||data.skipped)msg('已跳过 '+bad+' 行异常记录及 '+data.skipped+' 个不支持的文件。可在页底查看解析详情。')}
      let html=statsTiles(s);
      if(ok)html+='<div class="grid">'+(multi?'<section class="panel"><div class="panelhead"><h2>团队对比</h2><select id="metric" aria-label="分析指标">'+metricOptions()+'</select></div><h3>'+s.items.length+' 份汇总 · '+s.matched+' 个可比组</h3><p class="muted">按成员分别匹配工作负载。只计算各自的同组差值，再合并，不比较不同成员的项目。</p><br><p>已排除 '+s.skipped+' 份完全相同的汇总。部分重叠无法识别，相同数值可能来自不同成员。</p><br><p class="insight">本结果基于手动提供的统计数字。请确认文件互不重叠，并核对来源。</p></section>':chart(s))+breakdown(s)+'</div>';
      else html+=empty('缺少'+(!s.a.n&&!s.b.n?'两侧':!s.a.n?'基准 A ':'对照 B ')+'的记录','请调整上方分界时间或时长，或者同时导入两个时段的日志。同一分钟内的记录无法按分钟拆分。仅展示可用数据，暂停差异计算和导出。','重新选择日志')+(s.events.length?chart(s):'');
      if(ok)html+=table(s)+totals(s);
      $('content').innerHTML=html;
      for(const el of document.querySelectorAll('[data-row]'))el.onclick=()=>inspect(Number(el.dataset.row));
      if($('explain'))set('explain',help);
      if($('metric'))$('metric').onchange=e=>{metric=e.target.value;refresh()};
      if($('more'))set('more',()=>{allGroups=!allGroups;refresh()});
      if($('start'))set('start',()=>$('import').click());
    }catch(e){$('content').textContent='';$('report').disabled=true;msg(e.message)}
  }
  $('hours').innerHTML=[1,5,24,72,168,336,360,720].map(h=>'<option value="'+h+'">'+(h<24?h+' 小时':h/24+' 天')+'</option>').join('');
  for(const id of ['mode','va','vb','pivot','hours'])$(id).onchange=e=>{
    const c=configs[provider],v=e.target.value;
    if(id==='va'||id==='vb'){
      const k=id[1],other=k==='a'?'b':'a';
      if(c[other]===v)c[other]=c[k];c[k]=v;
    }else if(id==='pivot'){
      const t=Date.parse(v+'Z');
      if(!Number.isFinite(t)||t<1||t>=32503680000000){e.target.value=TD.iso(c.pivot);msg('请使用 1970 年至 2999 年内的完整 UTC 时间。');return}
      c.pivot=t;
    }else c[id]=id==='hours'?Number(v):v;
    allGroups=false;refresh();
  };
  function install(parsed,files,demo,skipped=0,builtin=false,io=null){
    if(!parsed.rows.length)throw Error('未找到可用记录。请选择含 assistant 用量或 Codex token 事件的日志文件。原数据未更改。');
    const by={},settings={};
    for(const r of parsed.rows)(by[r.provider]??=[]).push(r);
    for(const [k,v] of Object.entries(by))settings[k]=TD.defaults(v);
    $('includeAudit').checked=!!by.Codex&&!by.Codex.some(r=>r.role!=='review');
    if(by.Codex&&!$('includeAudit').checked)settings.Codex=TD.defaults(by.Codex.filter(r=>r.role!=='review'));
    data={...parsed,demo,files,skipped,by,builtin,io};configs=settings;
    provider=by['Claude Code']?'Claude Code':'Codex';tab='personal';allGroups=false;metric='fresh';refresh();
  }
  function example(){
    const parser=TDParser.create({detail:true}),files=Object.values(TDDemo());
    for(const f of files){parser.startFile();for(const line of f.trimEnd().split('\n'))parser.line(line)}
    install(parser.finish(),files.length,true,0,true);
  }
  set('example',example);
  $('includeAudit').onchange=()=>{if(!$('includeAudit').checked&&!data.by.Codex.some(r=>r.role!=='review'))$('includeAudit').checked=true;refresh()};
  set('monthly',()=>{
    try{
      const end=Math.max(data.by.Codex.at(-1).time,data.limits?.at(-1)?.time||0)+1;
      const snap=TDInsights.report(data,end,data.io||{files:data.files},data.demo);
      const body=TDReportPage(snap);
      const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([body],{type:'text/html;charset=utf-8'}));
      a.download='TraceDelta-'+(data.demo?'example':'local')+'-30d.html';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    }catch(e){msg(e.message)}
  });
  set('personal',()=>{tab='personal';allGroups=false;refresh()});
  set('team',()=>{tab='team';allGroups=false;refresh()});
  set('clear',()=>{
    data=team=summary=cfg=null;configs={};provider='';$('qualityText').textContent='';$('qualityLabel').textContent='';
    $('dialogBody').replaceChildren();$('va').replaceChildren();$('vb').replaceChildren();$('pivot').value='';
    refresh();msg('本页已清空。原始文件和下载内容保持不变。');
  });
  set('import',()=>{
    if(tab==='team'){
      modal('合并团队汇总','<p>一次选择最多 200 份同一工具、同一对比范围的团队 JSON。新一批成功导入后替换当前团队结果。</p><p>内容完全相同的统计会被合并。无法检测部分重叠的日志，也可能合并数值恰好相同的两人。请先核对来源。</p><button id="pickTeam" class="btn primary">选择 JSON 汇总</button>');
      set('pickTeam',()=>$('summaries').click());return;
    }
    modal('导入本地日志',`<p>选择同一工具的多次会话，尽量包含子代理目录。导入成功后将替换本次个人复盘。</p>
    <div class="drop" id="drop"><h3>拖放 JSONL 文件到这里</h3><p class="note">支持 .jsonl / .ndjson 及 Zstd、gzip 压缩文件<br>分块读取大文件，不再限制单批体积</p><div class="row"><button class="btn primary" id="pick">选择文件</button><button class="btn" id="dir">选择文件夹</button></div></div>
    <p>Claude Code　<code>~/.claude/projects</code><br>Codex　<code>~/.codex/sessions</code></p>
    <p class="note">Mac 文件窗口按 ⌘⇧G 可粘贴路径。只选会话文件或目录。浏览器可能把选择目录称为“上传”，本页没有网络请求，日志只在本地解析。</p>`);
    set('pick',()=>$('files').click());set('dir',()=>$('folder').click());
    $('dir').hidden=!('webkitdirectory' in $('folder'));
    const d=$('drop');d.ondragover=e=>{e.preventDefault();d.classList.add('over')};d.ondragleave=()=>d.classList.remove('over');
    d.ondrop=e=>{e.preventDefault();loadFiles([...e.dataTransfer.files],false)};
  });
  async function loadFiles(list,multi){
    if(!list.length||busy)return;
    busy=true;
    modal('正在本机解析','<p id="phase">准备文件…</p><progress id="bar" value="0" max="1"></progress><p class="note">关闭窗口可取消解析，保留先前的结果。</p>');
    let cancel=false;
    const stop=()=>{cancel=true};
    const dialog=$('modal');dialog.addEventListener('close',stop,{once:true});
    const check=()=>{if(cancel||!dialog.open)throw Error('已取消导入。')};
    try{
      if(multi){
        if(list.length>200||list.some(f=>f.size>16384))throw Error('每批最多 200 份团队 JSON，每份不超过 16 KiB。');
        const vals=[];
        for(const f of list){
          let v;try{v=JSON.parse(await f.text())}catch{throw Error('无法读取团队 JSON，请重新导出。')}
          check();vals.push(v);
        }
        let next;try{next=TD.merge(vals)}catch(e){throw Error(e instanceof TypeError?'团队汇总格式错误。':e.message)}
        team=next;allGroups=false;tab='team';refresh();
      }else{
        const {parsed,io,samples,skipped}=await TDBrowser.load(list,check,(i,n,read,total)=>{
          $('phase').textContent='读取 '+i+' / '+n+' · '+fmt(read/1048576)+' / '+fmt(total/1048576)+' MiB';
          $('bar').value=total?read/total:0;
        });
        check();install(parsed,io.files,!!samples,skipped,false,io);
      }
      dialog.close();
    }catch(e){if(!cancel&&dialog.open)modal('未能导入','<p>'+esc(e instanceof DOMException?'无法读取所选文件，请检查权限并重新选择。':e.message)+'</p><button class="btn" id="again">重新选择</button>');if($('again'))set('again',()=>$('import').click())}
    finally{busy=false;dialog.removeEventListener('close',stop)}
  }
  for(const id of ['files','folder','summaries'])$(id).onchange=e=>{
    const files=[...e.target.files];e.target.value='';loadFiles(files,id==='summaries');
  };
  function download(body,ext){
    const blob=new Blob([body],{type:ext==='md'?'text/markdown;charset=utf-8':'application/json'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download='TraceDelta-'+(cfg.demo?'demo-':'')+(cfg.provider==='Codex'?'codex':'claude')+(summary.items?'-team':'')+'.'+ext;
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  set('report',()=>{
    const md=TD.report(cfg,summary);
    modal('导出前预览','<p>仅含工具、范围和统计数字。已排除路径、模型名、提示词、会话 ID 和文件名。请确认这些汇总可以分享。</p><pre id="preview"></pre><div class="row"><button class="btn primary" id="md">下载 Markdown</button>'+(summary.items?'':'<button class="btn" id="json">下载团队 JSON</button>')+'</div><p class="note">Markdown 可供支持人员核查。个人复盘还可导出团队 JSON，用于在本页“团队汇总”合并。</p>');
    $('preview').textContent=md;set('md',()=>download(md,'md'));
    if($('json'))set('json',()=>{
      try{download(JSON.stringify(TD.pack(cfg,summary),null,2),'json')}catch(e){$('preview').textContent=e.message}
    });
  });
  let narrow=innerWidth<600;
  window.addEventListener('resize',()=>{if(narrow!==(innerWidth<600)){narrow=innerWidth<600;refresh()}});
  example();
})();
