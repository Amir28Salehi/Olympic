import {config,leagues,roster} from '../engine.mjs';
import {picksPath} from '../source.mjs';
import {scoreLiveTeam} from './live-score.mjs';
const hosts={classic:'fantasy.premierleague.com',draft:'draft.premierleague.com'};
const path='/live';
export async function getLive(req,{cache=globalThis.caches?.default,fetcher=fetch,now=()=>Date.now()}={}){
 const origin=new URL(req.url).origin;
 const key=(part)=>new Request(`${origin}${path}/_cache/v1/${part}`);
 const cacheGet=async k=>{try{return await (await cache?.match(key(k)))?.json();}catch{return undefined;}};
 const cachePut=async(k,data,ttl)=>{try{await cache?.put(key(k),Response.json(data,{headers:{'Cache-Control':`public, max-age=${ttl}`}}));}catch{/* Do not fail live scoring for a cache error. */}};
 const api=async(l,p)=>{
  const res=await fetcher(`https://${hosts[l]}/api/${p}`,{redirect:'error',signal:AbortSignal.timeout(4800),headers:{Accept:'application/json'}});
  if(!res.ok)throw Error(`FPL ${l} ${res.status}`);
  return await res.json();
 };
 const memo=async(k,ttl,load)=>{
  const saved=await cacheGet(k);
  if(saved&&saved.until>now())return saved.value;
  const value=await load();if(value!=null)await cachePut(k,{value,until:now()+ttl*1000},ttl);return value;
 };
 const boot=l=>memo(`season/${l}`,125,async()=>{
  const classic=l==='classic', b=await api(l,classic?'bootstrap-static/':'bootstrap-static');
  const events=classic?b.events:b.events?.data;
  const g=classic?events?.find(e=>e.is_current)?.id:b.events?.current;
  if(Date.parse(events?.[0]?.deadline_time)!==Date.parse(config.season)||!Number.isInteger(g)||g<1||g>38||!(Date.parse(events.find(e=>e.id===g)?.deadline_time)<=now())||!Array.isArray(b.elements)||!Array.isArray(b.teams))return null;
  const names=Object.fromEntries(b.teams.map(t=>[t.id,t.name]));
  return {g,players:Object.fromEntries(b.elements.map(p=>[p.id,{name:p.web_name,role:p.element_type,clubId:p.team,club:names[p.team]}]))};
 });
 const capture=async(l)=>{
  try{
   const b=await boot(l);if(!b)return {state:'waiting'};
   const {g,players}=b, classic=l==='classic';
   const live=await api(l,`event/${g}/live${classic?'/':''}`);
   const fixtures=classic?await memo(`fixtures/${g}`,44,()=>api(l,`fixtures/?event=${g}`)):live.fixtures;
   if(!Array.isArray(fixtures)||!fixtures.length||fixtures.some(f=>f.event!==g))return {state:'unavailable'};
   if(!fixtures.some(f=>f.started===true)&&!Object.values(live.elements??{}).some(x=>x?.stats?.minutes>0))return {state:'waiting'};
   const teams={};
   for(let i=0;i<roster.length;i+=2)await Promise.all(roster.slice(i,i+2).map(async p=>{
    try{
     const raw=await memo(`picks/${l}/${g}/${p[l]}`,150,async()=>{
      const r=await api(l,picksPath(l,p[l],g));return r?.picks?.length===15&&(!classic||r.entry_history?.event===g)?r:null;
     });
     const value=scoreLiveTeam(l,raw,players,live,fixtures,g);if(value)teams[p.id]=value;
    }catch{/* Missing entries are not scored as zero. */}
   }));
   return Object.keys(teams).length?{state:'live',week:g,at:new Date(now()).toISOString(),teams}:{state:'unavailable'};
  }catch{return {state:'unavailable'};}
 };
 return await memo('response',50,async()=>{
  const results=await Promise.all(leagues.map(capture));
  return {season:config.season,leagues:Object.fromEntries(leagues.map((l,i)=>[l,results[i]]))};
 });
}
