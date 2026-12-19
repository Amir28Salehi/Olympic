import {config,roster,weekly} from '../engine.mjs';
import {validLeague} from '../source.mjs';
import {getLive} from './live.mjs';
import {types,participants,games,standings,eligible,evaluate} from '../chip-service/rules.mjs';
import base from '../data/adjustments.json' with {type:'json'};

const ORIGIN='https://amir28salehi.github.io', ADMIN='amirreza';
const RESULTS=`${ORIGIN}/Olympic/data/results.json`, FPL='https://fantasy.premierleague.com/api/bootstrap-static/';
const duels=['D','X'], encoder=new TextEncoder(), empty={rows:[],ranks:{},audit:[]};
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
const week=g=>Number.isInteger(g)&&g>=1&&g<=38;
const read=async(url,ttl)=>{const r=await fetch(url,{signal:AbortSignal.timeout(4500),cf:{cacheTtl:ttl,cacheEverything:true}});if(!r.ok)throw Error('upstream');return r.json();};
function memo(ms,fn){let value,until=0,pending;return async()=>{
 if(Date.now()<until)return value;
 if(!pending)pending=fn().then(x=>{value=x;until=Date.now()+ms;return x;}).finally(()=>pending=null);
 return pending;
};}
const getData=memo(25_000,async()=>{const x=await read(RESULTS,20);if(!games.every(l=>validLeague(x[l],l)))throw Error('snapshot');return x;});
const getEvents=memo(25_000,async()=>{const x=(await read(FPL,20)).events;if(x?.length!==38||x[0]?.deadline_time!==config.season) {
 if(x?.length!==38||Date.parse(x[0]?.deadline_time)!==Date.parse(config.season))throw Error('season');
 }
 const rows=x.map(e=>({gw:e.id,time:Date.parse(e.deadline_time)}));
 if(!rows.every((r,i)=>r.gw===i+1&&Number.isFinite(r.time)))throw Error('events');return rows;
});
const schedule=async()=>{const [data,events]=await Promise.all([getData().catch(()=>null),getEvents().catch(()=>null)]);return {data,events};};
const nextWeek=(events,min=1)=>events?.filter(r=>r.gw>=min&&r.time>Date.now()).sort((a,b)=>a.time-b.time)[0]??null;
const actual=(events,g)=>events?.find(r=>r.gw===g)?.time;
const toHex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const keys=new Map();
const pin=x=>typeof x==='string'&&/^[0-9]{4}$/.test(x);
const codeOK=(x,admin)=>pin(x)||(typeof x==='string'&&(admin?/^[A-Z2-9]{32}$/:/^[A-Z2-9]{24}$/).test(x));
function settings(env){
 const raw=env.CHIP_SECRETS;
 if(!raw)fail(503,'setup');
 if(!keys.has(raw)){
  let s;try{s=JSON.parse(raw);}catch{fail(503,'setup');}
  if(!/^[a-f0-9]{64}$/.test(s?.sign)||!codeOK(s?.admin,true)||!participants.every(p=>codeOK(s.codes?.[p],false))||new Set([...participants.map(p=>s.codes[p]),s.admin]).size!==participants.length+1)fail(503,'setup');
  s.key=crypto.subtle.importKey('raw',encoder.encode(s.sign),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);keys.clear();keys.set(raw,s);
 }
 return keys.get(raw);
}
async function same(a,b){const digest=async x=>new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(x)));const [x,y]=await Promise.all([digest(a),digest(b)]);let diff=0;for(let i=0;i<x.length;i++)diff|=x[i]^y[i];return diff===0;}
async function issue(s,id,admin){const text=`${id}.${admin?1:0}.${Date.now()+4*3600e3}.${toHex(crypto.getRandomValues(new Uint8Array(16)))}`;
 return `${text}.${toHex(new Uint8Array(await crypto.subtle.sign('HMAC',await s.key,encoder.encode(text))))}`;
}
async function who(req,s){
 const m=/^Bearer (([a-z]+)\.([01])\.(\d{13})\.[a-f0-9]{32})\.([a-f0-9]{64})$/.exec(req.headers.get('Authorization')??'');
 if(!m||!participants.includes(m[2])||+m[4]<=Date.now()||(m[3]==='1'&&m[2]!==ADMIN))fail(401,'auth');
 const mac=Uint8Array.from(m[5].match(/../g),v=>parseInt(v,16));
 if(!await crypto.subtle.verify('HMAC',await s.key,mac,encoder.encode(m[1])))fail(401,'auth');
 return {id:m[2],admin:m[3]==='1'};
}
async function body(req){
 const reader=req.body?.getReader();if(!reader)fail(400,'input');const text=new TextDecoder();let size=0,str='';
 while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>2048){await reader.cancel();fail(413,'input');}str+=text.decode(value,{stream:true});}
 try{const b=JSON.parse(str+text.decode());if(!b||Array.isArray(b)||typeof b!=='object')throw Error();return b;}catch{fail(400,'input');}
}
const setup=new WeakMap();
function dbReady(db){
 if(!db)fail(503,'setup');
 if(!setup.has(db)) setup.set(db,db.prepare('CREATE TABLE IF NOT EXISTS chip_state (id INTEGER PRIMARY KEY, version INTEGER NOT NULL, payload TEXT NOT NULL)').run().then(()=>db.batch([
  db.prepare('INSERT OR IGNORE INTO chip_state VALUES(1,0,?)').bind(JSON.stringify(empty)),
  db.prepare('CREATE TABLE IF NOT EXISTS chip_login_limit (k TEXT PRIMARY KEY, attempts INTEGER NOT NULL, until INTEGER NOT NULL)')
 ])).catch(e=>{setup.delete(db);throw e;}));
 return setup.get(db);
}
async function guard(db,req,player,admin){
 const now=Date.now(), ip=req.headers.get('CF-Connecting-IP')??'unknown';
 const id=toHex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(ip))));
 const key=`v2:account:${admin?'admin':player}`;
 const bump=db.prepare('INSERT INTO chip_login_limit VALUES(?,1,?) ON CONFLICT(k) DO UPDATE SET attempts=CASE WHEN chip_login_limit.until<=? THEN 1 ELSE MIN(attempts+1,100) END,until=CASE WHEN chip_login_limit.until<=? THEN excluded.until ELSE chip_login_limit.until END RETURNING attempts');
 const [,perIp]=await db.batch([db.prepare('DELETE FROM chip_login_limit WHERE until<=?').bind(now),bump.bind(`v2:ip:${id}`,now+600e3,now,now)]);
 if(perIp.results[0].attempts>15)fail(429,'rate');
 const [perAccount]=await db.batch([bump.bind(key,now+1800e3,now,now)]);
 if(perAccount.results[0].attempts>5)fail(429,'rate');
}
const get=async db=>{const r=await db.prepare('SELECT version,payload FROM chip_state WHERE id=1').first();return {version:r.version,state:JSON.parse(r.payload)};};
async function mutate(db,fn){
 for(let i=0;i<6;i++){
  const {state,version}=await get(db), x=fn(state);
  if(x.changed===false)return {state,result:x.result};
  const r=await db.prepare("UPDATE chip_state SET version=version+1,payload=? WHERE id=1 AND version=? AND (?=0 OR unixepoch('now')*1000<?)").bind(JSON.stringify(state),version,x.until??0,x.until??0).run();
  if(r.meta.changes===1)return {state,result:x.result};
  if(x.until&&Date.now()>=x.until)fail(409,'closed');
 }
 fail(409,'retry');
}
function ledger(state){
 const status=Object.fromEntries(roster.map(p=>[p.id,{used:base.status[p.id]?.used??p.used,gambits:[...(base.status[p.id]?.gambits??['unused','unused','unused'])]}]));
 const result={status,entries:[...base.entries],mirrors:[...(base.mirrors??[])]};
 for(const r of state.rows.filter(r=>r.status==='settled').sort((a,b)=>a.gw-b.gw)){
  const e=r.outcome,s=status[r.player];result.entries.push(...e.entries);result.mirrors.push(...e.mirrors);
  if(r.type.startsWith('G'))s.gambits[+r.type[1]-1]=e.verdict==='won'?'success':'failed';
  else if(!e.carry&&!s.used.includes(r.type))s.used+=r.type;
 }
 return result;
}
function finalize(state,{data,events}){
 if(!data||!events)return false;let changed=false;
 for(const r of state.rows){if(r.status!=='active'||!(actual(events,r.gw)<=Date.now()))continue;
  const out=evaluate(r,data);if(!out.ready||out.verdict==='waiting')continue;
  r.status='settled';r.outcome=out;changed=true;
 }
 return changed;
}
function rankFor(state,data,g){
 if(!g)return null;
 if(state.ranks[g])return state.ranks[g];
 if(!data)return null;
 const prior=weekly(data,g-1);
 if(g>1&&(!prior.finished||!games.every(l=>prior.complete[l])||state.rows.some(r=>r.gw<g&&r.status==='active')))return null;
 return standings(data,ledger(state),g);
}
function available(state,stat,rank,id,g){
 const active=state.rows.filter(r=>r.status==='active'&&r.player===id&&r.gw!==g);
 return types.filter(t=>eligible(t,stat,rank,id)&&!active.some(r=>r.type===t));
}
const audit=(state,actor,action,r)=>state.audit.push({at:Date.now(),actor:actor.id,action,player:r.player,gw:r.gw,type:r.type});
const byWeek=(a,b)=>b.gw-a.gw||a.player.localeCompare(b.player);
function sanitize(r,ctx){
 const deadline=actual(ctx.events,r.gw);
 const outcome=r.outcome??(ctx.data&&deadline<=Date.now()?evaluate(r,ctx.data):null);
 return {gw:r.gw,player:r.player,type:r.type,status:r.status,selection:r.selection,opponent:r.opponent,top:r.top,outcome};
}
async function run(req,env){
 const {pathname:path,searchParams}=new URL(req.url), method=req.method;
 if(method==='GET'&&path==='/')return {service:'olympic-chips',api:'/public'};
 if(!((method==='GET'&&['/public','/me'].includes(path))||(method==='POST'&&['/login','/logout','/request','/cancel'].includes(path))))fail(404,'route');
 const s=settings(env),db=env.DB,min=Number(env.START_GW||16);await dbReady(db);
 if(method==='POST'&&path==='/login'){
  const b=await body(req),admin=b.admin===true;
  if(!participants.includes(b.player)||!codeOK(b.code,admin)||(admin&&b.player!==ADMIN))fail(401,'auth');
  await guard(db,req,b.player,admin);
  if(!await same(b.code,admin?s.admin:s.codes[b.player]))fail(401,'auth');
  return {token:await issue(s,b.player,admin),player:b.player,admin};
 }
 const actor=path==='/public'?null:await who(req,s);
 if(path==='/logout')return {ok:true};
 const ctx=await schedule(), {data,events}=ctx, next=nextWeek(events,min), deadline=nextWeek(events);
 if(path==='/public'||path==='/me'){
  const {state}=await mutate(db,st=>({changed:finalize(st,ctx)})), book=ledger(state);
  if(path==='/public'){
   const current=data?Math.max(...games.map(l=>data[l].current)):null;
   const rows=state.rows.filter(r=>r.status!=='cancelled');
   return {next,deadline,current,ledger:book,checkedAt:data?Object.fromEntries(games.map(l=>[l,data[l].at])):null,
    cards:rows.sort(byWeek).map(r=>sanitize(r,ctx))};
  }
  const target=actor.admin?(searchParams.get('player')||actor.id):actor.id;
  if(!participants.includes(target))fail(400,'input');
  const stat=book.status[target],rank=rankFor(state,data,next?.gw), mine=state.rows.filter(r=>r.player===target&&r.status==='active').sort(byWeek);
  return {player:target,admin:actor.admin,next,mine,stat,available:next?available(state,stat,rank,target,next.gw):[],
   history:state.rows.filter(r=>r.player===target&&r.status==='settled').sort(byWeek).map(r=>sanitize(r,ctx)),
   managed:actor.admin?state.rows.filter(r=>r.player===target&&r.status!=='cancelled').sort(byWeek).map(r=>sanitize(r,ctx)):[]};
 }
 const b=await body(req),target=actor.admin?(b.player??actor.id):actor.id;
 if(!participants.includes(target)||!week(b.gw))fail(400,'input');
 const override=actor.admin&&b.override===true;
 if(!(path==='/cancel'&&override)&&(!events||(path==='/request'&&!data)))fail(503,'provider');
 if(!(path==='/cancel'&&override)&&(!next||next.gw!==b.gw||Date.now()>=next.time))fail(409,'closed');
 const {result}=await mutate(db,state=>{
  finalize(state,ctx);
  const active=state.rows.find(r=>r.player===target&&r.gw===b.gw&&r.status!=='cancelled');
  if(path==='/cancel'){
   if(!active||(!override&&(active.status!=='active'||duels.includes(active.type))))fail(409,'locked');
   if(override&&active.type.startsWith('G')&&state.rows.some(x=>x.player===target&&x.status!=='cancelled'&&x.type.startsWith('G')&&+x.type[1]>+active.type[1]))fail(409,'dependent');
   active.status='cancelled';audit(state,actor,override?'admin_cancel':'cancel',active);
   return {until:override?0:next.time,result:{ok:true}};
  }
  if(active&&(!actor.admin||b.replace!==true||active.status!=='active'))fail(409,'active');
  const t=b.type,sel=b.selection??null;
  if(!types.includes(t)||(t==='A'&&!games.includes(sel))||(t==='M'&&(!participants.includes(sel)||target===sel))||(!['A','M'].includes(t)&&sel!==null))fail(400,'input');
  const stat=ledger(state).status[target],rank=rankFor(state,data,b.gw);
  if(!available(state,stat,rank,target,b.gw).includes(t))fail(409,t==='S'&&!rank?'rank':'ineligible');
  if(t==='S')state.ranks[b.gw]=rank;
  if(active)active.status='cancelled';
  const old=state.rows.find(r=>r.player===target&&r.gw===b.gw&&r.type===t), pool=participants.filter(p=>p!==target);
  const choose=()=>{let x;do{x=crypto.getRandomValues(new Uint32Array(1))[0];}while(x>=2**32-(2**32%pool.length));return pool[x%pool.length];};
  const row={gw:b.gw,player:target,type:t,selection:sel,opponent:duels.includes(t)?old?.opponent??choose():null,top:t==='S'?rank.top:[],status:'active'};
  if(old)Object.assign(old,row,{outcome:undefined});else state.rows.push(row);
  audit(state,actor,active?'admin_replace':actor.admin?'admin_request':'request',row);
  return {until:next.time,result:row};
 });
 return result;
}
export default {async scheduled(controller,env){
 const ctx=await schedule();if(!ctx.data||!ctx.events)return;
 await dbReady(env.DB);await mutate(env.DB,st=>({changed:finalize(st,ctx)}));
},async fetch(req,env){
 const origin=req.headers.get('Origin'),headers={'Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff'};
 if(origin===ORIGIN)Object.assign(headers,{'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization'});
 const json=(v,status=200)=>Response.json(v,{status,headers});
 if(origin&&origin!==ORIGIN)return json({error:'origin'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(new URL(req.url).pathname==='/live'){
  if(req.method!=='GET')return json({error:'method'},405);
  try{return json(await getLive(req));}catch{return json({error:'live_unavailable'},503);}
 }
 try{return json(await run(req,env));}catch(e){if(!e.status)console.error('Chip API error:',e.message);return json({error:e.code&&e.status?e.code:'server'},e.status??500);}
}};
