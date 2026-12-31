import {config,roster} from './engine.mjs';
import {buildProfiles} from './player-matches.mjs';
import {observeWeekEnds} from './week-close.mjs?v=computed-1';
import {scoreLiveTeam} from './live-score.mjs';
import {fixtureSummary} from './fixture-events.mjs';
import {observeFixtureScore} from './matchday.mjs?v=computed-1';
const hosts={classic:'fantasy.premierleague.com',draft:'draft.premierleague.com'};
const finite=x=>x!=null&&x!==''&&Number.isFinite(+x)?+x:null;
export async function api(l,path,relay='',browser=false){
 const url=`https://${hosts[l]}/api/${path}`;
 async function json(u){const res=await fetch(u,{signal:AbortSignal.timeout(browser?12_000:32_000),...(browser?{}:{cache:'no-store'}),credentials:'omit',headers:{Accept:'application/json'}});if(!res.ok)throw Error(`HTTP ${res.status} (${path})`);return res.json();}
 if(browser){if(!relay)throw Error('No browser relay configured');return json(relay.replace('{url}',encodeURIComponent(url)));}
 try{return await json(url);}catch(error){if(relay)return json(relay.replace('{url}',encodeURIComponent(url)));if(error.message.startsWith('HTTP 4')&&!error.message.startsWith('HTTP 429'))throw error;await new Promise(r=>setTimeout(r,900));return json(url);}
}
export const picksPath=(l,id,g)=>`entry/${id}/event/${g}${l==='classic'?'/picks/':''}`;
export function playerPhotoCode(x){
 const code=String(x.code??''), match=String(x.photo??'').match(/^(\d{1,9})\.png$/i);
 return /^\d{1,9}$/.test(code)?code:match?.[1]??null;
}
export function makeTeams(l,b,members,picks,fixtures,current){
 const classic=l==='classic',events=classic?b.events:b.events.data;
 const next=classic?events.find(e=>e.is_next):events.find(e=>e.id===current+1);
 const clubById=Object.fromEntries((b.teams??[]).map(t=>[t.id,t]));
 const games=Array.isArray(fixtures)&&next?fixtures.filter(x=>x.event>=next.id&&x.event<next.id+4):[];
 const availableWeeks=[...new Set(games.map(f=>f.event))].sort((a,b)=>a-b);
 const byTeam={};
 for(const f of games)for(const [id,op,diff,home] of [[f.team_h,f.team_a,f.team_h_difficulty,true],[f.team_a,f.team_h,f.team_a_difficulty,false]]){
  const row={club:clubById[op]?.name??'',difficulty:finite(diff),home};((byTeam[id]??={})[f.event]??=[]).push(row);
 }
 const squads={},players={};const index=new Map(b.elements.map(e=>[e.id,e]));
 for(const x of b.elements){
  if(![1,2,3,4].includes(x.element_type))continue;
  const schedule=byTeam[x.team]??{};
  players[x.id]={name:x.web_name,club:clubById[x.team]?.name??'',role:x.element_type,photo:playerPhotoCode(x),ep:finite(x.ep_next),form:finite(x.form),ppg:finite(x.points_per_game),minutes:finite(x.minutes),chance:finite(x.chance_of_playing_next_round),status:x.status,seasonPoints:finite(x.total_points),goals:finite(x.goals_scored),assists:finite(x.assists),cleanSheets:finite(x.clean_sheets),ownership:classic?finite(x.selected_by_percent):null,price:classic?finite(x.now_cost):null,fixtures:schedule[next?.id]??[],schedule};
 }
 for(const p of roster){
  const raw=picks[p[l]], sel=raw?.picks;
  if(!Array.isArray(sel)||sel.length!==15||new Set(sel.map(x=>x.element)).size!==15||new Set(sel.map(x=>x.position)).size!==15||sel.some(x=>!index.has(x.element)||!Number.isInteger(x.position)||x.position<1||x.position>15))continue;
  const bank=classic&&raw.entry_history?.event===current?finite(raw.entry_history.bank):null;
  squads[p.id]={name:members.find(r=>+(classic?r.entry:r.entry_id)===p[l])?.entry_name??'',bank,picks:sel.map(x=>({id:x.element,pos:x.position,c:x.is_captain===true,v:x.is_vice_captain===true})).sort((a,b)=>a.pos-b.pos)};
  const hit=raw.entry_history?.event_transfers_cost;
  if(classic&&raw.entry_history?.event===current&&Number.isSafeInteger(hit)&&hit>=0&&Object.hasOwn(raw,'active_chip'))squads[p.id].liveClassic={hit,chip:raw.active_chip??null,subs:raw.automatic_subs??[]};
 }
 return {week:current,next:next?.id??null,deadline:next?.deadline_time??null,fixtureData:availableWeeks.includes(next?.id),availableWeeks,pool:true,squads,players};
}
export async function fetchLeague(l,relay=config.relay,{browser=false,previous=null}={}){
 const startedAt=new Date().toISOString();
 const get=p=>api(l,p,relay,browser), classic=l==='classic';
 const [b,s]=await Promise.all([get(classic?'bootstrap-static/':'bootstrap-static'),get(classic?`leagues-classic/${config.classic}/standings/?page_standings=1`:`league/${config.draft}/details`)]);
 const events=classic?b.events:b.events?.data;
 const cur=classic?(events?.find(e=>e.is_current)?.id??0):(b.events?.current??0);
 if(!Array.isArray(events)||Date.parse(events[0]?.deadline_time)!==Date.parse(config.season)||+s.league?.id!==config[l]||!Number.isInteger(cur)||cur<0||cur>38)throw Error('Unexpected league or season');
 const members=classic?s.standings?.results:s.league_entries;
 if(!Array.isArray(members)||members.length!==roster.length||s.standings?.has_next||roster.some(p=>!members.some(r=>+(classic?r.entry:r.entry_id)===p[l])))throw Error('Roster has changed; update the entry mapping.');
 const scores={}, picks={},transfers={};
 const locked=(previous?.events??[]).filter(e=>e.closedByClock).map(e=>e.id);
 const playerScores=!browser&&cur?get(classic?`event/${cur}/live/`:`event/${cur}/live`).catch(()=>null):Promise.resolve(null);
 let fixturesAt;
 const fixtures=cur<38||classic&&!browser?api('classic','fixtures/',relay,browser).then(rows=>{fixturesAt=Date.now();return rows;}).catch(()=>null):Promise.resolve(null);
 for(let i=0;i<roster.length;i+=3)await Promise.all(roster.slice(i,i+3).map(async p=>{
  const [h,raw,moves]=await Promise.all([get(`entry/${p[l]}/history${classic?'/':''}`).catch(()=>null),cur?get(picksPath(l,p[l],cur)).catch(()=>null):null,classic&&cur&&!browser?get(`entry/${p[l]}/transfers/`).catch(()=>null):null]);
  if(Array.isArray(moves))transfers[p.id]=moves.filter(x=>x.event===cur&&Number.isInteger(x.element_in)&&Number.isInteger(x.element_out)).map(x=>({in:x.element_in,out:x.element_out}));
  const rows=classic?h?.current:h?.history;
  const prior=previous?.scores?.[p[l]];
  if(!Array.isArray(rows)&&!prior)throw Error(`History unavailable for ${p[l]}`);
  const known=Array.isArray(rows)?rows.filter(r=>Number.isInteger(r.event)&&r.event>0&&r.event<=cur&&Number.isFinite(r.points)):[];
  scores[p[l]]={...prior,...Object.fromEntries(known.map(r=>[r.event,r.points-(classic?(r.event_transfers_cost??0):0)]))};
  if(raw)picks[p[l]]=raw;
  const member=members.find(r=>+(classic?r.entry:r.entry_id)===p[l]);
  const recent=known.find(r=>r.event===cur), pickWeek=raw?.entry_history?.event;
  if(cur&&classic&&Number.isFinite(member.event_total)){
   const hit=recent?.event_transfers_cost??(pickWeek===cur?raw.entry_history.event_transfers_cost:null);
   if(Number.isFinite(hit))scores[p[l]][cur]=member.event_total-hit;
  }
  if(cur&&!classic){const now=s.standings?.find(r=>r.league_entry===member.id)?.event_total;if(Number.isFinite(now)&&(recent||raw))scores[p[l]][cur]=now;}
  for(const g of locked)if(Number.isFinite(prior?.[g]))scores[p[l]][g]=prior[g];
 }));
 const fixtureRows=await fixtures, currentStats=await playerScores;
 const teams=makeTeams(l,b,members,picks,fixtureRows,cur), prevTeams=previous?.teams;
 const rawStats=currentStats?.elements;
 const stats=Array.isArray(rawStats)?Object.fromEntries(rawStats.map(x=>[x.id,x])):rawStats;
 const before=prevTeams?.week===cur?prevTeams.weekFacts:null;
 const playerPoints=Object.fromEntries(Object.entries(stats??{}).flatMap(([id,x])=>Number.isFinite(x?.stats?.total_points)?[[id,{points:x.stats.total_points,minutes:x.stats.minutes}]]:[]));
 if(Object.keys(playerPoints).length||Object.keys(transfers).length||before)teams.weekFacts={points:{...before?.points,...playerPoints},transfers:{...before?.transfers,...transfers}};
 if(prevTeams?.week===cur){
  for(const [id,squad] of Object.entries(prevTeams.squads))if(!teams.squads[id]){teams.squads[id]=squad;for(const x of squad.picks)teams.players[x.id]??=prevTeams.players[x.id];}
  if(!teams.fixtureData&&prevTeams.fixtureData&&teams.next===prevTeams.next){
   const planned=Object.fromEntries(Object.values(prevTeams.players).filter(x=>x.club&&x.schedule).map(x=>[x.club,x.schedule]));
   teams.fixtureData=true;teams.availableWeeks=prevTeams.availableWeeks??[teams.next];
   for(const [id,x] of Object.entries(teams.players)){x.schedule=prevTeams.players[id]?.schedule??planned[x.club]??{};x.fixtures=prevTeams.players[id]?.fixtures??x.schedule[teams.next]??[];}
   if(!prevTeams.availableWeeks&&Object.values(teams.squads).some(s=>s.picks.some(p=>!prevTeams.players[p.id])))teams.fixtureData=false;
  }
 }
 const matchRows=classic?fixtureRows:currentStats?.fixtures;
 const clubNames=Object.fromEntries(b.teams.map(t=>[t.id,t.name]));
 const pool=Object.fromEntries(b.elements.map(p=>[p.id,{...teams.players[p.id],clubId:p.team}]));
 const games=Array.isArray(matchRows)?matchRows.filter(f=>f.event===cur):[];
 const observedGames=games.map(f=>fixtureSummary(f,clubNames,pool,Object.fromEntries(Object.entries(playerPoints).map(([id,p])=>[id,{total_points:p.points,minutes:p.minutes}])),l));
 if(observedGames.length){
  teams.matchday=observedGames;
  teams.fixtureHistory=Object.fromEntries(observedGames.map(f=>[f.id,observeFixtureScore(prevTeams?.week===cur?prevTeams.fixtureHistory?.[f.id]:undefined,f)]));
 }else if(prevTeams?.week===cur){teams.matchday=prevTeams.matchday;teams.fixtureHistory=prevTeams.fixtureHistory;}
 const capturedAt=new Date().toISOString();
 const calculate=(week,raw,stats,games)=>{
  if(!stats||!games?.length||games.some(f=>f.event!==week||!Number.isInteger(f.id))||new Set(games.map(f=>f.id)).size!==games.length)return null;
  const teams=Object.fromEntries(roster.flatMap(p=>{
   const value=scoreLiveTeam(l,raw[p[l]],pool,stats,games,week);
   return value?[[p.id,value]]:[];
  }));
  return {week,at:startedAt,ended:games.every(f=>f.started===true&&(f.finished===true||f.finished_provisional===true)),signature:games.map(f=>f.id).sort((a,b)=>a-b).join(','),pairs:games.map(f=>JSON.stringify([clubNames[f.team_h],clubNames[f.team_a]])).sort().join(','),teams};
 };
 const computed=!browser?calculate(cur,picks,currentStats,games):null;
 if(computed&&Object.keys(computed.teams).length===roster.length)teams.computed=computed;
 else if(prevTeams?.week===cur&&prevTeams.computed)teams.computed=prevTeams.computed;
 const freshComputed={...(computed?{[cur]:computed}:{})};
 // A split/overlapping schedule can move FPL to the next week before the timer ends.
 if(!browser)for(const e of (previous?.events??[]).filter(e=>e.awaitingComputed&&e.id<cur)){
  const week=e.id, stats=await get(classic?`event/${week}/live/`:`event/${week}/live`).catch(()=>null);
  const games=classic?fixtureRows?.filter(f=>f.event===week):stats?.fixtures;
  if(!stats||!games?.length)continue;
  const raw=Object.fromEntries(await Promise.all(roster.map(async p=>[p[l],await get(picksPath(l,p[l],week)).catch(()=>null)])));
  const value=calculate(week,raw,stats,games);if(value)freshComputed[week]=value;
 }
 let matchResults=previous?.matchResults;
 if(classic&&!browser&&teams.matchday?.some(f=>f.started))matchResults={...matchResults,[cur]:{matchday:teams.matchday,history:teams.fixtureHistory}};
 let profiles=previous?.profiles;
 if(classic&&!browser&&fixtureRows?.length&&cur){
  const window=events.filter(e=>e.id<=cur&&e.id>=cur-7&&!profiles?.completeWeeks?.includes(e.id)).map(e=>e.id);
  const recent=await Promise.all(window.map(async g=>[g,g===cur?currentStats:await get(`event/${g}/live/`).catch(()=>null)]));
  profiles=buildProfiles(b,fixtureRows,recent,profiles);
 }
 const rawEvents=events.map(e=>({id:e.id,deadline:e.deadline_time??null,finished:e.finished===true&&(!classic||e.data_checked===true)}));
 const observed=observeWeekEnds(rawEvents,previous?.events??[],classic&&!browser?fixtureRows:null,fixturesAt);
 const lockedEvents=new Map((previous?.events??[]).filter(e=>e.awaitingComputed||e.closedByClock).map(e=>[e.id,e]));
 const outputEvents=observed.map(e=>{
  const before=lockedEvents.get(e.id);
  if(before?.closedByClock)return {...e,finished:true,closedByClock:true,endedAt:before.endedAt};
  return before?.awaitingComputed?{...e,finished:false,awaitingComputed:true}:e;
 });
 return {season:config.season,current:cur,at:capturedAt,scores,events:outputEvents,teams:Object.keys(teams.squads).length?teams:prevTeams??teams,...(!browser?{freshComputed}:{}),...(matchResults?{matchResults}:{}),...(profiles?{profiles}:{})};
}
export function validLeague(data,l){return !!data&&data.season===config.season&&Number.isInteger(data.current)&&data.current>=0&&data.current<=38&&Number.isFinite(Date.parse(data.at))&&Array.isArray(data.events)&&roster.every(p=>data.scores?.[p[l]]&&typeof data.scores[p[l]]==='object');}
export function canReplace(newer,older){return !older||(newer.current>=older.current&&Date.parse(newer.at)>=Date.parse(older.at)&&Object.entries(older.scores??{}).every(([id,weeks])=>Object.keys(weeks).every(g=>Number.isFinite(newer.scores[id]?.[g])))&&((newer.teams?.week??0)>(older.teams?.week??0)||Object.keys(older.teams?.squads??{}).every(id=>newer.teams?.squads?.[id])));}
