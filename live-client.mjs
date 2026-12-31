import {config,leagues,roster} from './engine.mjs';
export function liveLeague(feed,official,league,now=Date.now(),{pending=false}={}){
 if(feed?.season!==config.season||!leagues.includes(league))return null;
 const data=feed.leagues?.[league], age=now-Date.parse(data?.at);
 if(data?.state!=='live'||!Number.isFinite(age)||age< -60_000||age>155_000)return null;
 if(!Number.isInteger(data.week)||data.week<1||data.week>38||data.week<(official?.current??0)||!pending&&official?.events?.some(e=>e.id===data.week&&e.finished))return null;
 const teams=Object.fromEntries(roster.filter(p=>{
  const x=data.teams?.[p.id];
  return Number.isSafeInteger(x?.score)&&Number.isSafeInteger(x.hit)&&Array.isArray(x.lineup)&&x.lineup.length===15;
 }).map(p=>[p.id,data.teams[p.id]]));
 return Object.keys(teams).length?{...data,teams}:null;
}
export function liveMatchday(feed,week,now=Date.now()){
 if(feed?.season!==config.season)return null;
 return leagues.map(l=>feed.leagues?.[l]).filter(d=>{
  const age=now-Date.parse(d?.at);
  return d?.week===week&&d.matchday?.length&&age>=-60_000&&age<=155_000;
 }).sort((a,b)=>Number(b.matchday.some(f=>f.goals||f.assists||f.score))-Number(a.matchday.some(f=>f.goals||f.assists||f.score)))[0]??null;
}
export const liveBadge=()=>'<span class="badge provisional"><span class="live-dot" aria-hidden="true"></span>زنده · موقت</span>';
// Don't replace a fresh, complete view with an incomplete response for the same week.
export function retainCompleteLive(previous,incoming,official,now=Date.now()){
 const selected=Object.fromEntries(leagues.map(l=>{
  const old=liveLeague(previous,official[l],l,now),next=liveLeague(incoming,official[l],l,now);
  const newer=incoming?.leagues?.[l]?.week>old?.week;
  return [l,old&&Object.keys(old.teams).length===roster.length&&!newer&&(!next||(next.week===old.week&&Object.keys(next.teams).length<roster.length))?old:incoming?.leagues?.[l]];
 }));
 return leagues.some(l=>selected[l])?{season:config.season,leagues:selected}:null;
}
export async function readLive(base,fetcher=fetch){
 try{
  const r=await fetcher(`${base}/live`,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(17_000)});
  if(!r.ok)return null;
  const data=await r.json();return data?.season===config.season&&data.leagues?data:null;
 }catch{return null;}
}
