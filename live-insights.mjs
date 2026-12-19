import {leagues,podium,roster} from './engine.mjs';

// Only scores from the same live week. Never fill gaps with old official scores.
export function liveSnapshot(active,week){
 return Object.fromEntries(leagues.filter(l=>active[l]?.week===week).map(l=>[l,{
  events:[{id:week,finished:false}],current:week,
  scores:Object.fromEntries(roster.filter(p=>Number.isFinite(active[l].teams[p.id]?.score)).map(p=>[p[l],{[week]:active[l].teams[p.id].score}]))
 }]));
}
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
export function medalOutlook(live,official,runs=1800){
 const squads=roster.map(p=>live?.teams[p.id]);
 if(!live||squads.some(t=>!t||t.lineup.some(x=>!Number.isFinite(x.remaining)||x.remaining<0)))return null;
 const players=new Map();
 for(const t of squads)for(const x of t.lineup){
  if(players.has(x.id)||!x.remaining)continue;
  const h=official?.teams?.players?.[x.id];
  const hasHistory=h?.name===x.name;
  const avg=hasHistory?(.55*(h.form??h.ppg??2.7)+.45*(h.ppg??h.form??2.7)):2.7;
  players.set(x.id,{mean:clamp(avg,.5,10)*x.remaining,sd:(1.9+.45*Math.sqrt(clamp(avg,.5,10)))*Math.sqrt(x.remaining)});
 }
 const teams=squads.map((t,i)=>({p:roster[i],score:t.score, xi:t.lineup.filter(x=>x.multiplier>0&&players.has(x.id)),counts:[0,0,0]}));
 let seed=live.week*7919+17;
 const rng=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return (seed+.5)/4294967296;};
 const n=players.size?runs:1;
 for(let i=0;i<n;i++){
  const draw=new Map();
  for(const [id,m] of players){const z=Math.sqrt(-2*Math.log(rng()))*Math.cos(2*Math.PI*rng());draw.set(id,Math.round(clamp(m.mean+z*m.sd,-4,32)));}
  for(const row of podium(teams.map(t=>({t,score:t.score+t.xi.reduce((s,x)=>s+draw.get(x.id)*x.multiplier,0)}))))if(row.medal!=null)row.t.counts[row.medal]++;
 }
 return teams.map(t=>({p:t.p,score:t.score,pct:t.counts.map(x=>100*x/n),any:100*t.counts.reduce((a,b)=>a+b,0)/n})).sort((a,b)=>b.any-a.any||b.score-a.score);
}
