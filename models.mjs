import {roster,podium,rounds,form} from './engine.mjs';
export function formHistory(src,p){return rounds(src).map(g=>{const slice=Object.fromEntries(Object.entries(src).map(([l,d])=>[l,{...d,current:Math.min(g,d.current)}]));const r=form(slice).find(r=>r.p===p);return {g,index:r?.weeks.at(-1)?.g===g?r.index:null};});}
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
function random(seed){return ()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return (seed+.5)/4294967296;};}
function base(x,l,g){
 const count=x.fixtures.length, recent=(x.form??x.ppg??2), ppg=x.ppg??recent;
 const chance=clamp(x.chance!=null?x.chance/100:({i:0,s:0,u:0,n:0,d:.5}[x.status]??.93),0,1);
 const minutes=x.minutes==null?1:clamp(x.minutes/(Math.max(1,g-1)*65),.10,1);
 const play=clamp(chance*minutes,0,.98);
 const estimate=x.fixtures.reduce((a,f)=>a+clamp((recent*.58+ppg*.42)*(1.1-(f.difficulty??3)*.04+(f.home?.09:0)),.55,11),0);
 const conditional=l==='classic'&&x.ep!=null?(x.ep>0?clamp(x.ep/Math.max(play,.32),.7,14):0):estimate;
 return {prob:count?1-(1-play)**count:0,mean:conditional,sd:1.7+.65*Math.sqrt(conditional)};
}
const mins=[0,1,3,2,1], maxs=[0,1,5,5,3];
function totals(s,draw,l){
 const start=s.filter(x=>x.pos<=11&&draw[x.id]!=null), out=s.filter(x=>x.pos>11&&draw[x.id]!=null);
 const keeper=out.find(x=>x.role===1);if(keeper&&!start.some(x=>x.role===1))start.push(keeper);
 const options=out.filter(x=>x.role!==1);let best=[],bestKey=-1;
 for(let mask=0;mask<(1<<options.length);mask++){
  const found=options.filter((_,i)=>mask&(1<<i));const n=start.length+found.length;if(n>11)continue;
  const count=[0,0,0,0,0];for(const x of [...start,...found])count[x.role]++;
  if(count.some((x,i)=>x>maxs[i])||count.slice(2).reduce((a,x,i)=>a+Math.max(0,mins[i+2]-x),0)>10-count.slice(2).reduce((a,x)=>a+x,0))continue;
  const key=8*found.length+found.reduce((a,x)=>a+2**(15-x.pos),0);if(key>bestKey){bestKey=key;best=found;}
 }
 const team=[...start,...best],captain=l==='classic'?(start.find(x=>x.c)??start.find(x=>x.v)):null;
 return team.reduce((a,x)=>a+draw[x.id],0)+(captain?draw[captain.id]:0);
}
function prepare(data,l){
 const t=data?.teams;if(!t?.fixtureData||t.week!==data.current||t.next!==data.current+1||!Number.isFinite(Date.parse(t.deadline)))return null;
 const squads=roster.map(p=>{const s=t.squads[p.id]?.picks;return s?.length===15?s.map(x=>({...x,role:t.players[x.id]?.role})):null;});
 if(squads.some(s=>!s||s.some(x=>![1,2,3,4].includes(x.role)||!Array.isArray(t.players[x.id].fixtures))))return null;
 const selected=new Set(squads.flatMap(s=>s.map(x=>String(x.id))));
 const models=Object.entries(t.players).filter(([id])=>selected.has(id)).map(([id,x])=>[id,`${id}:${x.name}`,base(x,l,t.next)]);
 return {gw:t.next,squads,models};
}
const rows=()=>roster.map(p=>({p,count:[0,0,0],total:0}));
const add=(group,scores)=>{for(const r of podium(group.map((r,i)=>({r,score:scores[i]})))){r.r.total+=r.score;if(r.medal!=null)r.r.count[r.medal]++;}};
const result=(group,runs)=>group.map(r=>({p:r.p,score:r.total/runs,pct:r.count.map(x=>100*x/runs),any:100*r.count.reduce((a,x)=>a+x,0)/runs})).sort((a,b)=>b.any-a.any||b.score-a.score);
function sample(m,rng,shared){
 const draw={};for(const [id,key,x] of m.models){
   let pair=shared.get(key);
   if(!pair){pair=[rng(),Math.sqrt(-2*Math.log(rng()))*Math.cos(2*Math.PI*rng())];shared.set(key,pair);}
   if(pair[0]<x.prob)draw[id]=Math.round(clamp(x.mean+x.sd*pair[1],-3,32));
 }
 return m.squads.map(s=>totals(s,draw,m.league));
}
export function predictAll(src,runs=5000){
 const models=['classic','draft'].flatMap(league=>{const m=prepare(src[league],league);return m?[{...m,league}]:[];});
 if(!models.length)return {};
 const combined=models.length===2&&models[0].gw===models[1].gw;
 const groups=Object.fromEntries([...models.map(m=>m.league),...(combined?['combined']:[])].map(l=>[l,rows()]));
 const rng=random(models[0].gw*313+87);
 for(let n=0;n<runs;n++){
   const shared=new Map(), draws=models.map(m=>sample(m,rng,shared));
   models.forEach((m,i)=>add(groups[m.league],draws[i]));
   if(combined)add(groups.combined,draws[0].map((x,i)=>x+draws[1][i]));
 }
 return Object.fromEntries(Object.entries(groups).map(([l,r])=>[l,result(r,runs)]));
}
export function predict(data,l,runs=5000){return predictAll({[l]:data},runs)[l]??null;}
