// Completely local. Only numeric aggregates and a fixed vocabulary leave this module.
(() => {
  'use strict';
  const DAY=86400000,HOUR=3600000, zone=8*HOUR;
  const date=t=>new Date(t+zone).toISOString().slice(0,10);
  const group=(xs,fn)=>{
    const m=new Map();
    for(const x of xs){const k=fn(x);if(!m.has(k))m.set(k,[]);m.get(k).push(x)}
    return [...m.entries()];
  };
  const sum=(a,k)=>a.reduce((s,r)=>s+(r[k]||0),0);
  function stats(v){
    const s={n:v.length,fresh:sum(v,'input')+sum(v,'write'),read:sum(v,'read'),out:sum(v,'output')};
    if(!Number.isSafeInteger(s.fresh+s.read+s.out))throw Error('合计超出安全数值范围');
    return s;
  }
  const work=r=>r.role!=='review', sub=r=>r.role==='subagent';
  function roles(v){return [stats(v.filter(x=>x.role==='main')),stats(v.filter(sub)),stats(v.filter(x=>!work(x)))]}
  const effort=x=>['low','medium','high','xhigh','ultra','minimal','none','max'].includes(x.effort)?x.effort:'其他或未知';
  function windows(points,minutes){
    const groups=[];
    for(const q of points.filter(q=>q.minutes===minutes).sort((a,b)=>a.reset-b.reset)){
      // Bucket only near-identical reset times. Never add percentages across resets.
      if(!groups.length||q.reset-groups.at(-1)[0].reset>120000)groups.push([]);
      groups.at(-1).push(q);
    }
    return groups.map(g=>{
      g.sort((a,b)=>a.time-b.time);
      return {start:g[0].time,end:g.at(-1).time,first:g[0].used,last:g.at(-1).used,
        max:g.reduce((m,r)=>Math.max(m,r.used),0),count:g.length,hit:g.find(r=>r.used>=100)?.time||0};
    }).sort((a,b)=>a.start-b.start);
  }
  function report(parsed,end,io={},demo=false){
    const start=end-30*DAY, inside=r=>r.time>=start&&r.time<end;
    const all=parsed.rows.filter(r=>r.provider==='Codex').sort((x,y)=>x.time-y.time);
    const rows=all.filter(inside), jobs=rows.filter(work);
    if(!jobs.length)throw Error('窗口内没有可分析的 Codex 工作记录，请调整截止时间或文件范围。');
    const points=(parsed.limits||[]).filter(inside);
    const week=windows(points,10080),five=windows(points,300);
    const prev=new Map(),gaps=[],bursts=[];
    for(const x of all){
      if(!work(x)||x.time>=end||x.session==='未知')continue;
      const p=prev.get(x.session);
      prev.set(x.session,x.time);
      if(x.time<start||!p||x.time-p<4*HOUR)continue;
      gaps.push(x);if(x.input>=50000)bursts.push(x);
    }
    const daily=[];
    for(let t=Math.floor((start+zone)/DAY)*DAY-zone;t<end;t+=DAY){
      const dayRows=rows.filter(x=>x.time>=t&&x.time<t+DAY);
      daily.push({day:date(t),partial:t<start||t+DAY>end,roles:roles(dayRows),work:stats(dayRows.filter(work))});
    }
    const units=group(jobs.filter(r=>r.root),r=>r.root).map(([,a])=>{
      const z={start:a[0].time,end:a.at(-1).time,work:stats(a),sub:stats(a.filter(sub))};
      z.effort=group(a,effort).sort((a,b)=>b[1].length-a[1].length)[0][0];
      return z;
    }).sort((a,b)=>b.work.n-a.work.n);
    const top=units.slice(0,10);
    for(const v of top){
      const b=points.filter(x=>x.minutes===10080&&x.time>=v.start-2000&&x.time<=v.end+5000);
      const g=windows(b,10080);
      if(g.length===1&&g[0].count>=2&&g[0].last>=g[0].first)v.meter=[g[0].first,g[0].last];
      v.concurrent=jobs.filter(x=>x.time>=v.start&&x.time<=v.end).length;
    }
    const totals=stats(jobs);
    const heavy=units.filter(u=>u.work.n>=100);
    const previous=stats(jobs.filter(x=>x.time<end-15*DAY)), recent=stats(jobs.filter(x=>x.time>=end-15*DAY));
    const s=parsed.stats, fields=(obj,keys)=>Object.fromEntries(keys.map(k=>[k,Number.isSafeInteger(obj[k])?obj[k]:0]));
    return {start,end,demo:demo===true,daily,week,five,top,previous,recent,
      recent7:stats(jobs.filter(r=>r.time>=end-7*DAY)),work:totals,all:stats(rows),roles:roles(rows),
      gaps:stats(gaps),bursts:stats(bursts),threads:new Set(jobs.filter(x=>x.session!=='未知').map(x=>x.session)).size,
      roots:units.length,mapped:sum(units.map(x=>x.work),'n'),heavy:heavy.length,heavyCalls:sum(heavy.map(x=>x.work),'n'),
      efforts:group(jobs,effort).map(([key,a])=>({key,...stats(a)})).sort((a,b)=>b.n-a.n),
      io:fields(io,['files','compressed','bytes','expanded','biggest','archived','oversizedIgnored','maxLineBytes']),
      parser:fields(s,['lines','invalid','oversized','inheritedHeaders','inheritedRows','duplicates','shadowed','resets'])};
  }
  globalThis.TDInsights={report,windows};
})();
