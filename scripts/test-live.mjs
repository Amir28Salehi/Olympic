import assert from 'node:assert/strict';
import {config,roster} from '../engine.mjs';
import {scoreLiveTeam} from '../cloudflare/live-score.mjs';
import {getLive} from '../cloudflare/live.mjs';
import {liveLeague,readLive} from '../live-client.mjs';
import worker from '../cloudflare/worker.mjs';
const g=16, now=Date.parse('2026-12-19T16:00:00Z');
const roles=[1,2,2,2,3,3,3,3,4,4,4,1,4,2,3];
const elements=roles.map((role,i)=>({id:i+1,element_type:role,team:i===1?2:1,web_name:`Player ${i+1}`}));
const players=Object.fromEntries(elements.map(e=>[e.id,{name:e.web_name,role:e.element_type,clubId:e.team,club:'Club'}]));
const picks=elements.map(e=>({element:e.id,position:e.id,is_captain:e.id===2,is_vice_captain:e.id===5}));
const raw={picks,entry_history:{event:g,event_transfers_cost:4}};
const totals=elements.map(e=>({id:e.id,stats:{total_points:e.id===2?0:2,minutes:e.id===2?0:90}}));
const classic={elements:totals}, draft={elements:Object.fromEntries(totals.map(e=>[e.id,{stats:e.stats}]))};
const fixture={event:g,team_h:1,team_a:2,started:true};
const done={...fixture,finished_provisional:true};
assert.equal(scoreLiveTeam('classic',raw,players,classic,[fixture],g).score,16); // Captain's match is still open.
const team=scoreLiveTeam('classic',raw,players,classic,[done],g);
assert.equal(team.score,20);
assert.equal(team.lineup[12].multiplier,0); // Can't sacrifice a third defender for a forward.
assert.equal(team.lineup[13].multiplier,1);
assert.equal(team.lineup[4].multiplier,2);
assert.equal(scoreLiveTeam('classic',{...raw,active_chip:'3xc'},players,classic,[done],g).score,22);
assert.equal(scoreLiveTeam('classic',{...raw,active_chip:'bboost'},players,classic,[done],g).score,26);
assert.equal(scoreLiveTeam('classic',raw,players,classic,[done,{...fixture,team_h:3}],g).score,16); // double GW
assert.equal(scoreLiveTeam('draft',{picks},players,draft,[done],g).score,22);
assert.equal(scoreLiveTeam('classic',{...raw,entry_history:{}},players,classic,[fixture],g),null);
assert.equal(scoreLiveTeam('draft',{picks},players,{elements:{}},[fixture],g),null);
assert.equal(scoreLiveTeam('draft',{picks,subs:[{event:g,element_in:14,element_out:2}]},players,draft,[done],g).score,22);
const events=[{id:1,deadline_time:config.season},{id:g,is_current:true,deadline_time:'2026-12-19T11:00:00Z'}];
const teams=[{id:1,name:'Club 1'},{id:2,name:'Club 2'}];
const store=new Map();let calls=0,missDraft=false;
const cache={match:k=>store.get(k.url)?.clone(),put:(k,v)=>store.set(k.url,v.clone())};
const fetcher=async str=>{
 calls++;const u=new URL(str),isClassic=u.hostname.startsWith('fantasy');let out;
 if(u.pathname.includes('bootstrap-static'))out={elements,teams,events:isClassic?events:{data:events,current:g}};
 else if(u.pathname.includes('/entry'))out=raw;
 else if(u.pathname.startsWith('/api/fixtures'))out=[fixture];
 else if(u.pathname.includes('/live')){if(missDraft&&!isClassic)return new Response(null,{status:503});out=isClassic?classic:{...draft,fixtures:[fixture]};}
 return Response.json(out);
};
const req=new Request('https://test.example/live');
const get=(ms=0)=>getLive(req,{cache,fetcher,now:()=>now+ms});
const d=await get();assert.equal(Object.keys(d.leagues.draft.teams).length,roster.length);assert.equal(d.leagues.classic.week,g);
const firstCalls=calls;assert.deepEqual(await get(40_000),d);assert.equal(calls,firstCalls);
missDraft=true;const fallback=await get(54_000);assert.equal(fallback.leagues.draft.state,'unavailable');assert.equal(fallback.leagues.classic.state,'live');
assert.equal(calls-firstCalls,3); // Only two live requests and classic fixtures, no repeated bootstrap or picks.
assert.ok(liveLeague(d,{current:g-1},'draft',now));assert.equal(liveLeague(d,{current:g,events:[{id:g,finished:true}]},'draft',now),null);
assert.equal(liveLeague(d,{current:g+1},'draft',now),null);assert.equal(liveLeague(d,{},'draft',now+200_000),null);
assert.equal(liveLeague(fallback,{},'draft',now),null);
assert.equal(await readLive('https://example.test',()=>{throw Error('Cloudflare unreachable');}),null);
assert.equal(await readLive('https://example.test',()=>new Response(null,{status:503})),null);
assert.equal((await worker.fetch(new Request('https://test.example/live',{method:'POST'}),{})).status,405);
assert.equal((await worker.fetch(new Request('https://test.example/live',{method:'OPTIONS',headers:{Origin:'https://amir28salehi.github.io'}}),{})).headers.get('Access-Control-Allow-Origin'),'https://amir28salehi.github.io');
console.log('OK: Draft/Classic provisional points, bench, captain, cache, finalization guard, fallback and CORS');
