import {config,roster} from './engine.mjs';
const hosts={classic:'fantasy.premierleague.com',draft:'draft.premierleague.com'};
const finite=x=>x!=null&&x!==''&&Number.isFinite(+x)?+x:null;
export async function api(l,path,relay='',browser=false){
 const url=`https://${hosts[l]}/api/${path}`;
 async function json(u){const res=await fetch(u,{signal:AbortSignal.timeout(browser?12_000:32_000),...(browser?{}:{cache:'no-store'}),credentials:'omit',headers:{Accept:'application/json'}});if(!res.ok)throw Error(`HTTP ${res.status} (${path})`);return res.json();}
 if(browser){if(!relay)throw Error('No browser relay configured');return json(relay.replace('{url}',encodeURIComponent(url)));}
 try{return await json(url);}catch(error){if(relay)return json(relay.replace('{url}',encodeURIComponent(url)));if(error.message.startsWith('HTTP 4')&&!error.message.startsWith('HTTP 429'))throw error;await new Promise(r=>setTimeout(r,900));return json(url);}
}
export const picksPath=(l,id,g)=>`entry/${id}/event/${g}${l==='classic'?'/picks/':''}`;
export function makeTeams(l,b,members,picks,fixtures,current){
 const classic=l==='classic',events=classic?b.events:b.events.data;
 const next=classic?events.find(e=>e.is_next):events.find(e=>e.id===current+1);
 const clubById=Object.fromEntries((b.teams??[]).map(t=>[t.id,t]));
 const games=Array.isArray(fixtures)?fixtures.filter(x=>x.event===next?.id):[];
 const squads={},players={};const index=new Map(b.elements.map(e=>[e.id,e]));
 for(const p of roster){
  const raw=picks[p[l]], sel=raw?.picks;
  if(!Array.isArray(sel)||sel.length!==15||new Set(sel.map(x=>x.element)).size!==15||new Set(sel.map(x=>x.position)).size!==15||sel.some(x=>!index.has(x.element)||!Number.isInteger(x.position)||x.position<1||x.position>15))continue;
  squads[p.id]={name:members.find(r=>+(classic?r.entry:r.entry_id)===p[l])?.entry_name??'',picks:sel.map(x=>({id:x.element,pos:x.position,c:x.is_captain===true,v:x.is_vice_captain===true})).sort((a,b)=>a.pos-b.pos)};
  for(const {element:id} of sel){const x=index.get(id), club=clubById[x.team];players[id]={name:x.web_name,club:club?.name??'',role:x.element_type,ep:finite(x.ep_next),form:finite(x.form),ppg:finite(x.points_per_game),minutes:finite(x.minutes),chance:finite(x.chance_of_playing_next_round),status:x.status,fixtures:games.flatMap(f=>f.team_h===x.team?[{club:clubById[f.team_a]?.name??'',difficulty:f.team_h_difficulty,home:true}]:f.team_a===x.team?[{club:clubById[f.team_h]?.name??'',difficulty:f.team_a_difficulty,home:false}]:[])};}
 }
 return {week:current,next:next?.id??null,deadline:next?.deadline_time??null,fixtureData:games.length>0,squads,players};
}
export async function fetchLeague(l,relay=config.relay,{browser=false,previous=null}={}){
 const get=p=>api(l,p,relay,browser), classic=l==='classic';
 const [b,s]=await Promise.all([get(classic?'bootstrap-static/':'bootstrap-static'),get(classic?`leagues-classic/${config.classic}/standings/?page_standings=1`:`league/${config.draft}/details`)]);
 const events=classic?b.events:b.events?.data;
 const cur=classic?(events?.find(e=>e.is_current)?.id??0):(b.events?.current??0);
 if(!Array.isArray(events)||Date.parse(events[0]?.deadline_time)!==Date.parse(config.season)||+s.league?.id!==config[l]||!Number.isInteger(cur)||cur<0||cur>38)throw Error('Unexpected league or season');
 const members=classic?s.standings?.results:s.league_entries;
 if(!Array.isArray(members)||members.length!==roster.length||s.standings?.has_next||roster.some(p=>!members.some(r=>+(classic?r.entry:r.entry_id)===p[l])))throw Error('Roster has changed; update the entry mapping.');
 const scores={}, picks={};
 const fixtures=cur<38?api('classic','fixtures/',relay,browser).catch(()=>null):Promise.resolve(null);
 for(let i=0;i<roster.length;i+=3)await Promise.all(roster.slice(i,i+3).map(async p=>{
  const [h,raw]=await Promise.all([get(`entry/${p[l]}/history${classic?'/':''}`).catch(()=>null),cur?get(picksPath(l,p[l],cur)).catch(()=>null):null]);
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
 }));
 const teams=makeTeams(l,b,members,picks,await fixtures,cur), prevTeams=previous?.teams;
 if(prevTeams?.week===cur){
  for(const [id,squad] of Object.entries(prevTeams.squads))if(!teams.squads[id]){teams.squads[id]=squad;for(const x of squad.picks)teams.players[x.id]??=prevTeams.players[x.id];}
  if(!teams.fixtureData&&prevTeams.fixtureData&&teams.next===prevTeams.next){teams.fixtureData=true;for(const [id,x] of Object.entries(teams.players))x.fixtures=prevTeams.players[id]?.fixtures??[];if(Object.keys(teams.players).some(id=>!prevTeams.players[id]))teams.fixtureData=false;}
 }
 return {season:config.season,current:cur,at:new Date().toISOString(),scores,events:events.map(e=>({id:e.id,finished:e.finished===true&&(!classic||e.data_checked===true)})),teams:Object.keys(teams.squads).length?teams:prevTeams??teams};
}
export function validLeague(data,l){return !!data&&data.season===config.season&&Number.isInteger(data.current)&&data.current>=0&&data.current<=38&&Number.isFinite(Date.parse(data.at))&&Array.isArray(data.events)&&roster.every(p=>data.scores?.[p[l]]&&typeof data.scores[p[l]]==='object');}
export function canReplace(newer,older){return !older||(newer.current>=older.current&&Date.parse(newer.at)>=Date.parse(older.at)&&Object.entries(older.scores??{}).every(([id,weeks])=>Object.keys(weeks).every(g=>Number.isFinite(newer.scores[id]?.[g])))&&((newer.teams?.week??0)>(older.teams?.week??0)||Object.keys(older.teams?.squads??{}).every(id=>newer.teams?.squads?.[id])));}
