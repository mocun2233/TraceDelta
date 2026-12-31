(() => {
  'use strict';
  const $=id=>document.getElementById(id), el=(id,html)=>{$(id).innerHTML=html};
  const d=JSON.parse($('payload').textContent), work=d.work;
  const language=$('reportLang');
  language.value=document.documentElement.dataset.lang;
  let en=false, names, rn, metric='n',pos=0,review=false,selectedWindow='week';
  const t=(zh,english)=>en?english:zh;
  const fmt=n=>n.toLocaleString('en-US',{maximumFractionDigits:1});
  const pct=(a,b)=>b?fmt(a/b*100)+'%':'—';
  const tiny=n=>n>=1e9?fmt(n/1e9)+'B':n>=1e6?fmt(n/1e6)+'M':n>=1e3?fmt(n/1e3)+'k':fmt(n);
  const short=n=>en?tiny(n):n>=1e8?fmt(n/1e8)+' 亿':n>=1e4?fmt(n/1e4)+' 万':fmt(n);
  const calls=n=>fmt(n)+t(' 次',n===1?' call':' calls');
  const local=t=>new Date(t+28800000).toISOString().slice(0,19).replace('T',' ');
  const when=t=>local(t).slice(5,16),size=n=>n>=1e9?fmt(n/1e9)+' GB':fmt(n/1e6)+' MB';
  const effort=k=>['minimal','low','medium','high','xhigh','ultra','max','none'].includes(k)?k:t('其他或未知','Other or unknown');
  const colors=['var(--green)','var(--blue)','var(--gold)'];
  const point=i=>'<span class="point" style="background:'+colors[i]+'"></span>';
  const row=(a,b)=>'<div class="split"><span>'+a+'</span><span>'+b+'</span></div>';
  const line=(n,max,color)=>'<div class="line"><i style="background:'+color+';width:'+(max?Math.min(n/max*100,100):0)+'%"></i></div>';
  const table=(heads,lines)=>'<div class="scroll"><table><thead><tr>'+heads.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+lines.map(items=>'<tr>'+items.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
  function summary(){
    $('badge').textContent=d.demo?t('虚构示例','Synthetic demo'):t('本机数据','Local data');
    $('badge').className=d.demo?'example':'';
    $('period').textContent=local(d.start)+' — '+local(d.end)+' · UTC+8';
    $('count').textContent=fmt(d.threads)+t(' 个工作线程　/　',' work threads / ')+fmt(d.roots)+t(' 个根任务',' root tasks');
    el('summary',Object.entries(names).map(([k,n],i)=>'<div class="card"><p>'+n+(i?t(' · token',' · tokens'):t(' · 次',''))+'</p><b title="'+fmt(work[k])+'">'+(i?short(work[k]):fmt(work[k]))+'</b><p>'+t('近 7 天占 ','Last 7 days · ')+pct(d.recent7[k],work[k])+'</p></div>').join(''));
  }
  function nav(id,entries,key,go){
    el(id,entries.map(([k,v])=>'<button data-key="'+k+'" class="'+(k===key?'active':'')+'" aria-pressed="'+(k===key)+'">'+v+'</button>').join(''));
    for(const b of $(id).children)b.onclick=()=>go(b.dataset.key);
  }
  const value=x=>x.work[metric]+(review?x.roles[2][metric]:0);
  const peak=()=>d.daily.reduce((i,x,j,a)=>value(x)>value(a[i])?j:i,0);
  function select(i){
    pos=i;
    const v=d.daily[pos];
    const measure=metric==='n'?t('调用','calls'):names[metric];
    const share=pct(v.work[metric],work[metric]);
    el('focus','<h3>'+v.day+(v.partial?t(' · 部分时段',' · Partial day'):'')+(pos===peak()&&value(v)>0?t(' · 峰值',' · Peak'):'')+'</h3><strong>'+fmt(value(v))+'</strong> '+measure+
      v.roles.map((r,j)=>row(point(j)+rn[j],fmt(r[metric]))).join('')+
      '<p class="hint">'+(value(v)?t('工作'+measure+'占 30 天的 '+share+'。','Share of the 30-day work total · '+share+'. '):t('该日没有对应记录。','No matching records for this day. '))+
      (review?t('已叠加审核。','Bars include reviews.'):t('审核单列，未计入柱高。','Bars exclude reviews.'))+'</p>');
    for(const [j,b] of [...$('chart').querySelectorAll('button')].entries()){
      b.classList.toggle('selected',j===pos);b.setAttribute('aria-pressed',String(j===pos));
    }
  }
  function draw(){
    nav('metrics',Object.entries({...names,n:t('调用次数','Calls')}),metric,k=>{metric=k;pos=peak();draw()});
    const top=Math.max(1,...d.daily.map(value)),unit=10**Math.floor(Math.log10(top/4)),max=Math.ceil(top/4/unit)*unit*4;
    const guides=Array.from({length:5},(_,i)=>'<div class="gridline" style="bottom:calc('+i*25+'% + '+(27*(1-i/4))+'px)"><span>'+tiny(max*i/4)+'</span></div>');
    const bars=d.daily.map((v,i)=>{
      const text=v.day+' · '+fmt(value(v))+' '+(metric==='n'?t('调用','calls'):names[metric]);
      return '<button class="bar" title="'+text+'" aria-label="'+text+'">'+[2,1,0].filter(j=>(review||j<2)&&v.roles[j][metric]).map(j=>'<i style="height:'+v.roles[j][metric]/max*100+'%;background:'+colors[j]+'"></i>').join('')+
      (i%(innerWidth<620?6:3)===0?'<small>'+v.day.slice(5).replace('-','/')+'</small>':'')+'</button>';
    });
    el('chart',guides.join('')+'<div class="bars">'+bars.join('')+'</div>');
    [...$('chart').querySelectorAll('button')].forEach((b,j)=>{b.onclick=()=>select(j);b.onfocus=()=>select(j)});
    select(pos);
  }
  function roles(){
    el('roles',d.roles.map((v,i)=>'<div class="breakdown">'+row(point(i)+'<b>'+rn[i]+'</b>',calls(v.n)+' · '+(i===2?t('单列','separate'):pct(v.n,work.n)))+line(v.n,i===2?d.all.n:work.n,colors[i])+
      '<p>'+t('新增输入 ','Fresh input ')+short(v.fresh)+t('　读取 ',' · Cached ')+short(v.read)+t('　输出 ',' · Output ')+short(v.out)+'</p></div>').join('')+
      '<p class="hint">'+t('主会话与子代理按工作调用计算占比。审核条形按全部 '+fmt(d.all.n)+' 条记录计算。是否扣减订阅额度由服务端决定。',
      'Main threads and subagents use work calls as the denominator. The review bar uses all '+fmt(d.all.n)+' records. The service determines how calls count toward your quota.')+'</p>');
  }
  function recommendations(){
    const fresh=pct(d.gaps.fresh,work.fresh), heavy=pct(d.heavyCalls,work.n),
      agentInput=pct(d.roles[1].fresh,work.fresh),agentOutput=pct(d.roles[1].out,work.out);
    const ideas=[
      [t('先检查长时间中断后的上下文','Check the first call after a break'),
        t('同一线程间隔至少 4 小时后恢复 '+fmt(d.gaps.n)+' 次，占新增输入 '+fresh+'。其中 '+fmt(d.bursts.n)+' 次单次新增至少 5 万。4 小时仅用于筛查，不代表会话过长。下次可用简短交接摘要做对照。',
          'Resuming a thread after at least 4 hours accounted for '+calls(d.gaps.n)+' and '+fresh+' of fresh input. Of these, '+fmt(d.bursts.n)+' used at least 50,000 fresh tokens each. The gap flags calls for review. It does not measure context length. Try a short handoff and compare.')],
      [t('为长任务设置阶段检查点','Set checkpoints for large tasks'),
        t(fmt(d.heavy)+' 个任务各调用至少 100 次，合计占工作调用 '+heavy+'。先试跑一个样本，再批量执行。重复读取前核对已有结果。',
          'Tasks with 100 or more calls ('+fmt(d.heavy)+') accounted for '+heavy+' of work calls. Try one sample before a full batch and reuse results where possible.')],
      [t('把并行工作拆成互不重复的部分','Divide parallel work by scope'),
        t('工作子代理贡献 '+agentInput+' 的新增输入和 '+agentOutput+' 的输出。优先给不同代理分配独立材料和明确范围。',
          'Subagents accounted for '+agentInput+' of fresh input and '+agentOutput+' of output. Give each agent a distinct set of materials and a clear scope.')]
    ];
    el('ideas',ideas.map(([h,p],i)=>'<div class="tip"><b>0'+(i+1)+'</b><div><h3>'+h+'</h3><p>'+p+'</p></div></div>').join(''));
  }
  function tasks(){
    $('coverage').textContent=t('有根任务标识的工作调用占 '+pct(d.mapped,work.n)+'，缺失标识的记录仍计入工作总数。',
      pct(d.mapped,work.n)+' of work calls have a root task ID. Totals include those without IDs.');
    const heads=t(['编号','首末调用 · 北京时间','调用','子代理调用','新增输入','缓存读取','输出','主要强度','同期周表'],
      ['ID','First to last · UTC+8','Calls','Subagent calls','Fresh input','Cache reads','Output','Effort','Weekly quota']);
    el('tasks',d.top.length?table(heads,d.top.map((v,i)=>[
      '<b>T'+String(i+1).padStart(2,'0')+'</b>',when(v.start)+' → '+(when(v.start).slice(0,5)===when(v.end).slice(0,5)?when(v.end).slice(-5):when(v.end)),
      '<b>'+fmt(v.work.n)+'</b>',fmt(v.sub.n),fmt(v.work.fresh),short(v.work.read),fmt(v.work.out),effort(v.effort),v.meter?v.meter.join('% → ')+'%':'—'
    ])):'<p class="note">'+t('这批数据没有根任务标识。','These records have no root task IDs.')+'</p>');
  }
  function meters(k){
    selectedWindow=k;
    const v=k==='five'?d.five:d.week,hit=v.filter(x=>x.max>=100);
    nav('windows',[['week',t('周窗口','Weekly')],['five',t('5 小时窗口','5 hours')]],k,meters);
    const reached=t(v.length+' 个观测窗口，'+hit.length+' 个曾显示达到 100%。',hit.length+' of '+v.length+' observed windows reached 100%.');
    const heads=t(['首次观测','末次观测','首值 → 末值','最高值'],['First seen','Last seen','First → last','Peak']);
    el('meter',v.length?'<div class="note">'+reached+'</div>'+table(heads,v.slice().reverse().map(x=>[when(x.start),when(x.end),x.first+'% → '+x.last+'%','<b class="'+(x.max>=100?'alert':'')+'">'+x.max+'%</b>'])):'<p class="note">'+t('没有对应额度快照，无法推断额度变化。','No matching quota snapshots. Changes cannot be inferred.')+'</p>');
  }
  function activity(){
    const heads=t(['窗口','工作调用','新增输入','输出'],['Period','Work calls','Fresh input','Output']);
    el('effort',d.efforts.map(v=>'<div style="margin-top:11px">'+row('<b>'+effort(v.key)+'</b>',calls(v.n)+' · '+pct(v.n,work.n))+line(v.n,work.n,colors[0])+'</div>').join('')+
      table(heads,[[t('前 15 天','First 15 days'),d.previous],[t('后 15 天','Last 15 days'),d.recent],[t('近 7 天','Last 7 days'),d.recent7]].map(([name,a])=>[name,fmt(a.n),short(a.fresh),short(a.out)]))+
      '<p class="hint">'+t('近 7 天包含在后 15 天内。强度分布描述使用习惯，不能据此测算降档能节省多少额度。','The last 7 days are part of the last 15 days. Effort shares alone cannot predict savings from a lower setting.')+'</p>');
  }
  function coverage(){
    const io=d.io,s=d.parser,bad=Math.max(0,s.invalid-io.oversizedIgnored);
    const tags=[
      fmt(io.files)+t(' 份文件',io.files===1?' file':' files'),
      fmt(io.compressed)+t(' 份压缩',' compressed'),
      io.bytes?t('读取 ','Read ')+size(io.bytes):t('内置样例','Built-in demo'),
      io.biggest?t('最大文件 ','Largest file ')+size(io.biggest):'',
      fmt(s.inheritedHeaders)+t(' 个继承头已排除',' inherited headers excluded'),
      fmt(s.duplicates)+t(' 条重复或重叠快照',' duplicate or overlapping snapshots')
    ];
    const notes=[
      t('扫描统计覆盖整批文件。窗口按事件时间左闭右开，首尾日可能不完整。主会话与工作子代理合计为工作量，自动审核单列。超长行 '+s.oversized+' 条，已识别非用量 '+io.oversizedIgnored+' 条。另有 '+bad+' 条异常或无法确认，可能影响完整性。',
        'Scan counts cover all selected files. Event times include the start and exclude the end. The first and last days may be partial. Work combines main threads and working subagents. Reviews are separate. Of '+s.oversized+' oversized lines, '+io.oversizedIgnored+' were unrelated to usage. Invalid or unclassified lines ('+bad+') can affect coverage.'),
      t('新增输入为输入减缓存读取，输出已包含推理。中断按同线程上一次可见调用计算，缺失的历史无法还原。旧格式累计差可能代表多次调用。混合格式同线程优先逐响应，可能缺少早期片段。',
        'Fresh input excludes cached reads. Output includes reasoning. Gaps use the previous visible call in the same thread. Missing history cannot be reconstructed. Older cumulative deltas can represent multiple calls. When formats overlap, per-response records take precedence and earlier segments may be missing.'),
      t('周表和 5 小时表取本地快照。重置时间相差 120 秒以内按同一窗口汇总，不跨窗口相加。快照受并行任务、其他设备、重置与更新延迟影响。Token 与真实扣费不等价。',
        'Weekly and 5-hour snapshots use logged reset times. Resets within 120 seconds form a single window. Percentages are never added across windows. Concurrent tasks, other devices, resets and delays can affect readings. Token counts cannot establish actual charges.')
    ];
    el('audit','<div class="meta">'+tags.filter(Boolean).map(x=>'<span>'+x+'</span>').join('')+'</div>'+notes.map(s=>'<p>'+s+'</p>').join(''));
  }
  function render(){
    const browser=navigator.languages?.[0]||navigator.language||'en';
    en=language.value==='auto'?!/^zh(?:[-_]|$)/i.test(browser):language.value==='en';
    document.documentElement.lang=t('zh-CN','en');
    document.title=t('TraceDelta · Codex 30 天复盘','TraceDelta · Codex 30-day report');
    for(const node of document.querySelectorAll('[data-zh]'))node.textContent=t(node.dataset.zh,node.dataset.en);
    $('metrics').setAttribute('aria-label',t('趋势指标','Trend metric'));
    $('windows').setAttribute('aria-label',t('额度窗口','Quota window'));
    names=t({n:'工作调用',fresh:'新增输入',read:'缓存读取',out:'模型输出'},
            {n:'Work calls',fresh:'Fresh input',read:'Cache reads',out:'Output'});
    rn=t(['主会话','工作子代理','自动审核'],['Main threads','Subagents','Automated reviews']);
    summary();draw();roles();recommendations();tasks();meters(selectedWindow);activity();coverage();
  }
  $('print').onclick=()=>window.print();
  $('reviews').onchange=e=>{review=e.target.checked;pos=peak();draw()};
  language.onchange=render;
  window.addEventListener('languagechange',()=>{if(language.value==='auto')render()});
  window.addEventListener('resize',draw);
  pos=peak();
  render();
})();
