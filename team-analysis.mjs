import {roster} from './engine.mjs';

const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const weights=[1,.82,.68,.56];
const unavailable=new Set(['i','s','u','n']);
const valid=x=>x&&[1,2,3,4].includes(x.role)&&[x.ep,x.form,x.ppg].some(Number.isFinite);
function projection(x,next,weeks,current,classic){
 const availability=unavailable.has(x.status)?0:clamp((x.chance??(x.status==='d'?50:100))/100,0,1);
 const mins=Number.isFinite(x.minutes)?clamp(x.minutes/(Math.max(1,current)*72),0,1):null;
 const continuity=mins??(x.role===1?.6:.65);
 const avg=(x.form??x.ppg??0)*.57+(x.ppg??x.form??0)*.43;
 const points=weeks.map(g=>{
  const games=x.schedule?.[g]??(g===next?x.fixtures??[]:[]);
  const chance=g===next?availability:unavailable.has(x.status)?(x.status==='s'?.55:.18):Math.min(1,availability+.12*(g-next));
  const estimate=games.reduce((s,f)=>s+avg*clamp(1+.115*(3-(f.difficulty??3))+(f.home?.05:-.05),.65,1.35),0)*chance*(.42+.58*continuity);
  if(g===next&&classic&&games.length&&Number.isFinite(x.ep)&&availability>0)return .55*clamp(x.ep,0,22)+.45*estimate;
  return estimate;
 });
 return {points,now:points[0],avg:points.reduce((s,v,i)=>s+v*weights[weeks[i]-next],0)/weeks.reduce((s,g)=>s+weights[g-next],0),availability,mins};
}
function lineup(group,key){
 const by=[1,2,3,4].map(r=>group.filter(x=>x.player.role===r).sort((a,b)=>b[key]-a[key]||a.id-b.id));
 let best=null;
 for(let d=3;d<=5;d++)for(let m=2;m<=5;m++){
  const f=10-d-m;if(f<1||f>3)continue;
  const sizes=[1,d,m,f];if(sizes.some((n,i)=>by[i].length<n))continue;
  const xi=sizes.flatMap((n,i)=>by[i].slice(0,n)),score=xi.reduce((s,x)=>s+x[key],0);
  if(!best||score>best.score)best={xi,score,shape:sizes.slice(1)};
 }
 return best;
}
export function analyzeTeam(data,league,id,now=Date.now()){
 const t=data?.teams,s=t?.squads?.[id],classic=league==='classic';
 if(!t?.fixtureData||t.week!==data.current||!s||s.picks?.length!==15||Date.parse(t.deadline)<=now||!Number.isFinite(Date.parse(t.deadline))||!s.picks.every(p=>valid(t.players[p.id])))return null;
 const weeks=(t.availableWeeks??[t.next]).filter(g=>g>=t.next&&g<t.next+4).sort((a,b)=>a-b);if(weeks[0]!==t.next)return null;
 const build=(id,pick)=>{const player=t.players[id];return {id,player,pick,...projection(player,t.next,weeks,t.week,classic)};};
 const owned=s.picks.map(p=>build(p.id,p)),xi=lineup(owned,'now'),base=lineup(owned,'avg');if(!xi||!base)return null;
 const ownIds=new Set(owned.map(x=>x.id)), starters=new Set(xi.xi.map(x=>x.id));
 const byNext=(a,b)=>b.now-a.now||b.availability-a.availability||b.avg-a.avg||a.id-b.id;
 const bench=owned.filter(x=>!starters.has(x.id)).sort((a,b)=>Number(a.player.role===1)-Number(b.player.role===1)||byNext(a,b));
 const captains=classic?xi.xi.filter(x=>x.availability>0&&x.now>0).sort(byNext).slice(0,2):[];
 const fullDraft=!classic&&t.pool&&roster.every(p=>t.squads[p.id]?.picks?.length===15);
 const held=fullDraft?new Set(Object.values(t.squads).flatMap(s=>s.picks.map(p=>p.id))):null;
 const candidateIds=classic?Object.keys(t.players).map(Number):held?Object.keys(t.players).map(Number).filter(x=>!held.has(x)):[];
 const candidates=candidateIds.filter(x=>!ownIds.has(x)&&valid(t.players[x])).map(x=>build(x)).filter(x=>x.availability>=.5&&x.now>0&&x.avg>0);
 const transfers=[];
 for(const out of owned)for(const incoming of candidates){
  if(incoming.player.role!==out.player.role||incoming.avg<out.avg+.25)continue;
  const group=owned.filter(x=>x!==out);
  if(classic&&incoming.player.club&&group.filter(x=>x.player.club===incoming.player.club).length>=3)continue;
  const cost=Number.isFinite(incoming.player.price)&&Number.isFinite(out.player.price)?incoming.player.price-out.player.price:null;
  if(classic&&Number.isFinite(cost)&&Number.isFinite(s.bank)&&cost>s.bank)continue;
  const revised=lineup([...group,incoming],'avg'),gain=revised.score-base.score;
  if(gain<.15)continue;
  transfers.push({out,incoming,cost,gain});
 }
 transfers.sort((a,b)=>b.gain-a.gain||b.incoming.now-a.incoming.now||a.incoming.id-b.incoming.id);
 const short=[];
 for(const move of transfers){if(short.some(x=>x.out.id===move.out.id||x.incoming.id===move.incoming.id))continue;short.push(move);if(short.length===3)break;}
 return {week:t.week,next:t.next,weeks,owned,xi,bench,captains,transfers:short,bank:s.bank??null,fullDraft,pool:t.pool===true};
}
