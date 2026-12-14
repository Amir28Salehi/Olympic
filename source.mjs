import {config,roster} from './engine.mjs';
const hosts={classic:'fantasy.premierleague.com',draft:'draft.premierleague.com'};
async function api(l,path,relay){
 const url=`https://${hosts[l]}/api/${path}`;
 async function json(u){const res=await fetch(u,{signal:AbortSignal.timeout(8500),cache:'no-store',credentials:'omit',headers:{Accept:'application/json'}});if(!res.ok)throw Error(`HTTP ${res.status}`);return res.json();}
 if(relay){try{return await json(relay.replace('{url}',encodeURIComponent(url)));}catch{}}
 return json(url);
}
export async function fetchLeague(l,relay=config.relay){
 const get=p=>api(l,p,relay), classic=l==='classic';
 const [b,s]=await Promise.all([get(classic?'bootstrap-static/':'bootstrap-static'),get(classic?`leagues-classic/${config.classic}/standings/?page_standings=1`:`league/${config.draft}/details`)]);
 const events=classic?b.events:b.events?.data;
 const cur=classic?(events?.find(e=>e.is_current)?.id??0):(b.events?.current??0);
 if(!Array.isArray(events)||events[0]?.deadline_time!==config.season||+s.league?.id!==config[l]||!Number.isInteger(cur)||cur<0||cur>38)throw Error('Unexpected league or season');
 const members=classic?s.standings?.results:s.league_entries;
 if(!Array.isArray(members)||members.length!==roster.length||s.standings?.has_next||roster.some(p=>!members.some(r=>+(classic?r.entry:r.entry_id)===p[l])))throw Error('Roster has changed; update the entry mapping.');
 const scores={};
 for(let i=0;i<roster.length;i+=4)await Promise.all(roster.slice(i,i+4).map(async p=>{
  const h=await get(`entry/${p[l]}/history${classic?'/':''}`), rows=classic?h.current:h.history;
  if(!Array.isArray(rows))throw Error('History unavailable');
  scores[p[l]]=Object.fromEntries(rows.filter(r=>Number.isInteger(r.event)&&r.event>0&&r.event<=cur&&Number.isFinite(r.points)).map(r=>[r.event,r.points-(classic?(r.event_transfers_cost??0):0)]));
 }));
 return {season:config.season,current:cur,at:new Date().toISOString(),scores,events:events.map(e=>({id:e.id,finished:e.finished===true&&(!classic||e.data_checked===true)}))};
}
export function validLeague(data,l){return !!data&&data.season===config.season&&Number.isInteger(data.current)&&data.current>=0&&data.current<=38&&Number.isFinite(Date.parse(data.at))&&Array.isArray(data.events)&&roster.every(p=>data.scores?.[p[l]]&&typeof data.scores[p[l]]==='object');}
export function coverage(data){return Object.values(data?.scores??{}).reduce((a,r)=>a+Object.keys(r).length,0);}
export function canReplace(newer,older){return !older||(newer.current>=older.current&&coverage(newer)>=coverage(older)&&Date.parse(newer.at)>=Date.parse(older.at));}
