import {config,leagues,roster} from '../engine.mjs';
import {picksPath} from '../source.mjs';
import {scoreLiveTeam} from './live-score.mjs';
const hosts={classic:'fantasy.premierleague.com',draft:'draft.premierleague.com'};
const path='/live';
const diagnostic=(stage,code)=>({stage,code});
const fail=(stage,code)=>({state:'unavailable',diagnostic:diagnostic(stage,code)});
const reason=e=>e?.liveCode??'unexpected';
const fault=liveCode=>Object.assign(new Error(liveCode),{liveCode});
export async function getLive(req,{cache=globalThis.caches?.default,fetcher=fetch,now=()=>Date.now()}={}){
 const origin=new URL(req.url).origin;
 const key=(part)=>new Request(`${origin}${path}/_cache/v1/${part}`);
 const cacheGet=async k=>{try{return await (await cache?.match(key(k)))?.json();}catch{return undefined;}};
 const cachePut=async(k,data,ttl)=>{try{await cache?.put(key(k),Response.json(data,{headers:{'Cache-Control':`public, max-age=${ttl}`}}));}catch{/* Do not fail live scoring for a cache error. */}};
 const api=async(l,p)=>{
  let res;
  try{res=await fetcher(`https://${hosts[l]}/api/${p}`,{redirect:'error',signal:AbortSignal.timeout(4800),headers:{Accept:'application/json'}});}
  catch(e){throw fault(['AbortError','TimeoutError'].includes(e?.name)?'timeout':'fetch_failed');}
  if(!res.ok)throw fault(`http_${res.status}`);
  try{return await res.json();}catch{throw fault('invalid_json');}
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
  if(!Array.isArray(events)||!Array.isArray(b.elements)||!Array.isArray(b.teams))throw fault('invalid_shape');
  if(Date.parse(events[0]?.deadline_time)!==Date.parse(config.season))throw fault('season_mismatch');
  if(!Number.isInteger(g)||g<1||g>38||!(Date.parse(events.find(e=>e.id===g)?.deadline_time)<=now()))return null;
  const names=Object.fromEntries(b.teams.map(t=>[t.id,t.name]));
  return {g,players:Object.fromEntries(b.elements.map(p=>[p.id,{name:p.web_name,role:p.element_type,clubId:p.team,club:names[p.team]}]))};
 });
 const capture=async(l)=>{
  let stage='week';
  try{
   const b=await boot(l);if(!b)return {state:'waiting',diagnostic:diagnostic(stage,'no_active_week')};
   const {g,players}=b, classic=l==='classic';
   stage='player_points';
   const live=await api(l,`event/${g}/live${classic?'/':''}`);
   if(classic?!Array.isArray(live?.elements):!live?.elements||typeof live.elements!=='object'||Array.isArray(live.elements))return fail(stage,'invalid_shape');
   stage='fixtures';
   const fixtures=classic?await memo(`fixtures/${g}`,44,()=>api(l,`fixtures/?event=${g}`)):live.fixtures;
   if(!Array.isArray(fixtures)||!fixtures.length||fixtures.some(f=>f.event!==g))return fail(stage,'invalid_shape');
   if(!fixtures.some(f=>f.started===true)&&!Object.values(live.elements).some(x=>x?.stats?.minutes>0))return {state:'waiting',week:g,diagnostic:diagnostic(stage,'not_started')};
   stage='team_picks';
   const teams={},issues={};
   for(let i=0;i<roster.length;i+=2)await Promise.all(roster.slice(i,i+2).map(async p=>{
    try{
     const raw=await memo(`picks/${l}/${g}/${p[l]}`,150,async()=>{
      const r=await api(l,picksPath(l,p[l],g));return r?.picks?.length===15&&(!classic||r.entry_history?.event===g)?r:null;
     });
     if(!raw)throw fault('picks_not_ready');
     const value=scoreLiveTeam(l,raw,players,live,fixtures,g);
     if(!value)throw fault('score_input_invalid');
     teams[p.id]=value;
    }catch(e){const code=reason(e);issues[code]=(issues[code]??0)+1;}
   }));
   return Object.keys(teams).length?{state:'live',week:g,at:new Date(now()).toISOString(),teams,...(Object.keys(issues).length?{diagnostic:{stage,issues}}:{})}:{state:'unavailable',week:g,diagnostic:{stage,issues}};
  }catch(e){return fail(stage,reason(e));}
 };
 return await memo('diagnostic-response',50,async()=>{
  const results=await Promise.all(leagues.map(capture));
  return {season:config.season,leagues:Object.fromEntries(leagues.map((l,i)=>[l,results[i]]))};
 });
}
