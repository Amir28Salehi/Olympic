import {roster, weekly, score, medalTables} from '../engine.mjs';

export const types=['A','M','D','X','S','G1','G2','G3'];
export const participants=roster.map(p=>p.id);
export const games=['classic','draft'];
const player=id=>roster.find(p=>p.id===id);
export function standings(data,ledger,gw){
 const all=medalTables(data,{...ledger,entries:ledger.entries.map(x=>x.gw===null?{...x,gw:0}:x)},gw-1).combined.map(r=>r.p.id);
 return {top:all.slice(0,3),bottom:all.slice(-3)};
}
export function eligible(type,stat,rank,id){
 if(!types.includes(type))return false;
 if(type[0]!=='G')return !stat.used.includes(type)&&(type!=='S'||!!rank?.bottom.includes(id));
 const i=+type[1]-1;
 return stat.gambits[i]==='unused'&&stat.gambits.slice(0,i).every(s=>s==='success');
}
const vec=(i,n)=>[0,1,2].map(k=>i===k?n:0);
const plus=(a,b)=>a.map((n,i)=>n+b[i]);
export function evaluate(r,data){
 const {gw,player:id,type,selection,opponent,top}=r,w=weekly(data,gw);
 const base=is=>games.map(l=>w.effective[l].get(is)??null);
 const scores=is=>games.map(l=>score(data,l,player(is),gw));
 const position=is=>games.map(l=>{
   const rows=w.table[l], row=rows.find(r=>r.p.id===is);
   return {rank:row?1+rows.filter(r=>r.score>row.score).length:null, medal:w.complete[l]?row?.medal??null:null, complete:w.complete[l]};
 });
 const own=scores(id), [c,d]=base(id);
 const medals=[...base(id)], entries=[],mirrors=[];
 const le=(who,league,delta)=>entries.push({player:who,league,delta,gw,chip:type,note:`درخواست چیپ · ${type}`});
 const complete=games.every(l=>w.complete[l]);
 const result={ready:complete&&w.finished, own, position:position(id), medals:null, verdict:'waiting', entries,mirrors, carry:false};
 if(type==='M')result.target={scores:scores(selection),position:position(selection)};
 if(type==='D'||type==='X'){
   result.opp=scores(opponent);
   if([...own,...result.opp].every(Number.isFinite)){
     const [left,right]=own.map((n,i)=>Math.sign(n-result.opp[i]));
     const sum=own[0]+own[1]-result.opp[0]-result.opp[1];
     const sign=Math.sign(left+right)||Math.sign(sum);
     result.verdict=sign>0?'won':sign<0?'lost':'draw';
     if(sign){const i=type==='D'?0:1;le(id,'shared',vec(i,sign));le(opponent,'shared',vec(i,-sign));}
   }
 } else if(type==='S'){
   result.targets=top.map(p=>({player:p,scores:scores(p),position:position(p)}));
   result.beaten=result.targets.filter(({scores:s})=>s.some((n,i)=>Number.isFinite(n)&&Number.isFinite(own[i])&&own[i]>n)).map(x=>x.player);
   if(result.beaten.length){result.verdict='won';le(id,'shared',[1,0,0]);}else if(complete)result.verdict='lost';
 } else if((type==='A'&&w.complete[selection])||(type.startsWith('G')&&w.complete.draft)||(type==='M'&&games.some(l=>w.complete[l]))){
   if(type==='M'){
     result.medals=games.map((l,i)=>w.complete[l]?base(selection)[i]:null); result.verdict='mirrored'; mirrors.push({player:id,target:selection,gw});
   } else if(type==='A'){
     const i=games.indexOf(selection),m=medals[i];
     if(m===0){result.carry=true;result.verdict='saved';result.medals=medals;}
     else if(m==null)result.verdict='lost';
     else {result.verdict='won'; medShift(m); result.medals=medals;}
     function medShift(m){medals[i]=m-1;le(id,selection,plus(vec(m,-1),vec(m-1,1)));}
   } else if(type.startsWith('G')){
     const stage=+type[1]-1;
     result.verdict=d===0?'won':'lost';
     if(d===0){le(id,'draft',[[1,0,0],[1,2,0],[3,0,0]][stage]);result.medals=[[2,0,0],[2,2,0],[4,0,0]][stage];}
     else le(id,'shared',[[-1,0,0],[-2,-2,0],[-4,0,0]][stage]);
   }
 }
 return result;
}
