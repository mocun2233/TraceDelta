(() => {
  'use strict';
  const d=JSON.parse(document.getElementById('payload').textContent);
  const $=id=>document.getElementById(id), el=(id,html)=>{$(id).innerHTML=html};
  const fmt=n=>n.toLocaleString('en-US',{maximumFractionDigits:1});
  const pct=(a,b)=>b?fmt(a/b*100)+'%':'—';
  const short=n=>n>=1e8?fmt(n/1e8)+' 亿':n>=1e4?fmt(n/1e4)+' 万':fmt(n);
  const tiny=n=>n>=1e9?fmt(n/1e9)+'B':n>=1e6?fmt(n/1e6)+'M':n>=1e3?fmt(n/1e3)+'k':fmt(n);
  const local=t=>new Date(t+28800000).toISOString().slice(0,19).replace('T',' ');
  const when=t=>local(t).slice(5,16),size=n=>n>=1e9?fmt(n/1e9)+' GB':fmt(n/1e6)+' MB';
  const point=i=>'<span class="point" style="background:'+colors[i]+'"></span>';
  const names={n:'工作调用',fresh:'新增输入',read:'缓存读取',out:'模型输出'};
  const colors=['var(--green)','var(--blue)','var(--gold)'],rn=['主会话','工作子代理','自动审核'];
  const row=(a,b)=>'<div class="split"><span>'+a+'</span><span>'+b+'</span></div>';
  const line=(n,max,color)=>'<div class="line"><i style="background:'+color+';width:'+(max?Math.min(n/max*100,100):0)+'%"></i></div>';
  const table=(heads,lines)=>'<div class="scroll"><table><thead><tr>'+heads.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+lines.map(items=>'<tr>'+items.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
  const work=d.work;
  $('print').onclick=()=>window.print();
  $('badge').textContent=d.demo?'虚构示例':'本机数据';
  if(d.demo)$('badge').className='example';
  $('period').textContent=local(d.start)+' — '+local(d.end);
  $('count').textContent=fmt(d.threads)+' 个工作线程　/　'+fmt(d.roots)+' 个根任务';
  el('summary',Object.entries(names).map(([k,n],i)=>'<div class="card"><p>'+n+(i?' · token':' · 次')+'</p><b title="'+fmt(work[k])+'">'+(i?short(work[k]):fmt(work[k]))+'</b><p>近 7 天占 '+pct(d.recent7[k],work[k])+'</p></div>').join(''));
  let metric='n',pos=0,review=false;
  function nav(id,entries,key,go){
    el(id,entries.map(([k,v])=>'<button data-key="'+k+'" class="'+(k===key?'active':'')+'" aria-pressed="'+(k===key)+'">'+v+'</button>').join(''));
    for(const b of $(id).children)b.onclick=()=>go(b.dataset.key);
  }
  const value=x=>x.work[metric]+(review?x.roles[2][metric]:0);
  const peak=()=>d.daily.reduce((i,x,j,a)=>value(x)>value(a[i])?j:i,0);
  function select(i){
    pos=i;
    const v=d.daily[pos];
    const measure=metric==='n'?'调用':names[metric];
    el('focus','<h3>'+v.day+(v.partial?' · 部分时段':'')+(pos===peak()&&value(v)>0?' · 峰值':'')+'</h3><strong>'+fmt(value(v))+'</strong> '+measure+
      v.roles.map((r,j)=>row(point(j)+rn[j],fmt(r[metric]))).join('')+
      '<p class="hint">'+(value(v)?'工作'+measure+'占 30 天的 '+pct(v.work[metric],work[metric])+'。':'该日没有对应记录。')+(review?'已叠加审核。':'审核单列，未计入柱高。')+'</p>');
    for(const [j,b] of [...$('chart').querySelectorAll('button')].entries()){
      b.classList.toggle('selected',j===pos);b.setAttribute('aria-pressed',String(j===pos));
    }
  }
  function draw(){
    nav('metrics',Object.entries({...names,n:'调用次数'}),metric,k=>{metric=k;pos=peak();draw()});
    const top=Math.max(1,...d.daily.map(value)),unit=10**Math.floor(Math.log10(top/4)),max=Math.ceil(top/4/unit)*unit*4;
    const guides=Array.from({length:5},(_,i)=>'<div class="gridline" style="bottom:calc('+i*25+'% + '+(27*(1-i/4))+'px)"><span>'+tiny(max*i/4)+'</span></div>');
    const bars=d.daily.map((v,i)=>{
      const text=v.day+' · '+fmt(value(v));
      return '<button class="bar" title="'+text+'" aria-label="'+text+'">'+[2,1,0].filter(j=>(review||j<2)&&v.roles[j][metric]).map(j=>'<i style="height:'+v.roles[j][metric]/max*100+'%;background:'+colors[j]+'"></i>').join('')+
      (i%(innerWidth<620?6:3)===0?'<small>'+v.day.slice(5).replace('-','/')+'</small>':'')+'</button>';
    });
    el('chart',guides.join('')+'<div class="bars">'+bars.join('')+'</div>');
    [...$('chart').querySelectorAll('button')].forEach((b,j)=>{b.onclick=()=>select(j);b.onfocus=()=>select(j)});
    select(pos);
  }
  $('reviews').onchange=e=>{review=e.target.checked;pos=peak();draw()};
  pos=peak();draw();
  window.addEventListener('resize',draw);
  el('roles',d.roles.map((v,i)=>'<div class="breakdown">'+row(point(i)+'<b>'+rn[i]+'</b>',fmt(v.n)+' 次 · '+(i===2?'单列':pct(v.n,work.n)))+line(v.n,i===2?d.all.n:work.n,colors[i])+
      '<p>新增输入 '+short(v.fresh)+'　读取 '+short(v.read)+'　输出 '+short(v.out)+'</p></div>').join('')+
      '<p class="hint">主会话与子代理按工作调用计算占比。审核条形按全部 '+fmt(d.all.n)+' 条记录计算。是否扣减订阅额度由服务端决定。</p>');
  const ideas=[
    ['先检查长时间中断后的上下文','同一线程间隔至少 4 小时后恢复 '+fmt(d.gaps.n)+' 次，占新增输入 '+pct(d.gaps.fresh,work.fresh)+'。其中 '+d.bursts.n+' 次单次新增至少 5 万。跨天时可先整理简短交接摘要。'],
    ['为长任务设置阶段检查点',d.heavy+' 个任务各调用至少 100 次，合计占工作调用 '+pct(d.heavyCalls,work.n)+'。先试跑一个样本，再批量执行；重复读取前核对已有结果。'],
    ['把并行工作拆成互不重复的部分','工作子代理贡献 '+pct(d.roles[1].fresh,work.fresh)+' 的新增输入和 '+pct(d.roles[1].out,work.out)+' 的输出。优先给不同代理分配独立材料和明确范围。']
  ];
  el('ideas',ideas.map(([h,p],i)=>'<div class="tip"><b>0'+(i+1)+'</b><div><h3>'+h+'</h3><p>'+p+'</p></div></div>').join(''));
  $('coverage').textContent='有根任务标识的工作调用占 '+pct(d.mapped,work.n)+'，缺失标识的记录仍计入工作总数。';
  el('tasks',d.top.length?table(['编号','首末调用 · 北京时间','调用','子代理调用','新增输入','缓存读取','输出','主要强度','同期周表'],d.top.map((v,i)=>[
    '<b>T'+String(i+1).padStart(2,'0')+'</b>',when(v.start)+' → '+(when(v.start).slice(0,5)===when(v.end).slice(0,5)?when(v.end).slice(-5):when(v.end)),
    '<b>'+fmt(v.work.n)+'</b>',fmt(v.sub.n),fmt(v.work.fresh),short(v.work.read),fmt(v.work.out),v.effort,v.meter?v.meter.join('% → ')+'%':'—'
  ])):'<p class="note">这批数据没有根任务标识。</p>');
  function meters(k){
    const v=k==='five'?d.five:d.week,hit=v.filter(x=>x.max>=100);
    nav('windows',[['week','周窗口'],['five','5 小时窗口']],k,meters);
    el('meter',v.length?'<div class="note">'+v.length+' 个观测窗口，'+hit.length+' 个曾显示达到 100%。</div>'+table(['首次观测','末次观测','首值 → 末值','最高值'],v.slice().reverse().map(x=>[when(x.start),when(x.end),x.first+'% → '+x.last+'%','<b class="'+(x.max>=100?'alert':'')+'">'+x.max+'%</b>'])):'<p class="note">没有对应额度快照，无法推断额度变化。</p>');
  }
  meters('week');
  el('effort',d.efforts.map(v=>'<div style="margin-top:11px">'+row('<b>'+v.key+'</b>',fmt(v.n)+' 次 · '+pct(v.n,work.n))+line(v.n,work.n,colors[0])+'</div>').join('')+
    table(['窗口','工作调用','新增输入','输出'],[['前 15 天',d.previous],['后 15 天',d.recent],['近 7 天',d.recent7]].map(([name,a])=>[name,fmt(a.n),short(a.fresh),short(a.out)]))+
    '<p class="hint">近 7 天包含在后 15 天内。强度分布描述使用习惯，不能据此测算降档能节省多少额度。</p>');
  const io=d.io,s=d.parser,bad=Math.max(0,s.invalid-io.oversizedIgnored);
  el('audit','<div class="meta">'+[fmt(io.files)+' 份文件',fmt(io.compressed)+' 份压缩',io.bytes?'读取 '+size(io.bytes):'内置样例',io.biggest?'最大文件 '+size(io.biggest):'',fmt(s.inheritedHeaders)+' 个继承头已排除',fmt(s.duplicates)+' 条重复或重叠快照'].filter(Boolean).map(x=>'<span>'+x+'</span>').join('')+'</div>'+
    '<p>扫描统计覆盖整批文件。窗口按事件时间左闭右开，首尾日可能不完整。主会话与工作子代理合计为工作量，自动审核单列。超长行 '+s.oversized+' 条，已识别非用量 '+io.oversizedIgnored+' 条。另有 '+bad+' 条异常或无法确认，可能影响完整性。</p>'+
    '<p>新增输入为输入减缓存读取，输出已包含推理。按同线程上一次可见调用计算中断；缺失的历史无法还原。旧格式累计差可能代表多次调用。混合格式同线程优先逐响应，可能缺少早期片段。</p>'+
    '<p>周表和 5 小时表取本地快照。重置时间相差 120 秒以内按同一窗口汇总，不跨窗口相加。快照受并行任务、其他设备、重置与更新延迟影响。Token 与真实扣费不等价。</p>');
})();
