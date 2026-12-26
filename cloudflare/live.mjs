import {config,leagues,roster} from '../engine.mjs';
import {picksPath,playerPhotoCode} from '../source.mjs';
import {scoreLiveTeam} from './live-score.mjs';
const hosts={classic:'fantasy.premierleague.com',draft:'draft.premierleague.com'};
const path='/live';
const snapshotURL='https://amir28salehi.github.io/Olympic/data/results.json';
const diagnostic=(stage,code)=>({stage,code});
function fixtureSummary(f,clubNames,players,points,league){
 const stats=Object.fromEntries((Array.isArray(f.stats)?f.stats:[]).map(s=>[s.identifier,s]));
 const events=Object.fromEntries([['goals','goals_scored'],['assists','assists'],['ownGoals','own_goals']].flatMap(([key,id])=>{
  const stat=stats[id];
  if(!Array.isArray(stat?.h)||!Array.isArray(stat?.a))return [];
  const sides={home:[],away:[]};
  for(const [side,rows] of [['home',stat.h],['away',stat.a]])for(const e of rows){
   if(!Number.isSafeInteger(e?.element)||e.element<=0||!Number.isSafeInteger(e.value)||e.value<=0)continue;
   const p=players[e.element], live=points[e.element];
   // FPL groups own goals by the player's club, not the club awarded the goal.
   const ownSide=p?.clubId===f.team_h?'home':p?.clubId===f.team_a?'away':side;
   const credited=key==='ownGoals'?(ownSide==='home'?'away':'home'):side;
   sides[credited].push({id:e.element,name:p?.name||`#${e.element}`,count:e.value,...(p?{club:p.club,role:p.role,photo:p.photo}:{}),
    ...(Number.isFinite(live?.total_points)?{points:live.total_points}:{}),...(Number.isFinite(live?.minutes)?{minutes:live.minutes}:{})});
  }
  return [[key,sides]];
 }));
 const nonnegative=n=>Number.isSafeInteger(n)&&n>=0;
 return {id:f.id,league,at:f.kickoff_time,home:clubNames[f.team_h],away:clubNames[f.team_a],started:f.started===true,finished:f.finished===true||f.finished_provisional===true,
  ...(nonnegative(f.team_h_score)&&nonnegative(f.team_a_score)?{score:[f.team_h_score,f.team_a_score]}:{}),
  ...(f.minutes>0&&nonnegative(f.minutes)?{minutes:f.minutes}:{}),...events};
}
const fail=(stage,code)=>({state:'unavailable',diagnostic:diagnostic(stage,code)});
const reason=e=>e?.liveCode??'unexpected';
const fault=liveCode=>Object.assign(new Error(liveCode),{liveCode});
const redirects=new Set([301,302,303,307,308]);
const failureCode=e=>{
 if(['AbortError','TimeoutError'].includes(e?.name))return 'timeout';
 const m=String(e?.message??'');
 if(/illegal invocation|incompatible receiver/i.test(m))return 'runtime_invocation';
 if(/dns|resolve host|getaddrinfo/i.test(m))return 'dns_error';
 if(/certificate|\btls\b|\bssl\b/i.test(m))return 'tls_error';
 if(/network connection lost|connection reset|connection refused/i.test(m))return 'connection_error';
 return 'fetch_failed';
};
export async function getLive(req,{cache=globalThis.caches?.default,fetcher=(...args)=>globalThis.fetch(...args),now=()=>Date.now()}={}){
 const origin=new URL(req.url).origin;
 const key=(part)=>new Request(`${origin}${path}/_cache/v1/${part}`);
 const cacheGet=async k=>{try{return await (await cache?.match(key(k)))?.json();}catch{return undefined;}};
 const cachePut=async(k,data,ttl)=>{try{await cache?.put(key(k),Response.json(data,{headers:{'Cache-Control':`public, max-age=${ttl}`}}));}catch{/* Do not fail live scoring for a cache error. */}};
 const api=async(l,p,timeout=4800)=>{
  const base=`https://${hosts[l]}`, signal=AbortSignal.timeout(timeout);
  let url=new URL(`/api/${p}`,base);
  for(let hop=0;;hop++){
   let res;
   try{res=await fetcher(url.href,{redirect:'manual',signal,headers:{Accept:'application/json'}});}
   catch(e){throw fault(failureCode(e));}
   if(redirects.has(res.status)){
    if(hop>=2)throw fault('redirect_limit');
    const location=res.headers.get('Location');
    if(!location)throw fault('redirect_missing_location');
    let target;
    try{target=new URL(location,url);}catch{throw fault('redirect_invalid_location');}
    if(target.origin!==base||target.username||target.password||!target.pathname.startsWith('/api/'))throw fault('redirect_outside_fpl_api');
    try{await res.body?.cancel();}catch{/* No redirect body is needed. */}
    url=target;continue;
   }
   if(!res.ok)throw fault(`http_${res.status}`);
   try{return await res.json();}catch(e){if(signal.aborted)throw fault('timeout');throw fault('invalid_json');}
  }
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
  return {g,clubNames:names,players:Object.fromEntries(b.elements.map(p=>[p.id,{name:p.web_name,photo:playerPhotoCode(p),role:p.element_type,clubId:p.team,club:names[p.team]}]))};
 });
 let snapshot;
 const savedPicks=async(l,g,id)=>{
  const ds=await (snapshot??=memo('picks-snapshot-v2',90,async()=>{
   try{
    const res=await fetcher(snapshotURL,{redirect:'error',signal:AbortSignal.timeout(3500),headers:{Accept:'application/json'}});
    if(!res.ok)return null;
    const data=await res.json();
    return Object.fromEntries(leagues.flatMap(k=>{
     const d=data[k],week=d?.current;
     if(d?.season!==config.season||!Number.isInteger(week)||d?.teams?.week!==week)return [];
     return [[k,{week,squads:Object.fromEntries(roster.flatMap(p=>{
      const s=d.teams.squads?.[p.id], picks=s?.picks;
      if(!Array.isArray(picks)||picks.length!==15||picks.some(x=>!Number.isSafeInteger(x?.id)||!Number.isSafeInteger(x?.pos)))return [];
      const m=s.liveClassic,extra=k==='classic'?{
       entry_history:{event:week,event_transfers_cost:m?.hit},active_chip:m?.chip,automatic_subs:m?.subs
      }:{};
      if(k==='classic'&&(!Number.isSafeInteger(m?.hit)||m.hit<0||![null,'wildcard','freehit','bboost','3xc'].includes(m.chip)||!Array.isArray(m.subs)))return [];
      return [[p.id,{...extra,picks:picks.map(x=>({element:x.id,position:x.pos,is_captain:x.c===true,is_vice_captain:x.v===true}))}]];
     }))}]];
    }));
   }catch{return null;}
  }));
  return ds?.[l]?.week===g?ds[l].squads[id]:null;
 };
 const capture=async(l)=>{
  const stop=Date.now()+10_500;
  const retryable=e=>/^(timeout|fetch_failed|dns_error|connection_error|http_429|http_5\d\d)$/.test(reason(e));
  const getPicks=async(p,g)=>{
   const url=picksPath(l,p[l],g);
   const timeout=l==='draft'?2400:4800;
   const load=async()=>{
    const r=await api(l,url,timeout);
    if(r?.picks?.length!==15||(l==='classic'&&r.entry_history?.event!==g))throw fault('picks_not_ready');
    return r;
   };
   try{return {raw:await load()};}catch(e){
    const saved=await savedPicks(l,g,p.id);
    if(saved)return {raw:saved,snapshot:true};
    if(!retryable(e)||Date.now()+timeout+175>stop)throw e;
    await new Promise(resolve=>setTimeout(resolve,175));
    return {raw:await load()};
   }
  };
  let stage='week';
  try{
   const b=await boot(l);if(!b)return {state:'waiting',diagnostic:diagnostic(stage,'no_active_week')};
   const {g,players,clubNames}=b, classic=l==='classic';
   stage='player_points';
   const live=await api(l,`event/${g}/live${classic?'/':''}`);
   if(classic?!Array.isArray(live?.elements):!live?.elements||typeof live.elements!=='object'||Array.isArray(live.elements))return fail(stage,'invalid_shape');
   stage='fixtures';
   const fixtures=classic?await memo(`fixtures/${g}`,44,()=>api(l,`fixtures/?event=${g}`)):live.fixtures;
   if(!Array.isArray(fixtures)||!fixtures.length||fixtures.some(f=>f.event!==g))return fail(stage,'invalid_shape');
   const points=Object.fromEntries(Object.entries(live.elements).map(([id,x])=>[classic?x?.id:id,x?.stats]));
   const matchday=fixtures.map(f=>fixtureSummary(f,clubNames,players,points,l)).filter(f=>f.home&&f.away&&Number.isFinite(Date.parse(f.at)));
   const matchInfo={week:g,at:new Date(now()).toISOString(),matchday};
   if(!fixtures.some(f=>f.started===true)&&!Object.values(live.elements).some(x=>x?.stats?.minutes>0))return {state:'waiting',...matchInfo,diagnostic:diagnostic(stage,'not_started')};
   stage='team_picks';
   const teams={},issues={};let snapshotTeams=0;
   for(let i=0;i<roster.length;i+=2)await Promise.all(roster.slice(i,i+2).map(async p=>{
    try{
     const {raw,snapshot}=await memo(`team-picks/${l}/${g}/${p[l]}`,150,()=>getPicks(p,g));
     const liveValue=scoreLiveTeam(l,raw,players,live,fixtures,g);
     const fromSnapshot=snapshot||!liveValue;
     const backup=!liveValue&&!snapshot?await savedPicks(l,g,p.id):null;
     const value=liveValue??(backup&&scoreLiveTeam(l,backup,players,live,fixtures,g));
     if(!value)throw fault('score_input_invalid');
     if(fromSnapshot)snapshotTeams++;
     teams[p.id]=value;
    }catch(e){const code=reason(e);issues[code]=(issues[code]??0)+1;}
   }));
   return Object.keys(teams).length?{state:'live',...matchInfo,at:new Date(now()).toISOString(),teams,...(snapshotTeams?{snapshotTeams}:{}),...(Object.keys(issues).length?{diagnostic:{stage,issues}}:{})}:{state:'unavailable',...matchInfo,diagnostic:{stage,issues}};
  }catch(e){return fail(stage,reason(e));}
 };
 return await memo('weekly-live-v8',50,async()=>{
  const results=await Promise.all(leagues.map(capture));
  return {season:config.season,leagues:Object.fromEntries(leagues.map((l,i)=>[l,results[i]]))};
 });
}
