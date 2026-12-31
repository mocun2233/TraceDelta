(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const tr=(zh,en)=>TDLocale.t(zh,en);
  const countLabel=(n,zh,en,plural=en+'s')=>fmt(n)+tr(' '+zh,' '+(n===1?en:plural));
  const roleName=g=>g.role==='review'?tr('自动审核','Automated review'):g.agent?tr('子代理','Subagent'):tr('主会话','Main thread');
  const field=value=>value==='未知'?tr('未知','Unknown'):value;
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
    const instructions=tr(`<h3>1　选对日志</h3>
    <p>在导入窗口选择一个或多个JSONL（可选 gzip 或 Zstd 压缩），尽量同时选上主会话和子代理。macOS 文件选择器可按 ⌘⇧G 跳到 <code>~/.claude/projects</code> 或 <code>~/.codex/sessions</code>。仅选会话目录，不要选择整个用户目录。支持 .jsonl、.ndjson 及其 .zst、.zstd、.gz、.gzip 压缩文件。逐块解压，不会在磁盘生成日志副本。</p>
    <h3>2　设置基准 A 和对照 B</h3>
    <p>按版本会使用这两版的全部已导入记录，持续时间可能不同。按时间会在 UTC 分界点前后取同等时长，分界点归 B。空窗口代表缺少记录，换一个范围再比较。</p>
    <h3>3　区分工作量和单次变化</h3>
    <p>新增输入指普通输入加缓存写入。总用量还包含缓存读取和输出。缓存读取占比 = 缓存读取 ÷ 全部输入。Codex 未单列缓存写入。每条可用记录视为一次调用，旧日志的累计差可能涵盖多次调用。</p>
    <p>调用次数变化 = 次数差 × A 整体均值。同组单次变化 = 各匹配组的均值差 × 该组 B 次数后求和。其余差额包含组合变化和未匹配组。各项取整，余数归入最后一项。</p>
    <p>同组要求项目目录、模型和主／子代理标记相同。缺少目录或模型的记录不参与匹配，缺少子代理标记则归入主会话。匹配并不保证任务完全相同，也不能证明服务商调整了扣费。</p>
    <h3>4　30 天图报与隐私</h3><p>选择 Codex 后，30 天图报会下载独立 HTML，以本批最后一条用量或额度记录为终点回看 720 小时，按北京时间汇总。自动审核独立显示。命令行可指定截止时刻。只有覆盖两侧的对比才能导出团队文件。</p>
    <p>日志只在本页内存中处理。界面显示本机目录末段和模型，导出只含范围和汇总数字。可识别的版本、时间和行为规模仍可能敏感。清空或关闭本页可释放本页数据。</p>
    <h3>5　选择语言</h3><p>默认跟随浏览器语言。切换语言会保留当前数据和对比设置。Markdown 和 30 天图报使用当前语言，团队 JSON 可跨语言合并。</p>`,
    `<h3>1　Choose your logs</h3>
    <p>Select one or more session files. Include both main threads and subagents where possible. On macOS, press ⌘⇧G in the file picker to go to <code>~/.claude/projects</code> or <code>~/.codex/sessions</code>. Choose only session folders. Supported formats include .jsonl and .ndjson with optional .zst, .zstd, .gz or .gzip compression. The app decompresses logs in chunks without saving a copy.</p>
    <h3>2　Set baseline A and comparison B</h3>
    <p>Version comparisons use all imported records for each version. The periods may differ in length. Time comparisons use equal intervals on either side of a UTC boundary. The boundary itself belongs to B. If a period is empty, adjust the range.</p>
    <h3>3　Separate call volume from usage per call</h3>
    <p>Fresh input includes regular input and cache writes. Total usage also includes cache reads and output. The cache read share divides cache reads by all input. Codex does not report cache writes separately. Each usable record counts as one call. A change in an older cumulative counter may cover multiple calls.</p>
    <p>The call volume effect is the change in call count times the overall average for A. For each matched group, we multiply the change in its average by the number of calls in B, then add the results. The remainder includes changes in workload mix, unmatched groups and rounding.</p>
    <p>Groups match on full project path, model and role. Missing paths or models prevent a match. Missing subagent markers default to the main thread. Matching cannot prove that tasks were identical or that billing changed.</p>
    <h3>4　30-day report and privacy</h3>
    <p>Choose Codex to download a standalone HTML report covering the 720 hours through the latest imported usage or meter record. Days use UTC+8. Automated reviews are shown separately. The CLI also accepts a custom end time. Team exports require data on both sides of the comparison.</p>
    <p>The app processes logs in this tab and never uploads them. Project names and models appear on screen. Exports only contain the comparison scope and aggregate statistics. Versions, dates and usage can still be sensitive. Clear or close this tab to release the loaded data.</p>
    <h3>5　Choose a language</h3>
    <p>By default, the app follows your browser language. Switching languages keeps your data and comparison settings. Markdown and 30-day reports use the selected language. Team JSON files can be combined across languages.</p>`);
    modal(tr('用量复盘怎么读','How to read your usage'),instructions);
  }
  set('help',help);
  function delta(a,b,pt=false){
    if(a==null||b==null)return '';
    const d=pt?(b-a)*100:TD.pct(a,b);
    const cls=d==null||Math.abs(d)<0.000001?'neutral':(d>0)!==pt?'rise':'down';
    const label=d==null?(b?tr('基准为 0','Zero baseline'):tr('持平','No change')):signed(pt?d:d*100)+(pt?tr(' 个百分点',' pp'):'%');
    return '<span class="pill '+cls+'">'+label+'</span>';
  }
  function statsTiles(s){
    const {x,y}=TD.explain(s,metric);
    const tile=(k,name,a,b,pt=false)=>{
      const format=pt?percent:fmt;
      return `<div class="kpi"><div class="kl"><i>${icon(k)}</i>${name}</div><div class="val"><strong class="big">${format(b)}</strong>${delta(a,b,pt)}</div><small>${tr('基准 A','Baseline A')} &nbsp; ${format(a)}</small></div>`;
    };
    return '<div class="kpis">'+tile('stack',TD.names[metric]+' · B',s.a.n?x:null,s.b.n?y:null)
      +tile('call',tr('调用次数','Calls')+' · B',s.a.n||null,s.b.n||null)
      +tile('avg',tr('每次调用','Per call')+' · B',TD.ratio(x,s.a.n),TD.ratio(y,s.b.n))
      +tile('cache',tr('缓存读取占比','Cache read share')+' · B',TD.hit(s.a),TD.hit(s.b),true)+'</div>';
  }
  function chart(s){
    const bins=TD.bins(s,metric);
    const top=Math.max(1,...bins.map(t=>t.a+t.b));
    const base=10**Math.floor(Math.log10(top/4));
    const scale=Math.ceil(top/4/base)*base*4;
    const stride=bins[0].stride;
    const by=stride>=TD.DAY?(stride===TD.DAY?tr('天','day'):countLabel(stride/TD.DAY,'天','day')):stride===TD.HOUR?tr('小时','hour'):tr('5 分钟','5 min');
    const step=Math.ceil(bins.length/(innerWidth<600?5:14));
    const cols=bins.map(({time,a,b,n},i)=>{
      const date=TD.iso(time),tick=stride>=TD.DAY?date.slice(5,10).replace('-','/'):date.slice(11);
      const label=date.replace('T',' ')+' UTC · '+countLabel(n,'次','call');
      return `<div class="col ${i>=bins.length/2?'late':''}" tabindex="0" aria-label="${label} A ${a} B ${b}"><span class="bars">${b?'<em class="b" style="height:'+b/scale*100+'%"></em>':''}${a?'<em class="a" style="height:'+a/scale*100+'%"></em>':''}</span>${i%step?'':'<span class="tick">'+tick+'</span>'}<span class="tip">${label}<br>A &nbsp; ${fmt(a)}<br>B &nbsp; ${fmt(b)}</span></div>`;
    }).join('');
    const guides=[4,3,2,1,0].map(x=>'<div class="guide"><span>'+tiny(scale*x/4)+'</span></div>').join('');
    const peak=bins.reduce((m,t)=>t.a+t.b>m.a+m.b?t:m);
    const [a,b]=TD.labels(cfg);
    const peakTime=TD.iso(peak.time).replace('T',' ')+' UTC',total=fmt(peak.a+peak.b);
    const note=!peak.a&&!peak.b?tr('该指标未记录用量。','No usage recorded for this metric.'):
      tr(`峰值区间始于 ${peakTime}，合计 ${total} token。`,`The peak interval started at ${peakTime} with ${total} tokens.`);
    return `<section class="panel"><div class="panelhead"><h2>${tr('用量趋势','Usage over time')}</h2><select id="metric" aria-label="${tr('分析指标','Metric')}">${metricOptions()}</select></div>
      <div class="legend"><span><b class="dot a"></b>A　${a}</span><span><b class="dot b"></b>B　${b}</span><span class="spacer">${tr('token','tokens')} / ${by}</span></div>
      <div class="chart"><div class="lines">${guides}</div><div class="columns">${cols}</div></div>
      <div class="note">${note}${tr('空白可能是日志缺失。',' Gaps may indicate missing logs.')}</div>
    </section>`;
  }
  function breakdown(s){
    const z=TD.explain(s,metric);
    const parts=[
      [tr('调用次数变化','Call volume'),z.volume],
      [tr('同组单次变化','Usage per matched call'),z.unit],
      [tr('组合及未匹配','Mix and unmatched groups'),z.mix]
    ];
    const largest=Math.max(1,...parts.map(x=>Math.abs(x[1])));
    const bar=([name,value])=>`<div class="effect"><div class="row"><span>${name}</span><strong>${value==null?tr('不可比','N/A'):signed(value)}</strong></div><div class="track"><b class="${value<0?'negative':''}" style="width:${Math.abs(value||0)/largest*100}%"></b></div></div>`;
    const key=[0,1,2].sort((a,b)=>(parts[b][1]-parts[a][1])*Math.sign(z.change))[0];
    const weak=z.coverage<.5||s.base<5||s.covered<5;
    const advice=!s.matched?tr('没有可匹配的组。请补充相同项目、模型和角色的日志。','No groups match. Include logs with the same project, model and role.')
      :weak?tr('匹配样本偏少。请扩大窗口后再判断。','Few calls match. Try a wider time window.')
      :z.change===0?tr('总量持平。各项增减可能相互抵消。','Total usage is unchanged. Increases and decreases may cancel out.')
      :[
        tr('调用次数影响最大。先核对两侧覆盖时长和并行任务数。','Call volume accounts for the largest change. Compare period lengths and concurrent task counts.'),
        s.items?tr('同组单次变化影响最大。建议成员分别核对高用量会话。','Usage per matched call accounts for the largest change. Ask members to review their busiest sessions.')
          :tr('同类调用的单次变化影响最大。点击下方项目查看高用量会话。','Usage per matched call accounts for the largest change. Select a project below to review its busiest sessions.'),
        tr('组合及未匹配的影响最大。先核对新增项目、模型或子代理。','Workload mix and unmatched groups account for the largest change. Check for new projects, models or subagents.')
      ][key];
    return `<section class="panel"><div class="panelhead"><h2>${tr('差异拆解','What changed')}</h2><button id="explain" class="detail">${tr('计算方法','Method')} ${icon('help')}</button></div>
    <div class="row"><span class="difference">${signed(z.change)}</span><span class="muted">${tr('token','tokens')}　B − A</span></div>
    <div class="effects">${parts.map(bar).join('')}</div>
    <div class="insight ${weak?'warn':''}">${tr(`B 侧 ${percent(z.coverage)} 的调用可匹配。`,`${percent(z.coverage)} of calls in B matched.`)}<br>${advice}</div></section>`;
  }
  function table(s){
    const arr=s.items?s.items.map((v,i)=>({...v,name:tr('汇总 ','Summary ')+String(i+1).padStart(2,'0'),match:v.covered>0})):s.groups;
    const n=x=>TD.count(x,metric);
    const order=arr.slice().sort((g,h)=>Math.abs(n(h.b)-n(h.a))-Math.abs(n(g.b)-n(g.a)));
    const chosen=order.slice(0,allGroups?500:6);
    const lines=chosen.map((g,i)=>{
      const u=TD.ratio(n(g.a),g.a.n),v=TD.ratio(n(g.b),g.b.n);
      const folder=field(g.project||'未知').split(/[\\/]/).filter(Boolean).pop()||tr('未知','Unknown');
      const label=g.name?g.name+'<small>'+tr('匹配 ','Matched ')+percent(TD.ratio(g.covered,g.b.n))+'</small>'
        :'<bdi>'+esc(folder)+'</bdi> · '+roleName(g)+'<small>'+esc(field(g.model))+'</small>';
      return `<tr><td>${s.items?label:`<button class="group" data-row="${i}">${label}</button>`}</td><td>${fmt(g.a.n)} → ${fmt(g.b.n)}</td><td>${fmt(n(g.a))}</td><td>${fmt(n(g.b))}</td><td><b>${signed(n(g.b)-n(g.a))}</b></td><td>${fmt(u)} → ${fmt(v)}</td><td>${g.match?delta(u,v):tr('不可比','N/A')}</td></tr>`;
    }).join('');
    const header=s.items?tr('各份汇总','Individual summaries'):tr('项目与模型','Projects and models');
    const total=s.items?countLabel(order.length,'份','file'):countLabel(order.length,'组','group');
    const columns=[s.items?tr('按文件顺序编号','File order'):tr('目录末段 / 角色','Folder / role'),
      tr('调用 A → B','Calls A → B'),tr('基准 A','Baseline A'),tr('对照 B','Comparison B'),
      tr('总差值','Change'),tr('单次 A → B','Per call A → B'),tr('单次变化','Per-call change')];
    const hint=s.items?tr('仅合并各自的统计值，不跨设备匹配。','Only aggregates are combined. Calls are matched within each device.')
      :tr('点击目录查看高用量会话。按完整目录、模型和角色分组。','Select a folder to see sessions with high usage. Groups use the full path, model and role.');
    const more=allGroups?tr('收起','Show fewer'):tr('查看更多（最多 500 组）','Show more (up to 500)');
    return `<section class="panel tableblock"><div class="panelhead"><h2>${header} <small>　${total}</small></h2><span class="muted">${TD.names[metric]} · ${tr('按总差值绝对值排序','Largest absolute changes first')}</span></div>
      <div class="tbl"><table><thead><tr>${columns.map(v=>'<th>'+v+'</th>').join('')}</tr></thead><tbody>${lines}</tbody></table></div>
      <div class="note">${order.length>6?'<button class="detail" id="more">'+more+'</button>　':''}${hint} ${tr('只有一侧或缺少分组信息时，单次变化不可比。','Per-call changes need records on both sides and complete group information.')}</div></section>`;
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
    const lines=top.map(t=>'<tr><td>'+t.side.toUpperCase()+' · '+TD.iso(t.time).replace('T',' ')+'<small>'+esc(t.id==='未知'?tr('未知会话，合并显示','Unknown sessions combined'):t.id.slice(0,18))+'</small></td><td>'+t.n+'</td><td>'+fmt(t.value)+'</td></tr>').join('');
    const cols=['fresh','read','output'];
    if(cfg.provider==='Claude Code')cols.splice(1,0,'write');
    const detail=cols.map(k=>'<tr><td>'+(k==='write'?tr('其中 · ','Includes · '):'')+TD.names[k]+'</td><td>'+fmt(TD.ratio(TD.count(g.a,k),g.a.n))+'</td><td>'+fmt(TD.ratio(TD.count(g.b,k),g.b.n))+'</td></tr>').join('');
    const add=g.match?Math.round(n(g.b)-g.b.n*n(g.a)/g.a.n):null;
    const hint=g.match?tr(`按 B 的调用次数计算，单次用量变化对应 ${signed(add)} token。`,`At the call volume in B, the change per call accounts for ${signed(add)} tokens.`)
      :tr('缺少可比数据，无法拆出同组单次变化。','Insufficient matching data to compare usage per call.');
    modal(tr('会话明细','Session details')+' · '+TD.names[metric],`<p class="path">${esc(field(g.project))}<br>${esc(field(g.model))} · ${roleName(g)}</p>
      <div class="insight">${hint}</div><h3>${tr('每次调用的平均用量','Average usage per call')}</h3>
      <div class="tbl"><table><thead><tr><th>${tr('类型','Category')}</th><th>A</th><th>B</th></tr></thead><tbody>${detail}</tbody></table></div>
      <h3>${tr('本组用量最高的会话 · 最多 10 条','Top 10 sessions in this group')}</h3>
      <div class="tbl"><table><thead><tr><th>${tr('首条记录 UTC / ID 前缀','First record (UTC) / ID prefix')}</th><th>${tr('调用','Calls')}</th><th>${tr('token','Tokens')}</th></tr></thead><tbody>${lines}</tbody></table></div>
      <p class="note">${tr('ID 前缀和完整目录仅供本机定位，不写入报告。会话按 A、B 分开统计，缺少 ID 的记录在同侧合并。','ID prefixes and full paths appear only here and are excluded from reports. A and B count sessions separately. Records without IDs are combined on each side.')}</p>`);
  }
  function totals(s){
    const metrics=TD.keys.filter(k=>cfg.provider!=='Codex'||k!=='write');
    const rows=metrics.map(k=>{
      const x=TD.count(s.a,k),y=TD.count(s.b,k);
      return '<tr><td>'+(k==='write'?tr('其中 · ','Includes · '):'')+TD.names[k]+'</td><td>'+fmt(x)+'</td><td>'+fmt(y)+'</td><td>'+signed(y-x)+'</td></tr>';
    }).join('');
    const agents=s.a.agents+' / '+s.b.agents,reviews=s.a.reviews+' / '+s.b.reviews;
    return `<section class="panel tableblock"><div class="panelhead"><h2>${tr('用量构成','Usage breakdown')}</h2><span class="muted">${tr('单位 · token','Tokens')}</span></div>
      <div class="tbl"><table><thead><tr><th>${tr('类型','Category')}</th><th>${tr('基准 A','Baseline A')}</th><th>${tr('对照 B','Comparison B')}</th><th>${tr('差值','Change')}</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="note">${tr(`新增输入 = 普通输入 + 缓存写入。总用量还包括缓存读取和输出。工作子代理 A / B 为 ${agents} 次，自动审核 ${reviews} 次。`,
        `Fresh input includes regular input and cache writes. Total usage also includes cache reads and output. Working subagents made ${agents} calls in A / B. Automated reviews made ${reviews} calls.`)}</p></section>`;
  }
  function empty(title,body,button){
    return `<div class="empty"><h2>${title}</h2><p>${body}</p><div class="row"><button class="btn primary" id="start">${button}</button></div></div>`;
  }
  function refresh(){
    msg('');$('report').disabled=true;
    const multi=tab==='team', source=multi?team:data;
    $('personal').classList.toggle('active',!multi);$('team').classList.toggle('active',multi);
    $('title').textContent=multi?tr('团队汇总','Team summary'):tr('用量复盘','Usage review');
    $('tag').hidden=!source;$('clear').hidden=!data&&!team;
    $('example').hidden=multi||!!data?.builtin;
    $('importLabel').textContent=multi?tr('导入汇总','Import summaries'):tr('导入日志','Import logs');
    $('controls').hidden=multi||!data;
    $('quality').hidden=multi||!data;
    $('monthly').hidden=multi||!data||provider!=='Codex'||!data.by.Codex?.some(r=>r.role!=='review');
    $('includeLabel').hidden=multi||!data||provider!=='Codex'||!data.by.Codex?.some(r=>r.role==='review');
    if(!source){
      $('status').textContent=multi?tr('合并多个设备的统计数字，原始日志留在各自电脑上。','Combine statistics from multiple devices while keeping raw logs on each computer.')
        :tr('比较 Claude Code 或 Codex 在两段时间、两个版本下的用量。','Compare usage in Claude Code or Codex across two periods or versions.');
      $('content').innerHTML=multi?empty(tr('从个人复盘导出团队 JSON','Export team JSON from Usage review'),
        tr('成员各自在“用量复盘”选择同一工具、范围和审核设置，点击“导出报告”下载团队 JSON。收齐后在这里一次选择多份汇总。','In Usage review, each member selects the same tool, scope and review setting, then chooses Export report to download a team JSON file. Select all the summaries together here.'),
        tr('选择汇总文件','Select summaries')):empty(tr('导入两段时间的会话日志','Import logs for two periods'),
        tr('可以选择多个 JSONL 文件或一个会话目录（含 Zstd 或 gzip）。页面只在本机分析，关闭后不保存。','Select multiple JSONL files or a session folder, including Zstd or gzip files. This tab processes your data locally and discards it when closed.'),
        tr('选择日志','Select logs'));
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
        const compressed=data.io?.compressed||0, ignored=data.io?.oversizedIgnored||0;
        const details=[countLabel(data.files,'个文件','file')+tr(`（${compressed} 份压缩）`,` (${compressed} compressed)`),
          countLabel(t.lines,'行','line'),countLabel(data.rows.length,'条有效用量','usage record'),
          countLabel(t.duplicates,'条重复或重叠','duplicate or overlap','duplicates or overlaps'),countLabel(t.invalid-ignored,'条异常','invalid line')];
        $('qualityLabel').textContent=tr('解析详情　','Import details　')+details.join(' · ');
        $('qualityText').textContent=tr(
          `全批次共忽略 ${fmt(t.ignored)} 行非用量等记录。另跳过 ${t.oversized} 行超长记录，其中 ${ignored} 行可判定与用量无关。跳过 ${t.inheritedHeaders||0} 个继承文件头。Codex 累计下降 ${t.resets} 次，重叠中有 ${t.shadowed} 条快照因存在逐次用量而跳过。混合版本或残缺日志可能漏计。`+(data.skipped?`另有 ${data.skipped} 个不支持的文件被跳过。`:''),
          `Ignored ${fmt(t.ignored)} lines such as non-usage records. Skipped ${t.oversized} oversized lines, including ${ignored} identified as unrelated to usage. Also skipped ${t.inheritedHeaders||0} inherited headers. The Codex cumulative counter fell ${t.resets} times. Per-call records took precedence over ${t.shadowed} overlapping snapshots. Mixing versions or importing incomplete logs may cause undercounts.`+(data.skipped?' Skipped '+countLabel(data.skipped,'','unsupported file')+'.':''));
      }
      const s=summary;
      if(cfg.provider==='Codex'&&metric==='write')metric='fresh';
      $('tag').classList.toggle('real',!cfg.demo);$('tag').textContent=cfg.demo?tr('示例数据','Demo data'):tr('本地数据','Local data');
      const dates=multi?TD.labels(cfg).join(' / '):TD.iso(data.by[provider][0].time).slice(0,10)+tr(' 至 ',' to ')+TD.iso(data.by[provider].at(-1).time).slice(0,10);
      if(multi){
        const reviews=cfg.includeAudit?tr('含自动审核','With automated reviews'):tr('不含自动审核','Without automated reviews');
        $('status').textContent=cfg.provider+(cfg.provider==='Codex'?' · '+reviews:'')+' · '+dates+' · '
          +countLabel(s.items.length,'份汇总','summary','summaries')+tr('，排除 '+s.skipped+' 份重复',', '+countLabel(s.skipped,'','duplicate')+' skipped');
      }else{
        const selected=fmt(s.a.n+s.b.n)+' / '+fmt(data.by[provider].length);
        const mode=cfg.mode==='version'?tr('两版本覆盖时长可能不同','Version periods may differ in length'):tr('时间以 UTC 为准','Times in UTC');
        $('status').textContent=[dates,tr('已选 '+selected+' 次调用',selected+' calls selected'),countLabel(s.matched,'个可比组','matched group'),mode].join(' · ');
      }
      const ok=!!(s.a.n&&s.b.n);
      $('report').disabled=!ok;
      if(!multi){const bad=data.stats.invalid-(data.io?.oversizedIgnored||0);
        if(bad||data.skipped)msg(tr(`已跳过 ${bad} 行异常记录及 ${data.skipped} 个不支持的文件。可在页底查看解析详情。`,
          `Skipped ${countLabel(bad,'','invalid line')} and ${countLabel(data.skipped,'','unsupported file')}. See import details below.`))}
      let html=statsTiles(s);
      if(ok){
        const panel=multi?`<section class="panel"><div class="panelhead"><h2>${tr('团队对比','Team comparison')}</h2><select id="metric" aria-label="${tr('分析指标','Metric')}">${metricOptions()}</select></div>
          <h3>${countLabel(s.items.length,'份汇总','summary','summaries')} · ${countLabel(s.matched,'个可比组','matched group')}</h3>
          <p class="muted">${tr('按成员分别匹配工作负载。只计算各自的同组差值，再合并，不比较不同成员的项目。','We match workloads within each summary, then add the changes. Projects are never matched across members.')}</p>
          <br><p>${tr(`已排除 ${s.skipped} 份完全相同的汇总。部分重叠无法识别，相同数值可能来自不同成员。`,
            `Excluded ${countLabel(s.skipped,'','identical summary','identical summaries')}. Partial overlaps cannot be detected. Different members may have identical totals.`)}</p>
          <br><p class="insight">${tr('本结果基于手动提供的统计数字。请确认文件互不重叠，并核对来源。','This comparison uses manually supplied totals. Check the sources and make sure the files do not overlap.')}</p></section>`:chart(s);
        html+='<div class="grid">'+panel+breakdown(s)+'</div>';
      }else{
        const missing=!s.a.n&&!s.b.n?tr('两侧','either side'):!s.a.n?tr('基准 A ','baseline A'):tr('对照 B ','comparison B');
        html+=empty(tr('缺少'+missing+'的记录','No records for '+missing),
          tr('请调整上方分界时间或时长，或者同时导入两个时段的日志。同一分钟内的记录无法按分钟拆分。仅展示可用数据，暂停差异计算和导出。','Adjust the boundary or duration, or import both periods. The time picker cannot split records within the same minute. Comparisons and exports require data on both sides.'),
          tr('重新选择日志','Select logs again'))+(s.events.length?chart(s):'');
      }
      if(ok)html+=table(s)+totals(s);
      $('content').innerHTML=html;
      for(const el of document.querySelectorAll('[data-row]'))el.onclick=()=>inspect(Number(el.dataset.row));
      if($('explain'))set('explain',help);
      if($('metric'))$('metric').onchange=e=>{metric=e.target.value;refresh()};
      if($('more'))set('more',()=>{allGroups=!allGroups;refresh()});
      if($('start'))set('start',()=>$('import').click());
    }catch(e){$('content').textContent='';$('report').disabled=true;msg(e.message)}
  }
  function localizeDurations(){
    $('hours').innerHTML=[1,5,24,72,168,336,360,720].map(h=>'<option value="'+h+'">'+(h<24?countLabel(h,'小时','hour'):countLabel(h/24,'天','day'))+'</option>').join('');
  }
  localizeDurations();
  TDLocale.onChange(()=>{localizeDurations();refresh()});
  for(const id of ['mode','va','vb','pivot','hours'])$(id).onchange=e=>{
    const c=configs[provider],v=e.target.value;
    if(id==='va'||id==='vb'){
      const k=id[1],other=k==='a'?'b':'a';
      if(c[other]===v)c[other]=c[k];c[k]=v;
    }else if(id==='pivot'){
      const t=Date.parse(v+'Z');
      if(!Number.isFinite(t)||t<1||t>=32503680000000){e.target.value=TD.iso(c.pivot);msg(tr('请使用 1970 年至 2999 年内的完整 UTC 时间。','Enter a complete UTC date and time from 1970 to 2999.'));return}
      c.pivot=t;
    }else c[id]=id==='hours'?Number(v):v;
    allGroups=false;refresh();
  };
  function install(parsed,files,demo,skipped=0,builtin=false,io=null){
    if(!parsed.rows.length)throw Error(tr('未找到可用记录。请选择含 assistant 用量或 Codex token 事件的日志文件。原数据未更改。','No usable records found. Choose logs with assistant usage or Codex token events. Previous data is unchanged.'));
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
      const body=TDReportPage(snap,TDLocale.lang);
      const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([body],{type:'text/html;charset=utf-8'}));
      a.download='TraceDelta-'+(data.demo?'example':'local')+'-30d.html';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    }catch(e){
      if(e.message==='合计超出安全数值范围')msg(tr(e.message,'The total exceeds the safe numeric range.'));
      else if(e.message==='窗口内没有可分析的 Codex 工作记录，请调整截止时间或文件范围。')
        msg(tr(e.message,'No Codex work records in this window. Adjust the end time or file selection.'));
      else msg(e.message);
    }
  });
  set('personal',()=>{tab='personal';allGroups=false;refresh()});
  set('team',()=>{tab='team';allGroups=false;refresh()});
  set('clear',()=>{
    data=team=summary=cfg=null;configs={};provider='';$('qualityText').textContent='';$('qualityLabel').textContent='';
    $('dialogBody').replaceChildren();$('va').replaceChildren();$('vb').replaceChildren();$('pivot').value='';
    refresh();msg(tr('本页已清空。原始文件和下载内容保持不变。','This tab is clear. Original files and downloads are unchanged.'));
  });
  set('import',()=>{
    if(tab==='team'){
      modal(tr('合并团队汇总','Merge team summaries'),tr(
        '<p>一次选择最多 200 份同一工具、同一对比范围和审核设置的团队 JSON。新一批成功导入后替换当前团队结果。</p><p>内容完全相同的统计会被合并。无法检测部分重叠的日志，也可能合并数值恰好相同的两人。请先核对来源。</p><button id="pickTeam" class="btn primary">选择 JSON 汇总</button>',
        '<p>Select up to 200 team JSON files with the same tool, scope and review setting. A successful import replaces the current team results.</p><p>Identical summaries count once, even if they belong to different members. Partial overlaps cannot be detected. Check the sources first.</p><button id="pickTeam" class="btn primary">Choose JSON summaries</button>'));
      set('pickTeam',()=>$('summaries').click());return;
    }
    modal(tr('导入本地日志','Import local logs'),`<p>${tr('选择同一工具的多次会话，尽量包含子代理目录。导入成功后将替换本次个人复盘。','Select multiple sessions for the same tool. Include subagent folders where possible. A successful import replaces your current usage review.')}</p>
    <div class="drop" id="drop"><h3>${tr('拖放 JSONL 文件到这里','Drop JSONL files here')}</h3>
      <p class="note">${tr('支持 .jsonl / .ndjson 及 Zstd、gzip 压缩文件<br>分块读取大文件，不再限制单批体积','Supports .jsonl and .ndjson, including Zstd and gzip files.<br>Large files are read in chunks with no fixed batch size limit.')}</p>
      <div class="row"><button class="btn primary" id="pick">${tr('选择文件','Choose files')}</button><button class="btn" id="dir">${tr('选择文件夹','Choose folder')}</button></div></div>
    <p>Claude Code　<code>~/.claude/projects</code><br>Codex　<code>~/.codex/sessions</code></p>
    <p class="note">${tr('Mac 文件窗口按 ⌘⇧G 可粘贴路径。只选会话文件或目录。浏览器可能把选择目录称为“上传”，日志只在本地解析。','On macOS, press ⌘⇧G in the file picker to paste a path. Select only session files or folders. Your browser may call folder selection an “upload”. TraceDelta processes your files locally and never uploads them.')}</p>`);
    set('pick',()=>$('files').click());set('dir',()=>$('folder').click());
    $('dir').hidden=!('webkitdirectory' in $('folder'));
    const d=$('drop');d.ondragover=e=>{e.preventDefault();d.classList.add('over')};d.ondragleave=()=>d.classList.remove('over');
    d.ondrop=e=>{e.preventDefault();loadFiles([...e.dataTransfer.files],false)};
  });
  async function loadFiles(list,multi){
    if(!list.length||busy)return;
    busy=true;$('language').disabled=true;
    modal(tr('正在本机解析','Processing locally'),`<p id="phase">${tr('准备文件…','Preparing files…')}</p><progress id="bar" value="0" max="1"></progress>
      <p class="note">${tr('关闭窗口可取消解析，保留先前的结果。','Close this dialog to cancel and keep your previous results.')}</p>`);
    let cancel=false;
    const stop=()=>{cancel=true};
    const dialog=$('modal');dialog.addEventListener('close',stop,{once:true});
    const check=()=>{if(cancel||!dialog.open)throw Error(tr('已取消导入。','Import canceled.'))};
    try{
      if(multi){
        if(list.length>200||list.some(f=>f.size>16384))throw Error(tr('每批最多 200 份团队 JSON，每份不超过 16 KiB。','Choose up to 200 team JSON files, each no larger than 16 KiB.'));
        const vals=[];
        for(const f of list){
          let v;try{v=JSON.parse(await f.text())}catch{throw Error(tr('无法读取团队 JSON，请重新导出。','Could not read the team JSON. Export the file again.'))}
          check();vals.push(v);
        }
        let next;try{next=TD.merge(vals)}catch(e){throw Error(e instanceof TypeError?tr('团队汇总格式错误。','Invalid team summary format.'):e.message)}
        team=next;allGroups=false;tab='team';refresh();
      }else{
        const {parsed,io,samples,skipped}=await TDBrowser.load(list,check,(i,n,read,total)=>{
          $('phase').textContent=tr('读取 ','Reading ')+i+' / '+n+' · '+fmt(read/1048576)+' / '+fmt(total/1048576)+' MiB';
          $('bar').value=total?read/total:0;
        });
        check();install(parsed,io.files,!!samples,skipped,false,io);
      }
      dialog.close();
    }catch(e){
      if(!cancel&&dialog.open){
        const reason=e instanceof DOMException?tr('无法读取所选文件，请检查权限并重新选择。','Could not read the selected files. Check permissions and try again.'):e.message;
        modal(tr('未能导入','Import failed'),'<p>'+esc(reason)+'</p><button class="btn" id="again">'+tr('重新选择','Choose again')+'</button>');
        set('again',()=>$('import').click());
      }
    }finally{busy=false;$('language').disabled=false;dialog.removeEventListener('close',stop)}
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
    modal(tr('导出前预览','Export preview'),`<p>${tr('仅含工具、范围和统计数字。已排除路径、模型名、提示词、会话 ID 和文件名。请确认这些汇总可以分享。','Only the tool, scope and totals are included. Paths, models, prompts, session IDs and filenames are excluded. Check that these aggregates are safe to share.')}</p>
      <pre id="preview"></pre><div class="row"><button class="btn primary" id="md">${tr('下载 Markdown','Download Markdown')}</button>
      ${summary.items?'':'<button class="btn" id="json">'+tr('下载团队 JSON','Download team JSON')+'</button>'}</div>
      <p class="note">${tr('Markdown 可供支持人员核查。个人复盘还可导出团队 JSON，用于在本页“团队汇总”合并。','Use Markdown for support requests. Export team JSON from Usage review to combine files in Team summary.')}</p>`);
    $('preview').textContent=md;set('md',()=>download(md,'md'));
    if($('json'))set('json',()=>{
      try{download(JSON.stringify(TD.pack(cfg,summary),null,2),'json')}catch(e){$('preview').textContent=e.message}
    });
  });
  let narrow=innerWidth<600;
  window.addEventListener('resize',()=>{if(narrow!==(innerWidth<600)){narrow=innerWidth<600;refresh()}});
  example();
})();
