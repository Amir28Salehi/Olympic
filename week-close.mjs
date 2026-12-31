import {leagues,roster} from './engine.mjs';

export const WEEK_CLOSE_DELAY=24*60*60*1000;
const date=x=>typeof x==='string'?Date.parse(x):NaN;

// FPL usually has no final-whistle timestamp. Use the first verified observation,
// not a kickoff-plus-duration guess. A failed fetch cannot advance the clock.
export function observeWeekEnds(events,previous,fixtures,now=Date.now()){
 const prior=new Map(previous.map(e=>[e.id,e]));
 return events.map(event=>{
  const saved=prior.get(event.id);
  if(saved?.closedByClock)return {...event,finished:true,closedByClock:true,endedAt:saved.endedAt};
  const week=Array.isArray(fixtures)?fixtures.filter(f=>f.event===event.id):null;
  let endedAt=saved?.endedAt;
  if(week?.length){
   const valid=week.every(f=>Number.isInteger(f.id)&&f.started===true&&(f.finished===true||f.finished_provisional===true)&&date(f.kickoff_time)<=now)&&new Set(week.map(f=>f.id)).size===week.length;
   if(valid){
    const signature=week.map(f=>f.id).sort((a,b)=>a-b).join(',');
    const end=week.map(f=>date(f.finished_at));
    const actual=end.every((t,i)=>t>=date(week[i].kickoff_time)&&t<=now)?Math.max(...end):null;
    endedAt=new Date(actual??(saved?.fixtureSignature===signature&&date(endedAt)<=now?date(endedAt):now)).toISOString();
    return {...event,endedAt,fixtureSignature:signature};
   }
   endedAt=undefined;
  }
  return endedAt?{...event,endedAt,fixtureSignature:saved?.fixtureSignature}:event;
 });
}

// A complete recalculation comes from fresh per-player points and picks, not
// event_total or a browser snapshot. Publish both leagues atomically.
export function closeExpiredWeeks(src,fresh,now=Date.now(),previous={}){
 const classic=src.classic?.events??[];
 const latest=Math.max(...leagues.map(l=>src[l]?.current??0));
 for(const e of classic){
  const g=e.id, end=date(e.endedAt), draft=src.draft?.events?.find(x=>x.id===g);
  const was=l=>previous[l]?.events?.find(x=>x.id===g);
  const pending=e.awaitingComputed||draft?.awaitingComputed||was('classic')?.awaitingComputed||was('draft')?.awaitingComputed;
  if(!draft||e.closedByClock&&draft.closedByClock||!pending&&(g!==latest||leagues.every(l=>was(l)?.finished)))continue;
  const samples=leagues.map(l=>fresh[l]?.[g]);
  const ready=Number.isFinite(end)&&now-end>=WEEK_CLOSE_DELAY&&samples[0]?.signature===e.fixtureSignature&&samples[0]?.pairs&&samples[0].pairs===samples[1]?.pairs&&samples.every(s=>s?.week===g&&s.ended&&date(s.at)>=end+WEEK_CLOSE_DELAY&&date(s.at)<=now&&roster.every(p=>Number.isSafeInteger(s.teams?.[p.id]?.score)&&s.teams[p.id].lineup?.length===15&&s.teams[p.id].lineup.every(x=>x.remaining===0)));
  if(!ready){
   for(const event of [e,draft])Object.assign(event,{finished:false,awaitingComputed:true});
   continue;
  }
  leagues.forEach((l,i)=>{
   for(const p of roster)src[l].scores[p[l]][g]=samples[i].teams[p.id].score;
  });
  for(const event of [e,draft]){
   delete event.awaitingComputed;
   Object.assign(event,{finished:true,closedByClock:true,endedAt:e.endedAt});
  }
 }
 return src;
}

export function homeTableMode(week,cutoff,resultsFinal){
 if(!week||cutoff>=week)return 'official';
 return resultsFinal?'settling':'live';
}
