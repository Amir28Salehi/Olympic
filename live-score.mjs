// Calculate from per-player FPL points and deadline picks, not league standings.
const mins=[0,1,3,2,1], maxs=[0,1,5,5,3];
const roleCounts=rows=>rows.reduce((a,x)=>(a[x.role]++,a),[0,0,0,0,0]);
const shapeOK=rows=>roleCounts(rows).slice(1).every((n,i)=>n>=mins[i+1]&&n<=maxs[i+1]);
export const fplChips=Object.freeze({'3xc':'تریپل کاپیتان',freehit:'فری هیت',bboost:'بنچ بوست',wildcard:'وایلدکارت'});
export const fplChipName=chip=>Object.hasOwn(fplChips,chip)?fplChips[chip]:null;
export function scoreLiveTeam(mode,raw,players,live,fixtures,g){
 const classic=mode==='classic', stats=live?.elements;
 const byId=Array.isArray(stats)?Object.fromEntries(stats.map(x=>[x.id,x.stats])):stats;
 if(!byId||!Array.isArray(fixtures)||!fixtures.length||!Array.isArray(raw?.picks)||raw.picks.length!==15)return null;
 const hit=classic?raw.entry_history?.event_transfers_cost:0;
 if(!Number.isSafeInteger(hit)||hit<0||(classic&&(raw.entry_history?.event!==g||!Object.hasOwn(raw,'active_chip')||raw.active_chip!=null&&!fplChipName(raw.active_chip))))return null;
 const rows=[];
 for(const p of raw.picks){
  const info=players[p.element], st=classic?byId[p.element]:byId[p.element]?.stats;
  if(!info||!Number.isInteger(info.role)||info.role<1||info.role>4||!Number.isSafeInteger(st?.total_points)||!Number.isSafeInteger(st?.minutes)||!Number.isInteger(p.position)||p.position<1||p.position>15)return null;
  const matches=fixtures.filter(f=>f.team_h===info.clubId||f.team_a===info.clubId);
  const open=matches.filter(f=>!f.finished&&!f.finished_provisional);
  const remaining=open.reduce((n,f)=>n+(f.started ? .4 : 1),0);
  const active=open.length===1&&open[0].started===true?open[0]:null;
  const substituted=active&&Array.isArray(active.substitutions)&&active.substitutions.some(s=>s?.element_out===p.element);
  const matchExit=active?(substituted?'substituted':(st.red_cards>0&&matches.filter(f=>f.started).length===1)?'sent_off':null):null;
  const appeared=st.minutes>0||st.yellow_cards>0||st.red_cards>0;
  rows.push({id:p.element,pos:p.position,role:info.role,name:info.name,club:info.club,photo:info.photo??null,points:st.total_points,minutes:st.minutes,remaining,matchExit,appeared,absent:!appeared&&!open.length,c:classic&&p.is_captain===true,v:classic&&p.is_vice_captain===true});
 }
 if(new Set(rows.map(r=>r.id)).size!==15||new Set(rows.map(r=>r.pos)).size!==15)return null;
 const official=classic?raw.automatic_subs:raw.subs;
 const confirmed=new Map();
 for(const a of official??[]){
  if(a.event!==g)continue;
  const incoming=rows.find(r=>r.id===a.element_in),outgoing=rows.find(r=>r.id===a.element_out);
  if(incoming?.pos>11&&outgoing?.pos<=11&&(incoming.role===1)===(outgoing.role===1)){
   [incoming.pos,outgoing.pos]=[outgoing.pos,incoming.pos];
   confirmed.set(incoming.id,outgoing.id);
  }
 }
 rows.sort((a,b)=>a.pos-b.pos);
 const xi=rows.slice(0,11), bench=rows.slice(11);
 if(!shapeOK(xi))return null;
 const boost=classic&&raw.active_chip==='bboost';
 const canIn=r=>classic?!r.absent:r.appeared;
 // A pending starter keeps their spot. In Draft only bench players who have
 // appeared count now; a higher-priority player may still change the preview.
 function subs(i,current){
  if(i===bench.length)return {lineup:current,priority:0};
  const r=bench[i];let best=subs(i+1,current);
  if(canIn(r))for(let j=0;j<current.length;j++){
   const out=current[j];
   if(!out.absent||(out.role===1)!==(r.role===1))continue;
   const changed=current.slice();changed[j]=r;
   if(!shapeOK(changed))continue;
   const next=subs(i+1,changed), priority=next.priority+(1<<(bench.length-i-1));
   if(priority>best.priority)best={lineup:next.lineup,priority};
  }
  return best;
 }
 const selected=boost?rows:subs(0,xi).lineup, cap=rows.find(x=>x.c), vice=rows.find(x=>x.v);
 const captain=cap?.absent?(selected.includes(vice)?vice:null):cap;
 const draftSwaps=new Map(), subFor=new Map(confirmed);
 if(!classic)xi.forEach((out,i)=>{
  const incoming=selected[i];
  if(out===incoming)return;
  draftSwaps.set(out.id,incoming.pos);draftSwaps.set(incoming.id,out.pos);
  subFor.set(incoming.id,out.id);
 });
 const lineup=rows.map(r=>({id:r.id,pos:r.pos,role:r.role,name:r.name,club:r.club,photo:r.photo,points:r.points,minutes:r.minutes,remaining:r.remaining,matchExit:r.matchExit,c:r.c,v:r.v,multiplier:selected.includes(r)?(r===captain?(raw.active_chip==='3xc'?3:2):1):0,...(!classic?{effectivePos:draftSwaps.get(r.id)??r.pos,subFor:subFor.get(r.id)??null}:{})}));
 return {score:lineup.reduce((sum,r)=>sum+r.points*r.multiplier,0)-hit,hit,lineup,...(classic&&fplChipName(raw.active_chip)?{chip:raw.active_chip}:{})};
}
