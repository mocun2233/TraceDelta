// Browser fallback for RFC 8878 Zstandard frames. No native code or dependencies.
// Input and output chunks are bounded by the caller and the 128 KiB block limit.
// Each independent frame resets the entropy tables, offsets, history and checksum.
(() => {
  'use strict';
  const MAX_BLOCK = 131072;
  const MAX_WINDOW = 128 * 1024 * 1024;
  const fail = message => {throw Error('Zstd 解压失败，' + message)};
  function check(ok, msg = '压缩数据损坏或格式错误。'){if(!ok)fail(msg)}
  function u(a, i, n){
    check(i >= 0 && i+n <= a.length);
    let v=0;
    while(n) v = v*256 + a[i + --n];
    return v;
  }
  const log = x => 31 - Math.clz32(x);
  function getBits(a,p,n){
    if(!n)return 0;
    const i=p>>>3, j=p&7;
    let v = ((a[i] | a[i+1]<<8 | a[i+2]<<16 | a[i+3]<<24)>>>j);
    if(n+j>32) v += (a[i+4] || 0)*2**(32-j);
    return v < 2**n ? v : v%2**n;
  }
  // Entropy streams end with a single 1 followed by alignment 0s.
  class Back {
    constructor(a){
      check(a.length && a[a.length-1]);
      this.data=a;
      this.pos=(a.length-1)*8 + log(a[a.length-1]);
    }
    read(n){
      this.pos-=n;
      check(this.pos>=0,'压缩块位流不完整。');
      return getBits(this.data,this.pos,n);
    }
    peek(n){
      return this.pos >= n ? getBits(this.data,this.pos-n,n) :
        getBits(this.data,0,this.pos) << (n-this.pos);
    }
  }

  // Finite State Entropy table. A normalized count of -1 reserves one high slot.
  function fse(count,bits){
    const n=1<<bits, symbols=new Uint8Array(n);
    const step=(n>>1)+(n>>3)+3;
    let hi=n-1,pos=0;
    for(let s=0;s<count.length;s++)if(count[s]<0)symbols[hi--]=s;
    for(let s=0;s<count.length;s++)for(let i=0;i<count[s];i++){
      symbols[pos]=s;
      do{pos=(pos+step)&(n-1)}while(pos>hi);
    }
    check(pos===0);
    const next=Array.from(count,Math.abs), table=[];
    for(const s of symbols){
      const curr=next[s]++, k=bits-log(curr);
      table.push({s,k,base:(curr<<k)-n});
    }
    return {bits,table};
  }
  function readFSE(data,maxBits,maxSymbol){
    let p=0;
    function take(k){
      const v=getBits(data,p,k);
      p+=k;check(p<=data.length*8);
      return v;
    }
    const bits=5+take(4),counts=[];
    check(bits<=maxBits);
    let left=(1<<bits)+1;
    while(left>1){
      check(counts.length<=maxSymbol);
      const k=log(left), edge=1<<k, cutoff=2*edge-1-left;
      let v=take(k);
      if(v>=cutoff && take(1))v+=edge-cutoff;
      const count=v-1;
      counts.push(count);
      left-=Math.abs(count);
      if(!count){
        let run;
        do {
          run=take(2);
          for(let j=0;j<run;j++)counts.push(0);
          check(counts.length<=maxSymbol);
        }while(run===3);
      }
    }
    check(left===1);
    return [fse(counts,bits),(p+7)>>>3];
  }
  function weights(a){
    const [ft,n]=readFSE(a,6,11);
    const b=new Back(a.subarray(n)), state=[b.read(ft.bits),b.read(ft.bits)],out=[];
    let i=0;
    for(;;){
      const e=ft.table[state[i]];
      out.push(e.s);
      check(out.length<=255);
      if(b.pos<e.k){
        out.push(ft.table[state[1-i]].s);
        break;
      }
      state[i]=e.base+b.read(e.k);
      i=1-i;
    }
    return out;
  }
  function readHuff(a){
    check(a.length>0);
    const n=a[0], w=[];
    let skip=1;
    if(n>=128){
      const count=n-127;
      skip+=Math.ceil(count/2);
      check(a.length>=skip);
      for(let i=0;i<count;i++)w.push((a[1+(i>>1)]>>(i%2?0:4))&15);
    }else{
      skip+=n;check(a.length>=skip);
      w.push(...weights(a.subarray(1,skip)));
    }
    let used=0;
    for(const q of w){check(q<=11);if(q)used+=1<<(q-1)}
    const bits=log(used)+1, final=(1<<bits)-used;
    check(bits>0&&bits<=11&&w.length<=255&&!(final&(final-1)));
    w.push(log(final)+1);
    const sym=new Uint8Array(1<<bits),length=new Uint8Array(1<<bits);
    let p=0;
    for(let q=1;q<=bits;q++)for(let i=0;i<w.length;i++)if(w[i]===q){
      const end=p+(1<<(q-1));
      sym.fill(i,p,end);length.fill(bits+1-q,p,end);p=end;
    }
    check(p===sym.length);
    return [{sym,length,bits},skip];
  }
  function unpackLiterals(a,dest,start,end,h){
    const b=new Back(a);
    for(let i=start;i<end;i++){
      const p=b.peek(h.bits);
      dest[i]=h.sym[p];
      b.pos-=h.length[p];
      check(b.pos>=0);
    }
    check(b.pos===0);
  }
  function decodeLiterals(data,state){
    const mode=data[0]&3, size=(data[0]>>2)&3;
    if(mode<2){
      const header=size===1?2:size===3?3:1;
      const count=u(data,0,header)>>(header===1?3:4);
      const next=header+(mode?1:count);
      check(next<=data.length&&count<=state.limit);
      return [mode?new Uint8Array(count).fill(data[header]):data.subarray(header,next),next];
    }
    const header=Math.max(3,size+2),bits=(8*header-4)/2;
    const both=Math.floor(u(data,0,header)/16);
    const count=both%(1<<bits),stored=Math.floor(both/(1<<bits));
    const next=header+stored;
    check(count<=state.limit&&next<=data.length);
    let src=data.subarray(header,next);
    if(mode===2){
      const [h,skip]=readHuff(src);
      state.h=h;src=src.subarray(skip);
    }
    check(state.h);
    const out=new Uint8Array(count);
    if(!size)unpackLiterals(src,out,0,count,state.h);
    else {
      const step=Math.ceil(count/4);
      check(step*3<=count&&src.length>=10);
      let from=6;
      for(let i=0;i<4;i++){
        const until=i===3?src.length:from+u(src,2*i,2);
        check(until<=src.length);
        unpackLiterals(src.subarray(from,until),out,i*step,Math.min(count,(i+1)*step),state.h);
        from=until;
      }
    }
    return [out,next];
  }

  // Default normalized distributions and additional length bits from RFC 8878.
  const defaults=[
    fse([4,3,2,2,2,2,2,2, 2,2,2,2,2,1,1,1, 2,2,2,2,2,2,2,2, 2,3,2,1,1,1,1,1, -1,-1,-1,-1],6),
    fse([1,1,1,1,1,1,2,2, 2,1,1,1,1,1,1,1, 1,1,1,1,1,1,1,1, -1,-1,-1,-1,-1],5),
    fse([1,4,3,2,2,2,2,2, 2,1,1,1,1,1,1,1, 1,1,1,1,1,1,1,1, 1,1,1,1,1,1,1,1,
      1,1,1,1,1,1,1,1, 1,1,1,1,1,1,-1,-1, -1,-1,-1,-1,-1],6)
  ];
  function lengths(start,zeros,extra){
    const bits=[...Array(zeros).fill(0),...extra];
    const base=bits.map(k=>{const x=start;start+=1<<k;return x});
    return {bits,base};
  }
  const ll=lengths(0,16,[1,1,1,1,2,2,3,3,4,6,7,8,9,10,11,12,13,14,15,16]);
  const ml=lengths(3,32,[1,1,1,1,2,2,3,3,4,4,5,7,8,9,10,11,12,13,14,15,16]);
  function compressed(data,state){
    const [lit,p]=decodeLiterals(data,state);
    check(p<data.length);
    let at=p, count=data[at++];
    if(!count){check(at===data.length);return lit}
    if(count===255){count=0x7f00+u(data,at,2);at+=2}
    else if(count>=128)count=((count-128)<<8)+data[at++];
    const flags=data[at++];
    check(at<data.length && !(flags&3) && count*3+lit.length<=state.limit);
    for(let i=0;i<3;i++){
      const mode=(flags>>(6-2*i))&3,max=[35,31,52][i];
      if(!mode)state.tt[i]=defaults[i];
      if(mode===1){
        const s=data[at++];check(s<=max);state.tt[i]={bits:0,table:[{base:0,k:0,s}]};
      }
      if(mode===2){
        const [table,len]=readFSE(data.subarray(at),i===1?8:9,max);
        state.tt[i]=table;at+=len;
      }
      check(state.tt[i]);
    }
    const b=new Back(data.subarray(at));
    const [literals,offsets,matches]=state.tt;
    let ls=b.read(literals.bits),os=b.read(offsets.bits),ms=b.read(matches.bits);
    const rep=state.rep,h=state.history;
    const out=new Uint8Array(state.limit);
    let q=0,x=0;
    for(let i=0;i<count;i++){
      const L=literals.table[ls],O=offsets.table[os],M=matches.table[ms];
      const oc=2**O.s+b.read(O.s);
      const match=ml.base[M.s]+b.read(ml.bits[M.s]);
      const run=ll.base[L.s]+b.read(ll.bits[L.s]);
      if(i+1<count){
        ls=L.base+b.read(L.k);ms=M.base+b.read(M.k);os=O.base+b.read(O.k);
      }
      let off;
      if(oc>3)off=oc-3;
      else {
        const idx=oc-(run?1:0);
        off=idx===3?rep[0]-1:rep[idx];
      }
      if(oc>3||oc+(run?0:1)>1){
        if(oc>3||oc+(run?0:1)>2)rep[2]=rep[1];
        rep[1]=rep[0];rep[0]=off;
      }
      check(off>0 && off<=h.length && q+run<=lit.length && x+run+match<=out.length);
      out.set(lit.subarray(q,q+run),x);q+=run;x+=run;
      check(off<=state.total+x);
      const end=x+match;
      while(x<end&&x<off){out[x]=h[(state.total+x-off)%h.length];x++}
      while(x<end){out[x]=out[x-off];x++}
    }
    check(b.pos===0 && x+lit.length-q<=out.length);
    out.set(lit.subarray(q),x);
    return out.subarray(0,x+lit.length-q);
  }

  // Optional frame checksum is the low 32 bits of XXH64 over decompressed bytes.
  const P1=11400714785074694791n,P2=14029467366897019727n,P3=1609587929392839161n;
  const P4=9650029242287828579n,P5=2870177450012600261n,MASK=(1n<<64n)-1n;
  const rot=(x,n)=>((x<<n)|(x>>(64n-n)))&MASK;
  const mix=(a,v)=>rot((a+v*P2)&MASK,31n)*P1&MASK;
  const view=a=>new DataView(a.buffer,a.byteOffset,a.byteLength);
  class Checksum {
    constructor(){
      this.v=[(P1+P2)&MASK,P2,0n,(-P1)&MASK];
      this.tail=new Uint8Array(32);
      this.n=0;
    }
    stripe(v,i){
      for(let k=0;k<4;k++)this.v[k]=mix(this.v[k],v.getBigUint64(i+k*8,true));
    }
    add(data){
      let i=0;
      if(this.n){
        i=Math.min(data.length,32-this.n);
        this.tail.set(data.subarray(0,i),this.n);this.n+=i;
        if(this.n<32)return;
        this.stripe(view(this.tail),0);this.n=0;
      }
      const dv=view(data);
      for(;i+32<=data.length;i+=32)this.stripe(dv,i);
      this.n=data.length-i;this.tail.set(data.subarray(i));
    }
    value(total){
      let h=P5;
      if(total>=32){
        const [a,b,c,d]=this.v;
        h=(rot(a,1n)+rot(b,7n)+rot(c,12n)+rot(d,18n))&MASK;
        for(const x of this.v)h=((h^mix(0n,x))*P1+P4)&MASK;
      }
      h=(h+BigInt(total))&MASK;
      const v=view(this.tail);
      let i=0;
      for(;i+8<=this.n;i+=8){
        h=(rot(h^mix(0n,v.getBigUint64(i,true)),27n)*P1+P4)&MASK;
      }
      if(i+4<=this.n){
        h=(rot(h^(BigInt(v.getUint32(i,true))*P1&MASK),23n)*P2+P3)&MASK;
        i+=4;
      }
      for(;i<this.n;i++)h=rot(h^(BigInt(this.tail[i])*P5&MASK),11n)*P1&MASK;
      h=(h^(h>>33n))*P2&MASK;
      h=(h^(h>>29n))*P3&MASK;
      return Number((h^(h>>32n))&0xffffffffn);
    }
  }

  async function* decode(source){
    const it=source[Symbol.asyncIterator]?.()||source[Symbol.iterator]();
    let buf=new Uint8Array(0),idx=0;
    async function take(n,eof=false){
      if(idx+n<=buf.length){
        idx+=n;return buf.subarray(idx-n,idx);
      }
      const out=new Uint8Array(n);
      let k=0;
      while(k<n){
        while(idx===buf.length){
          const r=await it.next();
          if(r.done){
            if(eof&&!k)return null;
            fail('文件已截断。');
          }
          check(r.value instanceof Uint8Array,'应传入字节块。');
          buf=r.value;idx=0;
        }
        const m=Math.min(n-k,buf.length-idx);
        out.set(buf.subarray(idx,idx+m),k);idx+=m;k+=m;
      }
      return out;
    }
    const number=async n=>u(await take(n),0,n);
    let frames=0;
    try{
      for(;;){
        const head=await take(4,true);
        if(!head){check(frames>0,'没有找到数据帧。');return}
        const magic=u(head,0,4);
        if(magic>=0x184d2a50&&magic<=0x184d2a5f){
          let n=await number(4);
          while(n){const k=Math.min(MAX_BLOCK,n);await take(k);n-=k}
          continue;
        }
        check(magic===0xfd2fb528,'文件标识错误。');
        const desc=await number(1),single=desc&32;
        check(!(desc&8),'不支持此格式版本。');
        let window;
        if(!single){
          const wd=await number(1);
          window=2**(10+(wd>>>3))*(1+(wd&7)/8);
        }
        const dict=await number([0,1,2,4][desc&3]);
        check(!dict,'请先用原字典在本地解压。');
        const len=desc>=64?1<<(desc>>>6):single?1:0;
        const size=len?(await number(len))+(len===2?256:0):null;
        if(single)window=size;
        check(window<=MAX_WINDOW,'该帧窗口超过 128 MiB，请使用本地命令行。');
        const history=new Uint8Array(Math.min(window,size??window));
        const state={total:0,history,rep:[1,4,8],tt:[],limit:Math.min(window,MAX_BLOCK)};
        const checksum=desc&4?new Checksum():null;
        let last;
        do{
          const bh=await number(3),type=(bh>>1)&3,n=bh>>>3;
          last=bh&1;
          check(type!==3&&n<=state.limit);
          const data=await take(type===1?1:n);
          const out=type===0?data:type===1?new Uint8Array(n).fill(data[0]):compressed(data,state);
          check(out.length<=history.length&& (size===null||state.total+out.length<=size));
          if(out.length){
            const pos=state.total%history.length,first=Math.min(out.length,history.length-pos);
            history.set(out.subarray(0,first),pos);
            if(first<out.length)history.set(out.subarray(first));
            state.total+=out.length;
            if(checksum)checksum.add(out);
            yield out;
          }
        }while(!last);
        check(size===null||size===state.total,'解压长度有误。');
        if(checksum)check(await number(4)===checksum.value(state.total),'内容校验失败。');
        frames++;
      }
    }finally{await it.return?.()}
  }
  globalThis.TDZstd={decode};
})();
