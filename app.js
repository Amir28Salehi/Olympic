'use strict';

// Deployment settings. A relay is optional; it must return CORS-readable upstream JSON.
const CONFIG = Object.freeze({leagueId:16941, refreshMs:60_000, relayTemplate:''});
const BASE = {d:'https://draft.premierleague.com/api/', f:'https://fantasy.premierleague.com/api/'};
const P = {league:`d:league/${CONFIG.leagueId}/details`, draft:'d:bootstrap-static', classic:'f:bootstrap-static/', fixtures:'f:fixtures/', owners:`d:league/${CONFIG.leagueId}/element-status`, choices:`d:draft/${CONFIG.leagueId}/choices`, transfers:`d:draft/league/${CONFIG.leagueId}/transactions`, live:g=>`d:event/${g}/live`, picks:(id,g)=>`d:entry/${id}/event/${g}`, history:id=>`d:entry/${id}/history`};
const getGW = k => Number(k.match(/(?:^d:event\/|\/event\/)(\d+)/)?.[1]) || 0;
const hasNum = x => typeof x === 'number' && Number.isFinite(x);
const list = x => Array.isArray(x) ? x : [];
const POS = ['','GKP','DEF','MID','FWD'];
const LIVE_FIELDS = ['total_points','minutes','goals_scored','assists','clean_sheets','bonus','starts','goals_conceded','yellow_cards','red_cards','expected_goals','expected_assists'];
const limitStats = (o,keys) => Object.fromEntries(keys.filter(k=>o?.[k] != null).map(k=>[k,o[k]]));
const compact = (key,data) => {
  if(key.startsWith('d:event/')) return {...data,elements:Object.fromEntries(Object.entries(data.elements).map(([id,p])=>[id,{stats:limitStats(p.stats,LIVE_FIELDS),fixtureIds:list(p.explain).map(x=>x[1]).filter(hasNum),appearances:Array.isArray(p.explain)?new Set(p.explain.filter(x=>list(x[0]).some(y=>y.stat==='minutes' && y.value>0)).map(x=>x[1])).size:null}])),fixtures:list(data.fixtures).map(f=>limitStats(f,['id','started','finished','finished_provisional','team_a','team_h','team_a_score','team_h_score','kickoff_time']))};
  if(key===P.classic) return {elements:data.elements.map(p=>limitStats(p,['id','code','now_cost','photo','appearances'])),events:list(data.events)};
  if(key===P.fixtures) return data.map(f=>limitStats(f,['id','event','team_h','team_a','kickoff_time','started','finished','finished_provisional','team_a_score','team_h_score']));
  if(key===P.draft) return {...data,elements:data.elements.map(p=>limitStats(p,['id','code','first_name','second_name','web_name','team','element_type','status','news','chance_of_playing_this_round','chance_of_playing_next_round','total_points','points_per_game','now_cost','photo','appearances',...LIVE_FIELDS]))};
  return data;
};
const valid = (key,x) => {
  if(!x || typeof x !== 'object') return false;
  if(key===P.league)return +x.league?.id===CONFIG.leagueId && Array.isArray(x.league_entries)&&Array.isArray(x.standings);
  if(key===P.draft || key===P.classic)return Array.isArray(x.elements)&&x.elements.length>0&&!!x.events;
  if(key===P.fixtures)return Array.isArray(x);
  if(key===P.owners)return Array.isArray(x.element_status);
  if(key===P.choices)return Array.isArray(x.choices);
  if(key===P.transfers)return Array.isArray(x.transactions);
  if(key.startsWith('d:event/'))return !!x.elements && typeof x.elements==='object';
  if(key.endsWith('/history'))return Array.isArray(x.history);
  return Array.isArray(x.picks);
};

class APIService {
  constructor(){this.active=0;this.queue=[];this.mem=new Map();this.bundles=new Map();this.pending=new Map();this.blocked=new Map();this.prefix=`draftroom:v3:${CONFIG.leagueId}:`;this.season='';this.errors=new Map();}
  async fetch(url,ms){const ac=new AbortController();const timer=setTimeout(()=>ac.abort(),ms);try{const r=await fetch(url,{credentials:'omit',signal:ac.signal,headers:{Accept:'application/json'}});if(!r.ok)throw Object.assign(new Error(`HTTP ${r.status}`),{status:r.status});return await r.json();}finally{clearTimeout(timer);}}
  run(fn){return new Promise((resolve,reject)=>{this.queue.push({fn,resolve,reject});this.drain();});}
  drain(){while(this.active<5&&this.queue.length){const {fn,resolve,reject}=this.queue.shift();this.active++;Promise.resolve().then(fn).then(resolve,reject).finally(()=>{this.active--;this.drain();});}}
  baseKey(key){return this.prefix+key;}
  cached(key){if(this.mem.has(key))return this.mem.get(key);try{const x=JSON.parse(localStorage.getItem(this.baseKey(key)));return x&&valid(key,x.data)?x:null;}catch{return null;}}
  save(key,rec){this.mem.set(key,rec);try{localStorage.setItem(this.baseKey(key),JSON.stringify(rec));}catch{try{const keys=Object.keys(localStorage).filter(k=>k.startsWith(this.prefix)&&getGW(k.slice(this.prefix.length)));const age=k=>JSON.parse(localStorage.getItem(k))?.at||0;keys.sort((a,b)=>age(a)-age(b));keys.slice(0,Math.max(4,Math.ceil(keys.length/4))).forEach(k=>localStorage.removeItem(k));localStorage.setItem(this.baseKey(key),JSON.stringify(rec));}catch{/* Private browsing or quota exceeded. */}}}
  bundle(g){const url=g?`./data/gw-${g}.json`:'./data/core.json';if(!this.bundles.has(g))this.bundles.set(g,this.fetch(url,5000).then(x=>+x.leagueId===CONFIG.leagueId&&x.responses?x:null).catch(()=>null));return this.bundles.get(g);}
  async snapshot(key){let b=await this.bundle(getGW(key));if(!b?.responses[key])return null;return {data:b.responses[key],at:Date.parse(b.capturedAt)||0,source:'snapshot',season:b.season};}
  get(key,{force=false,ttl=60_000}={}){
    if(this.pending.has(key))return this.pending.get(key);
    const req=this.load(key,force,ttl).finally(()=>this.pending.delete(key));this.pending.set(key,req);return req;
  }
  async load(key,force,ttl){
    const host=key[0];const url=BASE[host]+key.slice(2); const compatible=r=>r&&(!this.season || !r.season || this.season===r.season);
    let old=this.cached(key);if(!compatible(old))old=null;
    if(old&&!force&&Date.now()-old.at<ttl)return {...old,source:'cache'};
    const trySource=async (target,source)=>this.run(async()=>{
      if((this.blocked.get(source+host)||0)>Date.now())throw new Error(`${source} temporarily unreachable`);
      try{const data=await this.fetch(target,5500);if(!valid(key,data))throw new Error('Unexpected API response');const season=key===P.draft?data.events?.data?.[0]?.deadline_time:this.season;return {data:compact(key,data),at:Date.now(),source,season};}
      catch(e){if(e instanceof TypeError||e.name==='AbortError'||e.status===429||e.status>=500)this.blocked.set(source+host,Date.now()+55_000);throw e;}
    });
    let directError;
    try{const r=await trySource(url,'official');this.errors.delete(key);this.save(key,r);return r;}catch(e){directError=e;}
    if(CONFIG.relayTemplate){try{const target=CONFIG.relayTemplate.replace('{url}',encodeURIComponent(url));const r=await trySource(target,'relay');this.errors.delete(key);this.save(key,r);return r;}catch{/* Continue to public snapshot/cache. */}}
    this.errors.set(key,directError.message);
    const archived=await this.snapshot(key);
    if(compatible(archived)&&valid(key,archived.data)&&(!old||archived.at>old.at))return archived;
    return old?{...old,source:'stale'}:null;
  }
}
const api=new APIService();
const NAV={overview:['Overview','M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'],standings:['Standings','M4 20h16 M6 16v-5 M12 16V4 M18 16V8'],teams:['Teams','M12 22s8-4 8-11V4l-8-2-8 2v7c0 7 8 11 8 11z M9 12l2 2 4-4'],players:['Players','M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M18 8a3 3 0 0 1 0 6 M22 21v-2a4 4 0 0 0-3-4'],gameweeks:['Gameweeks','M3 5h18v16H3z M16 3v4 M8 3v4 M3 10h18 M8 15h3 M14 15h2'],awards:['Weekly Top 3','M8 3h8v6a4 4 0 0 1-8 0z M8 5H4v2a4 4 0 0 0 4 4 M16 5h4v2a4 4 0 0 1-4 4 M12 13v6 M8 21h8'],h2h:['Head-to-Head','M2 7h15l-4-4 M18 7l-5 5 M22 17H7l4 4 M6 17l5-5'],transfers:['Transfers','M5 4h14v16H5z M8 9h8 M8 13h8 M8 17h4'],statistics:['Statistics','M3 3v18h18 M6 16l5-6 4 3 5-8']};
const $=sel=>document.querySelector(sel);
const esc=x=>String(x??'').replace(/[&<>"']/g,a=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[a]));
const str=x=>x===null||x===undefined||x===''?'—':esc(x);
const fmt=x=>hasNum(x)?x.toLocaleString('en-GB'):'—';
const datetime=x=>x && Number.isFinite(new Date(x).getTime())?new Date(x).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}):'—';
const icon=x=>`<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${NAV[x]?.[1]||NAV.overview[1]}"/></svg>`;
const tag=(s,g=false)=>`<span class="tag${g?' green':''}">${esc(s)}</span>`;
const empty=(title,text)=>`<section class="panel empty"><h2>${esc(title)}</h2><p>${esc(text)}</p></section>`;
const loading=s=>`<div class="inline-loading" role="status"><span class="spinner"></span>${esc(s)}</div>`;
const button=(href,text)=>`<a class="button" href="${href}">${esc(text)} <span aria-hidden="true">→</span></a>`;
const heading=(key,title,desc,actions='')=>`<div class="page-heading"><div><span class="eyebrow">${esc(key)}</span><h1>${esc(title)}</h1><p>${esc(desc)}</p></div>${actions?`<div class="section-actions">${actions}</div>`:''}</div>`;
const panel=(title,desc,body,action='')=>`<section class="panel"><div class="panel-head"><div><h2>${esc(title)}</h2>${desc?`<p>${esc(desc)}</p>`:''}</div>${action}</div>${body}</section>`;
const table=(headers,rows,label='Data table')=>`<div class="table-wrap" role="region" tabindex="0" aria-label="${esc(label)}"><table><thead><tr>${headers.map((h,i)=>`<th scope="col"${i&&h.startsWith('#')?' class="number"':''}>${esc(h.replace(/^#(?=.)/,''))||'#'}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map((x,i)=>`<td${i&&headers[i].startsWith('#')?' class="number"':''}>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
let state={core:{},hist:new Map(),weeks:new Map(),generation:0,path:[],charts:[],teamSelection:null,playerSelection:null,playerSearch:'',h2h:{a:'',b:''},busy:false};
const core=k=>state.core[k]?.data;
const league=()=>core('league')?.league;
const manager=e=>[e?.player_first_name,e?.player_last_name].filter(Boolean).join(' ')||'Unknown manager';
const name=e=>e?.entry_name||'Unknown team';
const stand=e=>state.standings?.get(+e?.id)||{};
const club=p=>state.clubs?.get(+p?.team);
const player=id=>state.players?.get(+id)||{id:+id,web_name:`Player #${id}`};
const full=p=>[p.first_name,p.second_name].filter(Boolean).join(' ')||p.web_name;
const wkLink=(tab,g,id)=>`#${tab}${id?`/${id}`:''}${g?`/${g}`:''}`;
const hist=(id,g)=>state.hist.get(+id)?.data?.history?.find(x=>+x.event===+g);
const ownList=()=>core('owners')?.element_status??core('choices')?.element_status;
const staffLink=(e,g)=>e?`<a class="team-name" href="${wkLink('teams',g,+e.entry_id)}">${esc(name(e))}</a>`:'—';
const positions=p=>POS[p.element_type]||'—';
const availability=p=>({a:'Available',d:'Doubtful',i:'Injured',s:'Suspended',u:'Unavailable',n:'Not in squad'})[p.status]||'Unknown';
const photo=p=>`<span class="photo" aria-hidden="true">${esc((p.web_name||'?').slice(0,2).toUpperCase())}${hasNum(p.code)?`<img width="33" height="38" loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="" src="https://resources.premierleague.com/premierleague/photos/players/110x140/p${p.code}.png">`:''}</span>`;
const pButton=(p,g,label=full(p))=>`<button type="button" class="player-link" data-player="${+p.id}"${g?` data-gw="${+g}"`:''}>${esc(label)}</button>`;
const person=(p,g)=>`<span class="player-name">${photo(p)}${pButton(p,g)}</span>`;
const price=p=>hasNum(p.now_cost)?`£${(p.now_cost/10).toFixed(1)}m`:'—';
const avatar=e=>`<span class="avatar" aria-hidden="true">${esc(e?.short_name||'—')}</span>`;
const rank=e=>hasNum(stand(e).rank)?`#${stand(e).rank}`:'—';
const events=()=>list(core('draft')?.events?.data);
const event=g=>events().find(x=>+x.id===+g);
const current=()=>+core('draft')?.events?.current||null;
const defaultGW=()=>current()||events()[0]?.id||null;
const played=g=>!!event(g)&&(event(g).finished||(current()!=null?g<=current():Date.parse(event(g).deadline_time)<=Date.now()));
const archived=g=>!!event(g)?.finished;
const within=g=>(league()?.start_event??1)<=g&&g<=(league()?.stop_event??Infinity);
const stage=g=>archived(g)?'Complete':played(g)?'In progress':'Upcoming';
const allRounds=()=>events().filter(x=>played(x.id)&&within(x.id)).map(x=>x.id);
function refData(){
  const draft=core('draft');const classic=core('classic');const classicByCode=new Map(list(classic?.elements).filter(x=>hasNum(x.code)).map(x=>[x.code,x]));
  state.players=new Map(list(draft?.elements).map(p=>{const matched=classicByCode.get(p.code);return [p.id,{...p,now_cost:p.now_cost??matched?.now_cost,appearances:p.appearances??matched?.appearances}];}));
  state.clubs=new Map(list(draft?.teams).map(x=>[x.id,x]));
  state.entries=list(core('league')?.league_entries);state.byId=new Map(state.entries.map(e=>[+e.entry_id,e]));state.byLeague=new Map(state.entries.map(e=>[+e.id,e]));
  state.standings=new Map(list(core('league')?.standings).map(x=>[+x.league_entry,x]));
  state.owned=(Array.isArray(ownList())?ownList():[]).filter(x=>x.owner!=null).map(x=>({p:player(x.element),e:state.byId.get(+x.owner),id:+x.owner}));
}
async function getCore(force){
  const oldSeason=api.season;
  state.core.draft=await api.get(P.draft,{force});api.season=core('draft')?.events?.data?.[0]?.deadline_time||oldSeason;
  if(oldSeason&&api.season!==oldSeason){state.hist.clear();state.weeks.clear();}
  for(const [label,r] of await Promise.all(Object.entries(P).filter(([k,v])=>typeof v==='string'&&k!=='draft').map(async ([k,v])=>[k,await api.get(v,{force,ttl:k==='classic'||k==='fixtures'?300_000:60_000})])))state.core[label]=r;
  refData();
}
async function getHistory(force=false){
  const ids=state.entries.map(e=>+e.entry_id).filter(Boolean);
  await Promise.all(ids.map(async id=>{if(!force&&state.hist.has(id))return;state.hist.set(id,await api.get(P.history(id),{force,ttl:60_000}));}));
}
function week(g){return state.weeks.get(+g);}
async function getWeek(g,{force=false,picks=true}={}){
  if(!played(g))return;
  const w=week(g)||{picks:new Map(),loading:null};state.weeks.set(+g,w);
  if(w.loading)await w.loading;
  const ttl=archived(g)?7*86400_000:60_000;
  const jobs=[];
  if(force||!('live' in w))jobs.push(api.get(P.live(g),{force,ttl}).then(r=>{w.live=r;}));
  if(picks&&within(g))for(const e of state.entries){const id=+e.entry_id;if(id&&(force||!w.picks.has(id)))jobs.push(api.get(P.picks(id,g),{force,ttl}).then(r=>{w.picks.set(id,r);}));}
  w.loading=Promise.all(jobs);try{await w.loading;}finally{w.loading=null;}
}
const weekly=(p,g)=>week(g)?.live?.data?.elements?.[p.id]?.stats;
const selection=(e,g)=>week(g)?.picks.get(+e.entry_id)?.data;
const matchList=()=>list(core('league')?.matches);
const side=x=>state.byLeague.get(+x);
const matches=g=>matchList().filter(m=>(g==null||+m.event===+g));
function gwScore(e,g){
  const h=hist(e.entry_id,g);if(hasNum(h?.points))return {points:h.points,source:'Official entry history'};
  for(const m of matches(g).filter(m=>m.finished))for(const i of [1,2])if(+m[`league_entry_${i}`]===+e.id&&hasNum(m[`league_entry_${i}_points`]))return {points:m[`league_entry_${i}_points`],source:'Official matchup'};
  const s=selection(e,g);if(hasNum(s?.entry_history?.points))return {points:s.entry_history.points,source:'Official selection history'};
  if(g===current()&&hasNum(stand(e).event_total)&&archived(g))return {points:stand(e).event_total,source:'Official current standings'};
  // Positive multipliers alone aren't proof of a scoring XI (observed 15 × 1).
  const slots=list(s?.picks);const scoring=slots.filter(x=>hasNum(x.multiplier)&&x.multiplier>0);
  if(played(g)&&slots.length===15&&scoring.length===11&&new Set(slots.map(x=>x.element)).size===15&&slots.every(x=>hasNum(x.multiplier))&&scoring.every(x=>hasNum(weekly(player(x.element),g)?.total_points))){
    return {points:scoring.reduce((n,x)=>n+x.multiplier*weekly(player(x.element),g).total_points,0),source:'API scoring multipliers · provisional'};
  }
  return {points:null,source:'Score unavailable'};
}
function rankings(g){let last,rank=0;return state.entries.map(e=>({e,...gwScore(e,g)})).filter(x=>hasNum(x.points)).sort((a,b)=>b.points-a.points||name(a.e).localeCompare(name(b.e))).map((r,i)=>{if(r.points!==last)rank=i+1;last=r.points;return {...r,rank};});}
function scopeStatus(g){return !played(g)?'No scores before the Gameweek starts.':rankings(g).length<state.entries.length?'Partial coverage: rankings are provisional until all official team scores are available.':'Ties share a rank. Scores follow the selection and autosubs recorded for that Gameweek.';}
const medal=r=>['','🥇','🥈','🥉'][r]||`#${r}`;
const podium=g=>rankings(g).filter(x=>x.rank<=3);
function validPicks(s){const a=list(s?.picks);return a.length===15&&a.every(x=>hasNum(x.element)&&hasNum(x.position))&&new Set(a.map(x=>x.element)).size===15&&new Set(a.map(x=>x.position)).size===15&&a.every(x=>x.position>=1&&x.position<=15);}
// Replay ownership only, never formation or credited score. Fail closed unless
// the full chain reconciles to the official ownership snapshot and all loaded picks.
function buildOwnershipReplay(){
  const entries=state?.entries??[], start=league()?.start_event, gNow=current();
  const choices=core('choices')?.choices, tx=core('transfers')?.transactions, now=ownList();
  if(!entries.length||!hasNum(start)||!gNow||!Array.isArray(choices)||!Array.isArray(tx)||!Array.isArray(now)||list(league()?.drafts).length!==1)return null;
  const roster=new Map(entries.map(e=>[+e.entry_id,new Set()]));
  for(const x of choices){if(!roster.has(x.entry)||!hasNum(x.element))return null;roster.get(x.entry).add(x.element);}
  const healthy=()=>[...roster.values()].every(x=>x.size===15)&&new Set([...roster.values()].flatMap(x=>[...x])).size===15*entries.length;
  if(!healthy())return null;
  const actions=tx.filter(x=>x.result==='a');
  if(actions.some(x=>!['w','f'].includes(x.kind)||!hasNum(x.event)||x.event<start||x.event>gNow+1||!Number.isFinite(Date.parse(x.added))))return null;
  const out=new Map();const same=(a,b)=>a.size===b.size&&[...a].every(id=>b.has(id));
  for(let g=start;g<=gNow+1;g++){
    const moves=actions.filter(x=>x.event===g).sort((a,b)=>Date.parse(a.added)-Date.parse(b.added)||a.id-b.id);
    for(const m of moves){const r=roster.get(m.entry);if(!r?.has(m.element_out)||!hasNum(m.element_in)||[...roster.values()].some(s=>s.has(m.element_in)))return null;r.delete(m.element_out);r.add(m.element_in);}
    if(!healthy())return null;
    const byEntry=new Map();for(const e of entries){const id=+e.entry_id,ids=roster.get(id);const s=selection(e,g);if(validPicks(s)&&!same(ids,new Set(s.picks.map(x=>x.element))))return null;byEntry.set(id,[...ids]);}out.set(g,byEntry);
  }
  if(now.filter(x=>x.owner!=null).length!==15*entries.length)return null;
  for(const [id,r] of roster)if(!same(r,new Set(now.filter(x=>x.owner===id).map(x=>x.element))))return null;
  return out;
}
function historicalSquad(e,g){const s=selection(e,g);if(validPicks(s))return {picks:s.picks,confirmed:true};const ids=state.replay?.get(g)?.get(+e.entry_id);return {picks:ids?.map(element=>({element}))??[],confirmed:false};}
function fixturesFor(p,g){
  const live=week(g)?.live?.data;
  const ids=live?.elements?.[p.id]?.fixtureIds??[];
  const known=new Map([...list(core('fixtures')).filter(f=>ids.includes(f.id)||(+f.event===+g&&(f.team_h===p.team||f.team_a===p.team))),...list(core('draft')?.fixtures?.[g]).filter(f=>f.team_h===p.team||f.team_a===p.team),...list(live?.fixtures).filter(f=>ids.includes(f.id)||((f.team_h===p.team||f.team_a===p.team)&&g===current()))].map(f=>[f.id,f]));
  const a=[...known.values()].filter(f=>f.team_h!=null&&f.team_a!=null);
  if(ids.length)return a.filter(f=>ids.includes(f.id));
  return a;
}
function fixtureText(p,g){return fixturesFor(p,g).map(f=>`${state.clubs.get(f.team_h)?.short_name||'–'} v ${state.clubs.get(f.team_a)?.short_name||'–'}`).join(' · ')||'—';}
function playing(p,g){const s=weekly(p,g);const f=fixturesFor(p,g);if(!s)return f.some(x=>x.started&&!x.finished&&!x.finished_provisional)?'Fixture live':(f.length&&!f.some(x=>x.started)?'Scheduled':'Unconfirmed');if(s.minutes>0)return f.some(x=>x.started&&!x.finished&&!x.finished_provisional)?`${s.minutes} min · fixture live`:`${s.minutes} min`;return archived(g)||f.length&&f.every(x=>x.finished)?'No minutes':f.length&&f.every(x=>!x.started)?'Not started':'No minutes recorded yet';}
function standingsView(compactView=false){
  if(!state.entries.length)return empty('No teams available','The public league response does not list any entries.');
  const rows=[...state.entries].sort((a,b)=>(stand(a).rank??Infinity)-(stand(b).rank??Infinity));
  const h2h=league()?.scoring==='h'||rows.some(e=>hasNum(stand(e).matches_won));
  const heads=['#','Team / Manager',...(h2h?['#W','#D','#L','#Table pts']:[]),'#GW pts','#Total'];
  return table(heads,(compactView?rows.slice(0,8):rows).map(e=>{const s=stand(e);const move=hasNum(s.last_rank)&&hasNum(s.rank)?s.last_rank-s.rank:0;return [`${fmt(s.rank)}${move?`<span class="rank-change ${move>0?'up':'down'}" aria-label="${move>0?'Up':'Down'} ${Math.abs(move)}">${move>0?'▲':'▼'}${Math.abs(move)}</span>`:''}`,`<span class="player-name">${avatar(e)}<span>${staffLink(e)}<br><small class="sub">${esc(manager(e))}</small></span></span>`,...(h2h?[fmt(s.matches_won),fmt(s.matches_drawn),fmt(s.matches_lost),fmt(s.total)]:[]),fmt(s.event_total??s.event_points),`<span class="strong">${fmt(h2h?(s.points_for??s.event_total_all):s.total)}</span>`];}), 'League standings');
}
function seasonTotal(e){const s=stand(e);return league()?.scoring==='h'?(s.points_for??s.event_total_all??list(state.hist.get(+e.entry_id)?.data?.history).at(-1)?.total_points):s.total;}
function metric(label,value,symbol){return `<div class="metric"><span class="tile-icon">${icon(symbol)}</span><div><strong>${fmt(value)}</strong><small>${esc(label)}</small></div></div>`;}
function overview(){
  const g=defaultGW(), top=podium(g);const latest=allRounds().slice().reverse().find(k=>rankings(k).length===state.entries.length&&state.entries.length>0)||g;
  const logo=`<svg class="hero-art" viewBox="0 0 480 460" aria-hidden="true" fill="none" stroke="#fff" stroke-width="2"><rect x="32" y="42" width="415" height="376" rx="4"/><path d="M239 42v376M32 130h100v200H32m415-200H347v200h100M32 185h41v90H32m415-90h-41v90h41"/><circle cx="239" cy="230" r="62"/><circle cx="239" cy="230" r="4"/></svg>`;
  const topRows=top.length?top.map(r=>`<div class="podium-item"><span class="award-medal" aria-label="Rank ${r.rank}">${medal(r.rank)}</span><div>${staffLink(r.e,g)}<p class="sub">${esc(manager(r.e))}</p></div><b>${fmt(r.points)} pts</b></div>`).join(''):`<p class="sub">Official scores for this Gameweek are not yet available.</p>`;
  const recent=rankings(latest);
  return `<section class="hero">${logo}<div><span class="kicker">Fantasy Premier League · Draft</span><h1>${str(league()?.name)}</h1><p>League performance, Gameweek results and historical squads.</p><div class="hero-meta">${tag(`League #${CONFIG.leagueId}`)}${tag(league()?.scoring==='c'?'Classic scoring':league()?.scoring==='h'?'Head-to-head scoring':'Public league')}${g?tag(`GW ${g} · ${stage(g)}`,true):''}</div></div></section><div class="metrics">${metric('Current Gameweek',current(),'gameweeks')}${metric('Draft teams',state.entries.length,'teams')}${metric('Owned players',Array.isArray(ownList())?new Set(state.owned.map(x=>x.p.id)).size:null,'players')}${metric('Draft player pool',core('draft')?state.players.size:null,'statistics')}</div><div class="overview-grid"><div>${panel('League standings','Official overall ranking and points.',standingsView(true),button('#standings','Full table'))}</div><div>${panel('Weekly Top 3',g?`Gameweek ${g} · ${stage(g)}`:'Current Gameweek unavailable',topRows+(top.length?`<p class="sub">${esc(scopeStatus(g))}</p>`:''),button(wkLink('awards',g),'Awards'))}</div></div>${panel('Latest weekly scores',latest?`Gameweek ${latest} · ${stage(latest)}`:'No Gameweek available',recent.length?table(['Rank','Team','Manager','#Points'],recent.map(r=>[fmt(r.rank),staffLink(r.e,latest),esc(manager(r.e)),`<span class="strong">${fmt(r.points)}</span>`]),'Latest weekly scores'):`<p class="sub">${esc(scopeStatus(latest))}</p>`,button(wkLink('gameweeks',latest),'View round'))}`;
}
function teams(){
  return heading('The league','Teams & managers','Open a team profile to see its current ownership and verified Gameweek selections.')+(state.entries.length?`<div class="grid">${[...state.entries].sort((a,b)=>(stand(a).rank??Infinity)-(stand(b).rank??Infinity)).map(e=>`<a class="team-card" href="#teams/${+e.entry_id}"><div class="team-top"><div>${avatar(e)}<div><h2>${esc(name(e))}</h2><p class="sub">${esc(manager(e))}</p></div></div>${tag(rank(e))}</div><div class="team-stats"><div><small class="sub">Season pts</small><strong>${fmt(seasonTotal(e))}</strong></div><div><small class="sub">Roster</small><strong>${Array.isArray(ownList())?state.owned.filter(x=>x.id===+e.entry_id).length:'—'}</strong></div><div><small class="sub">Entry ID</small><strong>${str(e.entry_id)}</strong></div></div></a>`).join('')}</div>`:empty('No teams available','The public league response does not list any entries.'));
}
function playerTile(x,g){const p=player(x.element);const s=weekly(p,g);return `<div class="pitch-player" title="${esc(`${full(p)} · ${fixtureText(p,g)} · ${playing(p,g)}`)}">${photo(p)}<span class="name">${pButton(p,g,p.web_name)}${x.is_captain?' (C)':x.is_vice_captain?' (VC)':''}</span><b>${fmt(s?.total_points)} pts</b></div>`;}
function lineup(s,g){
  if(!played(g))return empty('Selections not public yet','Future lineups are not assumed from current ownership.');
  if(!validPicks(s))return empty('Confirmed selection unavailable','No complete official pick order is available for this manager and Gameweek.')
  const a=[...s.picks].sort((x,y)=>x.position-y.position), starters=a.slice(0,11), bench=a.slice(11);
  const by=POS.slice(1).map((position,i)=>starters.filter(x=>player(x.element).element_type===i+1));
  let pitch=by.flat().length===11?`<div class="pitch" aria-label="Starting XI arranged by registered position">${[...by].reverse().map(row=>`<div class="pitch-row">${row.map(x=>playerTile(x,g)).join('')}</div>`).join('')}</div>`:'<p class="sub">Pitch unavailable: the API did not identify positions for every starter. Official selection order is shown below.</p>';
  const subs=list(s.subs);
  const inIds=new Set(subs.map(x=>+x.element_in)),outIds=new Set(subs.map(x=>+x.element_out));
  const rows=a.map(x=>{const p=player(x.element),f=x.position<=11?'Start':'Bench';return [str(x.position),person(p,g),positions(p),f+(inIds.has(x.element)?' · sub on':outIds.has(x.element)?' · sub off':''),esc(fixtureText(p,g)),esc(playing(p,g)),fmt(weekly(p,g)?.total_points),fmt(p.total_points)];});
  return pitch+`<div class="panel-head" style="margin:12px 0 8px"><h2>Bench order</h2></div><div class="bench">${bench.map(x=>playerTile(x,g)).join('')}</div><div class="panel-head" style="margin-top:15px"><h2>Selection details</h2><p>Gameweek points are raw player scores, not necessarily counted.</p></div>`+table(['Slot','Player','Pos','Selection','Fixture','Playing status','#GW pts','#Season pts'],rows,'Official lineup details');
}
function teamProfile(e,g,wanted){
  const squad=state.owned.filter(x=>x.id===+e.entry_id).map(x=>x.p).sort((a,b)=>(a.element_type??99)-(b.element_type??99)||(b.total_points??-Infinity)-(a.total_points??-Infinity));const score=gwScore(e,g);const s=selection(e,g);const historic=historicalSquad(e,g);
  const replayPanel=!wanted&&played(g)&&!historic.confirmed&&historic.picks.length?panel('Reconstructed Gameweek squad','Reconciled from official draft choices and accepted transactions. Starting XI and bench are not known.',table(['Player','Position','#GW points'],historic.picks.map(x=>{const p=player(x.element);return [person(p,g),positions(p),fmt(weekly(p,g)?.total_points)];}),'Reconstructed Gameweek ownership')):'';
  return heading('Team profile',name(e),`${manager(e)} · Entry #${e.entry_id}`,button('#teams','All teams'))+`<div class="metrics">${metric('League position',stand(e).rank,'standings')}${metric('Season points',seasonTotal(e),'statistics')}${metric(`Gameweek ${g??'—'} points`,score.points,'gameweeks')}${metric('Owned roster',Array.isArray(ownList())?squad.length:null,'players')}</div>`+panel('Gameweek lineup',wanted?'Reading official historical picks…':`${score.source} · 1–11 are starting slots; 12–15 form the bench.`,wanted?loading('Loading this Gameweek’s selection…'):lineup(s,g),`<div class="section-actions">${gwControl('teams',g,+e.entry_id)}</div>`)+replayPanel+panel('Current ownership','Official ownership snapshot; this is independent of any selected historical Gameweek.',Array.isArray(ownList())?(squad.length?table(['Player','Club','Pos','Owner','Classic price','Availability','#Season pts'],squad.map(p=>[person(p),str(club(p)?.short_name),positions(p),esc(manager(e)),price(p),esc(availability(p))+(p.news?` · ${esc(p.news)}`:''),fmt(p.total_points)]),'Current team roster'):'<p class="sub">No current players listed for this entry.</p>'):'<p class="sub">Ownership data is unavailable.</p>');
}

const weekFields=[['Minutes','minutes'],['Goals','goals_scored'],['Assists','assists'],['CS','clean_sheets'],['Bonus','bonus'],['Starts','starts'],['GC','goals_conceded'],['YC','yellow_cards'],['RC','red_cards'],['xG','expected_goals'],['xA','expected_assists']];
const seasonFields=[['Season pts','total_points'],['Pts/game','points_per_game'],...weekFields.slice(1,5),...weekFields.slice(0,1),...weekFields.slice(5),['Apps','appearances']];
function inferredApps(p){if(hasNum(p.appearances))return p.appearances;const rounds=events().filter(x=>played(x.id));if(!rounds.length)return null;let count=0;for(const {id:g} of rounds){const data=week(g)?.live?.data?.elements?.[p.id];if(!data||!hasNum(data.appearances))return null;count+=data.appearances;}return count;}
const seasonValue=(p,k)=>k==='appearances'?inferredApps(p):p[k];
function playerDatabase(){
  const clubs=Array.from(state.clubs.values()).sort((a,b)=>a.name.localeCompare(b.name));
  return heading('Scouting desk','Player database','Players currently owned in the league. Season statistics use Draft scoring; any prices shown are from Classic FPL.')+panel('Owned players',Array.isArray(ownList())?'Search by player, manager or team. Scroll the table to see all statistics.':'Current Draft ownership is unavailable.',`<div class="filters"><label class="control">Search<input id="player-query" type="search" placeholder="Player, team, manager…" autocomplete="off"></label><label class="control">Position<select id="player-position"><option value="">All positions</option>${POS.slice(1).map((x,i)=>`<option value="${i+1}">${x}</option>`).join('')}</select></label><label class="control">PL club<select id="player-club"><option value="">All clubs</option>${clubs.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label><label class="control">Sort by<select id="player-sort"><option value="desc">Points · highest first</option><option value="asc">Points · lowest first</option><option value="name">Name · A to Z</option></select></label></div><div id="player-results"></div>`);
}
const filters={q:'',pos:'',club:'',sort:'desc',page:0};
function refreshPlayers(){
  const n=$('#player-results');if(!n)return;
  const q=filters.q.trim().toLowerCase(), matched=state.owned.filter(({p,e})=>(!filters.pos||+filters.pos===p.element_type)&&(!filters.club||+filters.club===p.team)&&[full(p),p.web_name,manager(e),name(e)].join(' ').toLowerCase().includes(q));
  const dir=filters.sort==='asc'?1:-1;matched.sort((a,b)=>{if(filters.sort!=='name'){const av=a.p.total_points,bv=b.p.total_points;if(hasNum(av)!==hasNum(bv))return hasNum(av)?-1:1;if(hasNum(av)&&av!==bv)return dir*(av-bv);}return full(a.p).localeCompare(full(b.p));});
  const size=25,max=Math.max(0,Math.ceil(matched.length/size)-1);filters.page=Math.min(max,Math.max(0,filters.page));
  n.innerHTML=matched.length?table(['Player','Club','Pos','Classic price',...seasonFields.map(x=>`#${x[0]}`),'Availability','Team / Manager'],matched.slice(filters.page*size,(filters.page+1)*size).map(({p,e,id})=>[person(p),str(club(p)?.name),positions(p),price(p),...seasonFields.map(([,k])=>str(seasonValue(p,k))),`${esc(availability(p))}${p.news?` <small class="sub" title="${esc(p.news)}">· ${esc(p.news)}</small>`:''}`,e?`${staffLink(e)}<br><small class="sub">${esc(manager(e))}</small>`:`Entry #${fmt(id)}`]),'Draft player season statistics')+`<div class="pagination"><p class="sub" role="status">${filters.page*size+1}–${Math.min(matched.length,(filters.page+1)*size)} of ${matched.length} players · Page ${filters.page+1} of ${max+1}</p><div class="section-actions"><button class="button" data-page="-1"${filters.page===0?' disabled':''}>Previous</button><button class="button" data-page="1"${filters.page>=max?' disabled':''}>Next</button></div></div>`:'<p class="sub" role="status">No players match the current filters.</p>';
}
function showPlayer(id,g){
  const p=player(id), o=state.owned.find(x=>x.p.id===id), s=g?weekly(p,g):null;
  const lines=[['PL club',club(p)?.name],['Position',positions(p)],['Classic price',price(p)],['Current owner',o?.e?`${manager(o.e)} · ${name(o.e)}`:o?`Entry #${o.id}`:Array.isArray(ownList())?'No current league owner':'Unknown'],['Availability',availability(p)],['Chance next GW',hasNum(p.chance_of_playing_next_round)?`${p.chance_of_playing_next_round}%`:null],['News',p.news],...seasonFields.map(([label,k])=>[label,seasonValue(p,k)])];
  if(g)lines.push([`GW ${g} points`,s?.total_points],['Fixtures',fixtureText(p,g)],['Playing status',playing(p,g)],...weekFields.map(([label,k])=>[`GW ${g} · ${label}`,s?.[k]]));
  $('#player-dialog')?.remove();const dlg=document.createElement('dialog');dlg.id='player-dialog';dlg.setAttribute('aria-labelledby','player-title');dlg.innerHTML=`<div class="panel-head"><h2 id="player-title">${esc(full(p))}</h2><form method="dialog"><button class="button" autofocus>Close</button></form></div><div class="dialog-player">${photo(p)}<span>${esc(p.web_name)}</span></div><dl class="detail-list">${lines.map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${str(v)}</dd></div>`).join('')}</dl><button class="button" data-chart-player="${id}">Compare this player in Statistics →</button>`;document.body.append(dlg);dlg.addEventListener('close',()=>dlg.remove());dlg.showModal();
}
function scoresTable(g){
  const ranked=rankings(g);const missing=state.entries.filter(e=>!ranked.some(r=>r.e===e)).map(e=>({e,points:null,source:'Unavailable',rank:null}));
  return table(['Rank','Team','Manager','#Points','Source'],[...ranked,...missing].map(r=>[fmt(r.rank),staffLink(r.e,g),esc(manager(r.e)),`<span class="strong">${fmt(r.points)}</span>`,esc(r.source)]),'Weekly team scores');
}
function gameweekPlayers(g){
  const w=week(g);if(!w)return '<p class="sub">Weekly data is unavailable.</p>';
  const data=[];let coverage=0,replayed=0;
  for(const e of state.entries){const squad=historicalSquad(e,g);if(!squad.picks.length)continue;if(squad.confirmed)coverage++;else replayed++;for(const x of squad.picks){const p=player(x.element);data.push({p,e,x,s:weekly(p,g)});}}
  const ranked=data.filter(x=>hasNum(x.s?.total_points)).sort((a,b)=>b.s.total_points-a.s.total_points||full(a.p).localeCompare(full(b.p)));
  const high=ranked[0]?.s.total_points,low=ranked.at(-1)?.s.total_points;
  const showExtremes=(v)=>[...new Map(ranked.filter(x=>x.s.total_points===v).map(x=>[x.p.id,x.p])).values()];
  const label=(v)=>{const ties=showExtremes(v);return `${fmt(v)} pts · ${ties.slice(0,4).map(p=>full(p)).join(', ')}${ties.length>4?` +${ties.length-4} tied`:''}`;};
  const best=podium(g).filter(x=>x.rank===1);
  return `<div class="score-meta" style="margin-bottom:12px">${best.length?tag(`Best team: ${best.map(x=>name(x.e)).join(' / ')} · ${fmt(best[0].points)} pts`,true):''}${ranked.length?tag(`Highest: ${label(high)}`)+tag(`Lowest: ${label(low)}`):''}</div><p class="sub" style="margin-bottom:8px">${coverage} official selections + ${replayed} reconciled ownership rosters out of ${state.entries.length} teams · ${ranked.length} of ${data.length} player scores present. Player highs and lows are limited to these squads.</p>`+(data.length?table(['Player','Draft team','Slot','Pos','#Points',...weekFields.map(x=>`#${x[0]}`)],[...data].sort((a,b)=>(b.s?.total_points??-Infinity)-(a.s?.total_points??-Infinity)||full(a.p).localeCompare(full(b.p))).map(({p,e,x,s})=>[person(p,g),staffLink(e,g),x.position==null?'Unknown':x.position<=11?'Start':'Bench',positions(p),str(s?.total_points),...weekFields.map(([,k])=>str(s?.[k]))]),'Gameweek player statistics'):'<p class="sub">Historical weekly picks are unavailable; current owners are not substituted.</p>');
}
function gameweeks(g,wanted){
  if(!g)return heading('Season archive','Gameweeks','Browse past and future Gameweeks.')+empty('Schedule unavailable','The Draft bootstrap has no Gameweek calendar.');
  let body='';
  if(!played(g)||!within(g))body=empty(!within(g)?'Outside league schedule':'Upcoming Gameweek',`Deadline: ${datetime(event(g)?.deadline_time)}. No league scores or lineups are assumed.`);
  else body=panel('Team scores',scopeStatus(g),scoresTable(g))+panel('Squad scoring breakdown','Historical squads come from official picks or a reconciled transaction log, never current rosters.',wanted?loading('Loading historical selections and Draft player points…'):gameweekPlayers(g))+(matches(g).length?panel('Head-to-head fixtures','Official matchups for this Gameweek.',duels(matches(g))):'');
  return heading('Season archive',`Gameweek ${g}`,`${stage(g)} · Deadline ${datetime(event(g)?.deadline_time)}`,gwControl('gameweeks',g))+body;
}
function awards(g,wanted){
  const top=podium(g);const leader=top[0]?.points;
  const cards=top.map(r=>{const historic=historicalSquad(r.e,g);const xs=historic.picks.length?[...historic.picks].map(x=>({x,p:player(x.element)})).filter(z=>hasNum(weekly(z.p,g)?.total_points)).sort((a,b)=>weekly(b.p,g).total_points-weekly(a.p,g).total_points):[];
    const highlights=xs.slice(0,3).map(({x,p})=>`<div class="podium-item"><span>${pButton(p,g)} <small class="sub">${x.position==null?'Owned · selection unknown':x.position<=11?'Start':'Bench'}</small></span><b>${fmt(weekly(p,g).total_points)} pts</b></div>`).join('');
    return `<article class="award-card"><div class="award-top"><span class="award-medal" aria-label="Rank ${r.rank}">${medal(r.rank)}</span><span class="award-score">${fmt(r.points)} <small>pts</small></span></div><h2>${staffLink(r.e,g)}</h2><p class="sub">${esc(manager(r.e))}</p><div class="team-stats"><div><small class="sub">Gap to leader</small><strong>${leader===r.points?'0':`−${fmt(leader-r.points)}`} pts</strong></div><div><small class="sub">Previous distinct score</small><strong>${r.points===leader?'—':`−${fmt(top.filter(x=>x.points>r.points).at(-1).points-r.points)} pts`}</strong></div></div><p class="sub" style="margin:10px 0 2px">${esc(r.source)}</p><details><summary>Squad performance</summary>${wanted?loading('Loading squad…'):highlights||'<p class="sub">Historical squad stats unavailable.</p>'}${xs.length?button(wkLink('teams',g,+r.e.entry_id),'Full team lineup'):''}</details></article>`;});
  return heading('Weekly honours',g?`Gameweek ${g} awards`:'Weekly Top 3',g?scopeStatus(g):'No Gameweek calendar was returned.',gwControl('awards',g))+(top.length?`<div class="grid">${cards.join('')}</div>`:empty('No ranking available','Official scores or a confirmed scoring selection are required. Current ownership is never applied to a previous Gameweek.'))+(g&&played(g)?panel('All league scores','Tied teams share the same rank; the next rank follows competition ranking.',scoresTable(g)):'' );
}

const matchPoints=(m,i)=>m[`league_entry_${i}_points`];
const finishedMatch=m=>m.finished===true&&hasNum(matchPoints(m,1))&&hasNum(matchPoints(m,2));
function teamFilter(label,id,val){return `<label class="control">${label}<select id="${id}"><option value="">Any team</option>${state.entries.map(e=>`<option value="${e.id}"${String(e.id)===val?' selected':''}>${esc(name(e))}</option>`).join('')}</select></label>`;}
function duels(data){return `<div class="grid">${data.map(m=>{const a=side(m.league_entry_1),b=side(m.league_entry_2),x=matchPoints(m,1),y=matchPoints(m,2),done=finishedMatch(m);const verdict=done?(x===y?'Draw':`${name(x>y?a:b)} won`):m.started?'In progress':'Scheduled';return `<article class="match-card">${tag(`GW ${m.event}`)}<div class="duel"><div><b class="team-name">${a?staffLink(a,m.event):'Unlisted entry'}</b><p class="sub">${a?esc(manager(a)):'—'}</p></div><b class="award-score">${done||m.started?`${fmt(x)} – ${fmt(y)}`:'v'}</b><div><b class="team-name">${b?staffLink(b,m.event):'Unlisted entry'}</b><p class="sub">${b?esc(manager(b)):'—'}</p></div></div><p class="sub">${esc(verdict)}</p></article>`;}).join('')}</div>`;}
function h2h(){
  const rows=matchList();
  if(!rows.length)return heading('Match centre','Head-to-Head','Official fixtures and rivalry records.')+empty(league()?.scoring==='c'?'This is a Classic-scoring league':'No official matchups available',league()?.scoring==='c'?'Teams are ranked by total Draft points. No official matchups, wins, draws or losses are scheduled for this league. Weekly points comparisons are in Gameweeks and Statistics.':'The public league response does not provide a head-to-head match schedule.')+button('#gameweeks','Compare weekly scores');
  const {a,b}=state.h2h;const includes=(m,id)=>!id||[m.league_entry_1,m.league_entry_2].some(x=>String(x)===id);
  const filtered=rows.filter(m=>includes(m,a)&&includes(m,b)).sort((x,y)=>y.event-x.event);
  const done=filtered.filter(finishedMatch);const wins=(id)=>done.filter(m=>String(m.league_entry_1)===id?matchPoints(m,1)>matchPoints(m,2):matchPoints(m,2)>matchPoints(m,1)).length;
  const summary=a&&b&&a!==b?`${name(side(a))}: ${wins(a)} wins · ${name(side(b))}: ${wins(b)} wins · ${done.filter(m=>matchPoints(m,1)===matchPoints(m,2)).length} draws`:`${done.length} official results in the filtered list`;
  return heading('Match centre','Head-to-Head','Browse official Draft fixtures, scores and rivalry records.')+panel('Match history',summary,`<div class="filters">${teamFilter('Team A','match-a',a)}${teamFilter('Team B','match-b',b)}</div>${filtered.length?duels(filtered):'<p class="sub">No fixtures for this pairing.</p>'}`);
}
const txKind={w:'Waiver',f:'Free agency',t:'Trade'};
const txResult={a:'Accepted',do:'Rejected · player out',di:'Rejected · player in'};
function transfers(){
  const ch=core('choices'),tx=core('transfers');const choices=list(ch?.choices).slice().sort((a,b)=>(a.index??0)-(b.index??0));const txs=list(tx?.transactions).slice().sort((a,b)=>Date.parse(b.added)-Date.parse(a.added));
  const managerCell=(id,x)=>{const e=state.byId.get(+id);return e?`${staffLink(e)}<br><small class="sub">${esc(manager(e))}</small>`:`${str(x.entry_name)}<br><small class="sub">${[x.player_first_name,x.player_last_name].filter(Boolean).map(esc).join(' ')||`Entry #${str(id)}`}</small>`;};
  return heading('League activity','Transfers & draft','Transactions and the original Draft order, as reported by the public API.')+panel('Transactions',tx?`${txs.length} records · includes accepted and rejected requests.`:'No transaction response was available.',txs.length?table(['Gameweek','Manager / team','Player acquired¹','Player released¹','Type','Outcome','Recorded date'],txs.map(x=>[str(x.event),managerCell(x.entry,x),x.element_in!=null?person(player(x.element_in)):'—',x.element_out!=null?person(player(x.element_out)):'—',esc(txKind[x.kind]||x.kind||'—'),esc(txResult[x.result]||x.result||'—'),esc(datetime(x.added))]),'Draft transactions')+`<p class="sub" style="margin-top:8px">¹ Rejected rows show requested players only; ownership did not change.</p>`:'<p class="sub">No transaction records to display.</p>')+panel('Draft board',ch?`${choices.length} original picks.`:'The public Draft choices response is unavailable.',choices.length?table(['#Order','#Round','#Pick','Player acquired','Manager / team','Selection date'],choices.map(x=>[str(x.index),str(x.round),str(x.pick),person(player(x.element)),managerCell(x.entry,x),esc(datetime(x.choice_time))]),'Draft board'):'<p class="sub">No Draft choices to display.</p>');
}
const palette=['#b598ff','#55e9ad','#71caff','#ffb865','#ff8caf','#f2e467','#aaeeff','#c4a5d7','#ebba69'];
function chartBlock(id,title,desc){return `<section class="panel chart-panel"><div class="panel-head"><div><h2>${esc(title)}</h2><p>${esc(desc)}</p></div></div><div class="chart-frame"><canvas id="chart-${id}" role="img" aria-label="${esc(title)}"></canvas></div><details><summary>View chart data</summary><div id="chart-data-${id}"></div></details></section>`;}
function chartPlot(id,type,labels,series,extra={}){
  const el=$(`#chart-${id}`),out=$(`#chart-data-${id}`);if(!el||!out)return;
  const box=el.parentElement;box.querySelector('.chart-message')?.remove();
  series=series.filter(d=>d.data.some(hasNum));
  if(!series.length||!labels.length||!window.Chart){el.hidden=true;box.style.height='auto';const msg=document.createElement('p');msg.className='sub chart-message';msg.textContent=!series.length||!labels.length?'No data for this selection.':'Chart rendering unavailable; the data table is below.';box.append(msg);}else{
    el.hidden=false;box.style.removeProperty('height');
    state.charts.push(new Chart(el,{type,data:{labels,datasets:series.map((s,i)=>({borderColor:palette[i%palette.length],backgroundColor:palette[i%palette.length]+(type==='bar'?'bb':'48'),pointRadius:3,borderWidth:2,tension:.18,spanGaps:false,...s}))},options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},parsing:true,plugins:{legend:{labels:{color:'#ddd7ef',boxWidth:10}}},scales:{x:{ticks:{color:'#b7b1cc',autoSkip:true},grid:{color:'#303044'},stacked:extra.stacked===true},y:{ticks:{color:'#b7b1cc',stepSize:extra.step},grid:{color:'#303044'},stacked:extra.stacked===true,beginAtZero:type==='bar',reverse:extra.reverse===true}},...extra.options}}));
  }
  out.innerHTML=series.length&&labels.length?table(['Label',...series.map(s=>`#${s.label}`)],labels.map((l,i)=>[esc(l),...series.map(s=>fmt(s.data[i]))]),'Chart data'):'<p class="sub">No data for this selection.</p>';
}
function statistics(g){
  state.teamSelection??=new Set(state.entries.slice().sort((a,b)=>(stand(a).rank??Infinity)-(stand(b).rank??Infinity)).slice(0,3).map(e=>+e.entry_id));
  state.playerSelection??=new Set([...state.owned].filter(x=>hasNum(x.p.total_points)).sort((a,b)=>b.p.total_points-a.p.total_points).slice(0,2).map(x=>x.p.id));
  return heading('Analysis lab','Statistics','Compare managers and players across the season, or inspect one Gameweek.',gwControl('statistics',g))+panel('Comparison controls','Choose any teams and up to eight players. Missing scores are gaps, not zeroes.',`<div class="eyebrow">Teams</div><div class="multi">${state.entries.map(e=>`<label class="choice"><input type="checkbox" data-chart-team="${+e.entry_id}"${state.teamSelection.has(+e.entry_id)?' checked':''}>${esc(name(e))}</label>`).join('')}</div><div class="filters"><label class="control">Find a player<input id="chart-query" type="search" placeholder="Search the Draft pool…" value="${esc(state.playerSearch)}"></label></div><div class="multi" id="chart-player-options"></div>`)+`<div class="chart-grid">${chartBlock('team','Team points over the season','Weekly Draft points for selected teams.')}${chartBlock('player','Player points over the season','Raw Draft Gameweek points for selected players.')}${chartBlock('weekly',g?`Gameweek ${g} comparison`:'Weekly comparison','Each selected manager’s official score.')}${chartBlock('total','Season totals','Official Draft fantasy points for selected managers.')}${chartBlock('positions','Top players by position','Season points leaders among currently owned players.')}${chartBlock('podium','Weekly podium history','Official weekly scores for first, second and third place; tied ranks are shared.')}${chartBlock('medals','Podium finishes by team','Counts across fully covered weeks. Tied finishes are credited to every tied team.')}</div>`;
}
function updateChartPlayers(){
  const el=$('#chart-player-options');if(!el)return;
  const q=state.playerSearch.trim().toLowerCase(), chosen=state.playerSelection;
  const options=[...chosen].map(player).concat(q?[...state.players.values()].filter(p=>!chosen.has(p.id)&&`${full(p)} ${p.web_name}`.toLowerCase().includes(q)).sort((a,b)=>full(a).localeCompare(full(b))).slice(0,14):[]);
  el.innerHTML=options.map(p=>`<label class="choice"><input type="checkbox" data-chart-pick="${+p.id}"${chosen.has(p.id)?' checked':''}${!chosen.has(p.id)&&chosen.size>=8?' disabled':''}>${esc(full(p))}</label>`).join('')+(q&&options.length===chosen.size?'<p class="sub">No additional matches.</p>':'');
}
function redrawCharts(){
  if(state.path[0]!=='statistics'||!$('#chart-team'))return;
  clearCharts();const [,g]=state.path;
  const ts=state.entries.filter(e=>state.teamSelection.has(+e.entry_id));const ps=[...state.playerSelection].map(player);
  const rounds=allRounds(),labels=rounds.map(k=>`GW ${k}`);
  chartPlot('team','line',labels,ts.map(e=>({label:name(e),data:rounds.map(k=>gwScore(e,k).points)})));
  chartPlot('player','line',labels,ps.map(p=>({label:full(p),data:rounds.map(k=>weekly(p,k)?.total_points??null)})));
  chartPlot('weekly','bar',ts.map(name),[{label:'Gameweek points',data:ts.map(e=>gwScore(e,g).points)}]);
  chartPlot('total','bar',ts.map(name),[{label:'Season points',data:ts.map(e=>seasonTotal(e)??null)}]);
  const pl=POS.slice(1).flatMap((pos,i)=>state.owned.map(x=>x.p).filter(p=>p.element_type===i+1&&hasNum(p.total_points)).sort((a,b)=>b.total_points-a.total_points).slice(0,2));
  chartPlot('positions','bar',pl.map(p=>`${positions(p)} · ${full(p)}`),[{label:'Season points',data:pl.map(p=>p.total_points)}]);
  const covered=rounds.filter(k=>rankings(k).length===state.entries.length&&state.entries.length>0);
  chartPlot('podium','line',labels,[1,2,3].map((r,i)=>({label:['First place','Second place','Third place'][i],data:rounds.map(k=>covered.includes(k)?podium(k).find(x=>x.rank===r)?.points??null:null)})));
  chartPlot('medals','bar',covered.length?ts.map(name):[],[1,2,3].map((r,i)=>({label:['First','Second','Third'][i],data:ts.map(e=>covered.filter(k=>podium(k).some(x=>x.e===e&&x.rank===r)).length)})),{stacked:true,step:1});
}
function clearCharts(){state.charts.forEach(c=>c.destroy());state.charts=[];}

const nav=$('#navigation'),view=$('#view');
const navKeys=Object.keys(NAV);
function readRoute(){
  const [r,a,b]=location.hash.slice(1).split('/');
  if(r==='teams'&&/^\d+$/.test(a||''))return [r,(event(+b)?+b:defaultGW()),+a];
  const tab=Object.hasOwn(NAV,r)?r:'overview';
  return [tab,event(+a)?+a:defaultGW(),null];
}
function renderNav(){const selected=state.path[0]||'overview';nav.innerHTML=navKeys.map(k=>`<a href="#${k}" class="nav-link${k===selected?' active':''}"${k===selected?' aria-current="page"':''}>${icon(k)}<span>${NAV[k][0]}</span></a>`).join('');$('#section-label').textContent=NAV[selected][0];$('#league-sidebar strong').textContent=league()?.name||`League #${CONFIG.leagueId}`;}
function relevantRecords(){
  const [tab,g]=state.path;
  const chosen=tab==='statistics'||tab==='players'?[...state.weeks.values()]:[week(g)];
  return [...Object.values(state.core),...state.hist.values(),...chosen.flatMap(w=>w?[w.live,...w.picks.values()]:[])].filter(Boolean);
}
function updateSource(){
  const records=relevantRecords(), latest=Math.max(0,...records.map(r=>r.at));
  const sources=new Set(records.map(r=>r.source));const fallback=sources.has('snapshot')||sources.has('stale');
  const online=sources.has('official')||sources.has('relay');
  const chip=$('#source-chip');const desc=!records.length?'Unavailable':fallback?(online?'Mixed sources':sources.has('snapshot')?'API snapshot':'Cached data'):sources.has('relay')?'Via relay':online?'Direct API':'API cache';
  chip.textContent=desc;chip.classList.toggle('live',online&&!fallback);
  $('#source-sidebar').textContent=desc==='Direct API'?'Connected to FPL':desc;
  $('#updated').textContent=latest?`Last successful update: ${datetime(latest)}`:'No successful update yet';
  const missing=Object.entries(state.core).filter(([,r])=>!r).map(([k])=>k);
  const msg=$('#notice');
  msg.innerHTML=fallback||missing.length?`<div class="notice"><details><summary>${fallback?(online?'Some data is from a fallback source.':'Showing a saved copy of official FPL data.'):'Some API sources were unavailable.'}</summary><p>${fallback?'Snapshot and cached values do not update until a newer successful response is available. A failed request does not reset the update time. ':''}GitHub Pages cannot change upstream CORS headers. Consult the README for transport options.</p>${missing.length?`<p>Missing core sources: ${esc(missing.join(', '))}.</p>`:''}<p>Direct API errors may be due to CORS, network restrictions, rate limits, or upstream availability.</p></details></div>`:'';
}
function render(wanted=false){
  renderNav();updateSource();clearCharts();
  const [tab,g,id]=state.path;
  document.title=`${id&&state.byId?.has(id)?name(state.byId.get(id)):NAV[tab][0]} · Draftroom`;
  if(!league()){
    view.innerHTML=empty('League data unavailable',`The public response for league #${CONFIG.leagueId} could not be read. Use Refresh or configure a same-origin snapshot or a CORS-enabled relay. No sample scores are shown.`);return;
  }
  const e=state.byId.get(id);
  view.innerHTML=tab==='overview'?overview():tab==='standings'?heading('League table','Standings','Official ranking, Gameweek points and season totals.')+panel(league().name,league().scoring==='c'?'Classic scoring · rank is based on total Draft points.':'Official league scoring.',standingsView()):tab==='teams'?(id?(e?teamProfile(e,g,wanted):heading('Team profile','Team not found','This entry is not listed in the current league.',button('#teams','All teams'))):teams()):tab==='players'?playerDatabase():tab==='gameweeks'?gameweeks(g,wanted):tab==='awards'?awards(g,wanted):tab==='h2h'?h2h():tab==='transfers'?transfers():statistics(g);
  if(tab==='players'){
    for(const [id,k] of Object.entries({'player-query':'q','player-position':'pos','player-club':'club','player-sort':'sort'}))$(`#${id}`).value=filters[k];
    refreshPlayers();
  }
  if(tab==='statistics'){updateChartPlayers();redrawCharts();}
}
function paint(){
  const active=document.activeElement;const id=active?.id; const details=[...view.querySelectorAll('details')].map(x=>x.open);
  const range=active instanceof HTMLInputElement&&active.type==='search'?[active.selectionStart,active.selectionEnd]:null;
  render();
  [...view.querySelectorAll('details')].forEach((x,i)=>{x.open=details[i]===true;});
  if(id&&active!==document.activeElement){const next=document.getElementById(id);next?.focus({preventScroll:true});if(range&&range[0]!=null)next?.setSelectionRange?.(...range);}
}
async function route({force=false,focus=false,automatic=false}={}){
  const seq=++state.generation;state.path=readRoute();const [tab,g,id]=state.path;
  const needsPicks=tab==='awards'||tab==='gameweeks'||tab==='teams'&&!!id;
  const waiting=league()&&needsPicks&&g&&played(g)&&within(g)&&(!week(g)||!week(g).picks.size);
  if(!automatic)render(!!waiting);
  if(focus){window.scrollTo(0,0);$('#content').focus({preventScroll:true});}
  if(!league())return;
  let task;
  if(needsPicks&&g)task=getWeek(g,{picks:true,force:force&&(!automatic||g===current())});
  if(tab==='statistics'||tab==='players'){
    const rounds=events().filter(x=>played(x.id)&&(tab==='players'||within(x.id))).map(x=>x.id);
    task=Promise.all(rounds.map(k=>getWeek(k,{picks:false,force:force&&k===current()})));
  }
  if(tab==='overview'&&g&&!archived(g)&&rankings(g).length<state.entries.length)task=getWeek(g,{picks:true,force});
  if(task){$('#content').setAttribute('aria-busy','true');try{await task;}finally{if(seq===state.generation)$('#content').setAttribute('aria-busy','false');}}
  if(seq===state.generation){state.replay=buildOwnershipReplay();if(tab==='players'&&!automatic){updateSource();refreshPlayers();}else if(task||automatic)paint();}
}
async function refresh({automatic=false,first=false}={}){
  if(state.busy)return;state.busy=true;
  const b=$('#refresh');b.disabled=true;$('#content').setAttribute('aria-busy','true');
  if(!automatic)b.innerHTML='↻ <span>Refreshing…</span>';
  try{
    if(!automatic)api.blocked.clear();
    await getCore(!first);
    await getHistory(!first);
    state.replay=buildOwnershipReplay();
    await route({force:!first,automatic});
  }catch(e){console.error('Draftroom refresh:',e);view.innerHTML=empty('Could not update the dashboard','Try Refresh. No inferred or sample scores were substituted.');}
  finally{b.disabled=false;b.innerHTML='↻ <span>Refresh</span>';$('#content').setAttribute('aria-busy','false');state.busy=false;}
}
const menu=$('#menu'),sidebar=$('#sidebar'),scrim=$('#scrim');
function openMenu(open){sidebar.classList.toggle('open',open);scrim.hidden=!open;menu.setAttribute('aria-expanded',String(open));menu.setAttribute('aria-label',open?'Close navigation':'Open navigation');if(open)nav.querySelector('[aria-current]')?.focus();}
menu.addEventListener('click',()=>openMenu(!sidebar.classList.contains('open')));
scrim.addEventListener('click',()=>{openMenu(false);menu.focus();});
nav.addEventListener('click',()=>{if(sidebar.classList.contains('open'))openMenu(false);});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&sidebar.classList.contains('open')){openMenu(false);menu.focus();}});
document.addEventListener('error',e=>{if(e.target instanceof HTMLImageElement&&e.target.closest('.photo'))e.target.remove();},true);
$('.skip').addEventListener('click',e=>{e.preventDefault();$('#content').focus();});
$('#refresh').addEventListener('click',()=>refresh());
window.addEventListener('hashchange',()=>{if(state.entries)route({focus:true}).catch(console.error);});
view.addEventListener('input',e=>{const t=e.target;if(t.id==='player-query'){filters.q=t.value;filters.page=0;refreshPlayers();}if(t.id==='chart-query'){state.playerSearch=t.value;updateChartPlayers();}});
view.addEventListener('change',e=>{const t=e.target;
  if(t.dataset.route){location.hash=wkLink(t.dataset.route,+t.value,+t.dataset.entry);return;}
  const k=({'player-position':'pos','player-club':'club','player-sort':'sort'})[t.id];if(k){filters[k]=t.value;filters.page=0;refreshPlayers();return;}
  if(t.id==='match-a'||t.id==='match-b'){state.h2h[t.id.slice(-1)]=t.value;paint();return;}
  if(t.dataset.chartTeam){state.teamSelection[t.checked?'add':'delete'](+t.dataset.chartTeam);redrawCharts();return;}
  if(t.dataset.chartPick){state.playerSelection[t.checked?'add':'delete'](+t.dataset.chartPick);updateChartPlayers();view.querySelector(`[data-chart-pick="${+t.dataset.chartPick}"]`)?.focus({preventScroll:true});redrawCharts();}
});
document.addEventListener('click',e=>{
  const p=e.target.closest('[data-player]');if(p){showPlayer(+p.dataset.player,+p.dataset.gw);return;}
  const page=e.target.closest('[data-page]');if(page){filters.page+=+page.dataset.page;refreshPlayers();view.querySelector(`[data-page="${+page.dataset.page}"]:not(:disabled)`)?.focus({preventScroll:true});return;}
  const compare=e.target.closest('[data-chart-player]');if(compare){state.playerSelection??=new Set();if(state.playerSelection.size>=8)state.playerSelection.delete(state.playerSelection.values().next().value);state.playerSelection.add(+compare.dataset.chartPlayer);$('#player-dialog')?.close();if(state.path[0]==='statistics'){updateChartPlayers();redrawCharts();}else location.hash='#statistics';}
});
renderNav();
refresh({first:true});
setInterval(()=>{const g=current();if(!document.hidden&&g&&within(g)&&!archived(g))refresh({automatic:true});},CONFIG.refreshMs);

function gwControl(tab,g,id){const available=events();if(!available.length)return '';const i=available.findIndex(x=>x.id===g);const arrows=[[-1,'‹','Previous Gameweek'],[1,'›','Next Gameweek']].map(([d,l,a])=>available[i+d]&&i>=0?`<a class="icon-button" href="${wkLink(tab,available[i+d].id,id)}" aria-label="${a}">${l}</a>`:`<button class="icon-button" type="button" disabled aria-label="${a}">${l}</button>`).join('');return `<label class="control">Gameweek<select data-route="${tab}" data-entry="${id||''}">${available.map(x=>`<option value="${x.id}"${x.id===g?' selected':''}>GW ${x.id} · ${stage(x.id)}</option>`).join('')}</select></label>${arrows}`;}
