import {config,leagues,roster} from './engine.mjs';
export function liveLeague(feed,official,league,now=Date.now()){
 if(feed?.season!==config.season||!leagues.includes(league))return null;
 const data=feed.leagues?.[league], age=now-Date.parse(data?.at);
 if(data?.state!=='live'||!Number.isFinite(age)||age< -60_000||age>155_000)return null;
 if(!Number.isInteger(data.week)||data.week<1||data.week>38||data.week<(official?.current??0)||official?.events?.some(e=>e.id===data.week&&e.finished))return null;
 const teams=Object.fromEntries(roster.filter(p=>{
  const x=data.teams?.[p.id];
  return Number.isSafeInteger(x?.score)&&Number.isSafeInteger(x.hit)&&Array.isArray(x.lineup)&&x.lineup.length===15;
 }).map(p=>[p.id,data.teams[p.id]]));
 return Object.keys(teams).length?{...data,teams}:null;
}
export async function readLive(base,fetcher=fetch){
 try{
  const r=await fetcher(`${base}/live`,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(12_000)});
  if(!r.ok)return null;
  const data=await r.json();return data?.season===config.season&&data.leagues?data:null;
 }catch{return null;}
}
