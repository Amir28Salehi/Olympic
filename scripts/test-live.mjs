import assert from 'node:assert/strict';
import {config,roster} from '../engine.mjs';
import {scoreLiveTeam} from '../cloudflare/live-score.mjs';
import {getLive} from '../cloudflare/live.mjs';
import {liveLeague,liveMatchday,readLive,retainCompleteLive} from '../live-client.mjs';
import {fixtureClock,fixtureGoalDetails,fixtureGoalTimeline,observeFixtureScore,latestDeadlineWeek} from '../matchday.mjs';
import {playerPhotoCode} from '../source.mjs';
import {liveSnapshot,medalOutlook} from '../live-insights.mjs';
import {evaluate} from '../chip-service/rules.mjs';
import worker from '../cloudflare/worker.mjs';
const g=16, now=Date.parse('2026-12-19T16:00:00Z');
const roles=[1,2,2,2,3,3,3,3,4,4,4,1,4,2,3];
const elements=roles.map((role,i)=>({id:i+1,element_type:role,team:i===1?2:1,web_name:`Player ${i+1}`}));
const players=Object.fromEntries(elements.map(e=>[e.id,{name:e.web_name,role:e.element_type,clubId:e.team,club:'Club'}]));
const picks=elements.map(e=>({element:e.id,position:e.id,is_captain:e.id===2,is_vice_captain:e.id===5}));
const raw={picks,active_chip:null,entry_history:{event:g,event_transfers_cost:4}};
const totals=elements.map(e=>({id:e.id,stats:{total_points:e.id===2?0:2,minutes:e.id===2?0:90}}));
const classic={elements:totals}, draft={elements:Object.fromEntries(totals.map(e=>[e.id,{stats:e.stats}]))};
const fixture={id:10,event:g,team_h:1,team_a:2,started:true,kickoff_time:'2026-12-19T15:00:00Z'};
const done={...fixture,finished_provisional:true};
const exit={...fixture,substitutions:[{element_out:1}]};
assert.equal(scoreLiveTeam('classic',raw,players,classic,[exit],g).lineup[0].matchExit,'substituted');
assert.equal(scoreLiveTeam('classic',raw,players,classic,[exit,{...fixture,started:false}],g).lineup[0].matchExit,null);
assert.equal(scoreLiveTeam('classic',raw,players,classic,[fixture],g).lineup[0].matchExit,null);
assert.equal(scoreLiveTeam('classic',raw,players,classic,[fixture],g).score,16); // Captain's match is still open.
const team=scoreLiveTeam('classic',raw,players,classic,[done],g);
assert.equal(team.score,20);
assert.equal(team.lineup[12].multiplier,0); // Can't sacrifice a third defender for a forward.
assert.equal(team.lineup[13].multiplier,1);
assert.equal(team.lineup[4].multiplier,2);
assert.equal(team.chip,undefined);
assert.equal(scoreLiveTeam('classic',{...raw,active_chip:'3xc'},players,classic,[done],g).chip,'3xc');
assert.equal(scoreLiveTeam('classic',{...raw,active_chip:'3xc'},players,classic,[done],g).score,22);
assert.equal(scoreLiveTeam('classic',{...raw,active_chip:'bboost'},players,classic,[done],g).score,26);
assert.equal(scoreLiveTeam('classic',raw,players,classic,[done,{...fixture,team_h:3}],g).score,16); // double GW
assert.equal(scoreLiveTeam('draft',{picks},players,draft,[done],g).score,22);
assert.equal(scoreLiveTeam('classic',{...raw,entry_history:{}},players,classic,[fixture],g),null);
assert.equal(scoreLiveTeam('draft',{picks},players,{elements:{}},[fixture],g),null);
assert.equal(scoreLiveTeam('draft',{picks,subs:[{event:g,element_in:14,element_out:2}]},players,draft,[done],g).score,22);
// One fixture per club lets us exercise eligibility independently of minutes.
function draftSubs({four=false,missing=[],pending=[],cards=[],double=[]}={}){
 const pool=Object.fromEntries(elements.map(e=>[e.id,{...players[e.id],clubId:e.id,role:four?(e.id===11?2:e.id===14?4:e.element_type):e.element_type}]));
 const fixtures=elements.map(({id})=>({event:g,team_h:id,team_a:100,started:!pending.includes(id),finished_provisional:!pending.includes(id)}));
 for(const id of double)fixtures.push({event:g,team_h:id,team_a:100,started:false,finished_provisional:false});
 const elementsLive=Object.fromEntries(elements.map(({id})=>[id,{stats:{total_points:missing.includes(id)?(cards.includes(id)?-1:0):id,minutes:missing.includes(id)?0:90,yellow_cards:cards.includes(id)?1:0}}]));
 return scoreLiveTeam('draft',{picks},pool,{elements:elementsLive},fixtures,g);
}
const inFor=(t,id)=>t.lineup.find(row=>row.subFor===id);
const three=draftSubs({missing:[2]});
assert.equal(inFor(three,2).id,14); // Three defenders: skip the first outfield sub (forward).
assert.equal(inFor(three,2).effectivePos,2);
assert.equal(three.lineup[1].effectivePos,14);
assert.equal(three.lineup[1].multiplier,0);
assert.equal(three.score,78);
const four=draftSubs({four:true,missing:[2]});
assert.equal(inFor(four,2).id,13); // Four defenders: the first outfield sub can play.
assert.equal(four.score,77);
assert.equal(inFor(draftSubs({missing:[1]}),1).id,12);
assert.equal(inFor(draftSubs({missing:[1,12]}),1),undefined);
const multiple=draftSubs({missing:[2,9]});
assert.deepEqual([inFor(multiple,2).id,inFor(multiple,9).id],[14,13]);
assert.equal(inFor(draftSubs({missing:[2],double:[2]}),2),undefined);
assert.equal(inFor(draftSubs({missing:[2,13],pending:[13],four:true}),2).id,14);
assert.equal(inFor(draftSubs({missing:[2],four:true,cards:[2]}),2),undefined);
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
assert.deepEqual(d.leagues.classic.matchday,[{id:10,league:'classic',at:fixture.kickoff_time,home:'Club 1',away:'Club 2',started:true,finished:false}]);
const firstCalls=calls;assert.deepEqual(await get(40_000),d);assert.equal(calls,firstCalls);
const check=fetcher=>getLive(req,{cache:null,fetcher,now:()=>now});
const enriched={...fixture,team_h_score:2,team_a_score:1,minutes:64,stats:[
 {identifier:'goals_scored',h:[{element:1,value:1}],a:[{element:2,value:1}]},
 {identifier:'assists',h:[{element:5,value:1}],a:[]},
 {identifier:'yellow_cards',h:[{element:3,value:1}],a:[]},
 {identifier:'red_cards',h:[],a:[{element:2,value:1}]},
 {identifier:'own_goals',h:[],a:[{element:16,value:1}]}
]};
const fixtureOnly=await check(async (url,opts)=>{
 if(url.includes('/entry'))return new Response(null,{status:404});
 if(url.includes('/api/fixtures'))return Response.json([enriched]);
 if(url.includes('fantasy.premierleague.com')&&url.includes('bootstrap-static')){
  const b=await (await fetcher(url,opts)).json();
  return Response.json({...b,elements:[...b.elements,{id:16,web_name:'Not owned',code:123456,element_type:2,team:2}]});
 }
 if(url.includes('fantasy.premierleague.com')&&url.includes('/live'))return Response.json({elements:[...totals,{id:16,stats:{total_points:-2,minutes:64}}]});
 return fetcher(url,opts);
});
assert.equal(fixtureOnly.leagues.classic.state,'unavailable');
assert.equal(liveLeague(fixtureOnly,{},'classic',now),null);
const game=liveMatchday(fixtureOnly,g,now).matchday[0];
assert.deepEqual(game.score,[2,1]);
assert.equal(game.goals.home[0].id,1);
assert.deepEqual(game.ownGoals,{home:[{id:16,name:'Not owned',count:1,club:'Club 2',role:2,photo:'123456',points:-2,minutes:64}],away:[]});
assert.equal(game.assists.home[0].id,5);
assert.equal(game.yellowCards.home[0].id,3);
assert.equal(game.redCards.away[0].id,2);
const homeGoals=fixtureGoalDetails(game,'home');
assert.equal(homeGoals.missing,0);
assert.deepEqual(homeGoals.goals.map(row=>row.own),[false,true]);
assert.equal(homeGoals.linked,null); // do not guess which of the two goals the assist belongs to
assert.deepEqual(homeGoals.unpaired,game.assists.home);
assert.equal(fixtureGoalDetails({...game,ownGoals:undefined},'home').missing,1);
assert.equal(fixtureGoalDetails({...game,ownGoals:undefined,score:[1,1]},'home').linked.id,5);
assert.equal(fixtureGoalDetails({...game,goals:undefined,score:[1,1]},'home').linked.id,5); // assist linked to sole own goal
const incident=(id,count=1)=>({id,name:`Timeline ${id}`,count});
const first={league:'classic',score:[1,0],goals:{home:[incident(1)]},assists:{home:[incident(5)]}};
const second={...first,score:[2,0],ownGoals:{home:[incident(16)]},assists:{home:[incident(5),incident(6)]}};
const third={...second,score:[2,1],goals:{...second.goals,away:[incident(2)]},assists:{...second.assists,away:[incident(17)]}};
const history=observeFixtureScore(observeFixtureScore([],first),second);
const sequence=fixtureGoalTimeline(third,history);
assert.deepEqual(sequence.rows.map(r=>[r.side,r.score,r.player.id,r.assist?.id,r.own]),[
 ['home',[1,0],1,5,false],['home',[2,0],16,6,true],['away',[2,1],2,17,false]
]);
assert.deepEqual(sequence.unpaired,[]);
assert.deepEqual(fixtureGoalTimeline(third).rows.map(r=>r.score),[null,null,null]); // no observed chronology after late entry
assert.deepEqual(fixtureGoalTimeline(second,[{...first,assists:undefined}]).unpaired.map(r=>r.player.id),[5,6]); // no invented assignment after a late update
assert.deepEqual(fixtureGoalTimeline({...first,score:[2,0],goals:{home:[incident(1,2)]},assists:undefined}).rows.map(r=>r.score),[[1,0],[2,0]]);
assert.deepEqual(fixtureGoalTimeline({...first,score:[2,0],goals:undefined,assists:undefined}).rows.map(r=>r.score),[[1,0],[2,0]]);
assert.equal(fixtureGoalTimeline({...first,assists:undefined},[first]).rows[0].assist,null); // same-score correction replaces the old snapshot
assert.deepEqual(fixtureGoalTimeline(first,history).rows.map(r=>r.score),[[1,0]]); // VAR/reversal
assert.deepEqual(fixtureClock(game,now),{minute:64});
assert.deepEqual(fixtureClock({...game,minutes:undefined,time:Date.parse(game.at)},now),{minute:45,estimated:true});
assert.equal(liveMatchday(fixtureOnly,g+1,now),null);
assert.equal(liveMatchday(fixtureOnly,g,now+156_000),null);
assert.equal(latestDeadlineWeek({classic:{events:[{id:g,deadline:game.at},{id:g+1,deadline:'2026-12-26T11:00:00Z'}]}},now),g);
const redirect=location=>new Response(null,{status:302,headers:{Location:location}});
const moved=await check((url,opts)=>{
 assert.equal(opts.redirect,'manual');
 return url.includes('bootstrap-static')&&!url.includes('?')?redirect('?v=1'):fetcher(url);
});
assert.equal(moved.leagues.classic.state,'live');
assert.equal(Object.keys(moved.leagues.draft.teams).length,roster.length);
const attempted=new Set();
const recovered=await check(url=>{
 if(url.includes('draft.premierleague.com/api/entry/')&&!attempted.has(url)){attempted.add(url);throw new Error('Network connection lost.');}
 return fetcher(url);
});
assert.equal(attempted.size,roster.length);
assert.equal(Object.keys(recovered.leagues.draft.teams).length,roster.length);
assert.equal(recovered.leagues.draft.diagnostic,undefined);
const missing=new Set(roster.slice(4).map(p=>p.draft));
const officialDraft={season:config.season,current:g,teams:{week:g,squads:Object.fromEntries(roster.map(p=>[p.id,{picks:picks.map(x=>({id:x.element,pos:x.position}))}]))}};
let snapshotRequests=0;
const withSnapshot=async(url,week)=>{
 const u=new URL(url);
 if(u.hostname==='amir28salehi.github.io'){
  assert.equal(u.pathname,'/Olympic/data/results.json');snapshotRequests++;
  return Response.json({draft:{...officialDraft,teams:{...officialDraft.teams,week}}});
 }
 if(u.hostname==='draft.premierleague.com'&&missing.has(Number(u.pathname.match(/^\/api\/entry\/(\d+)\//)?.[1])))throw Error('fetch failed');
 return fetcher(url);
};
const saved=await check(url=>withSnapshot(url,g));
assert.equal(snapshotRequests,1);
assert.equal(saved.leagues.draft.snapshotTeams,5);
assert.equal(saved.leagues.draft.diagnostic,undefined);
assert.equal(Object.keys(saved.leagues.draft.teams).length,roster.length);
assert.equal(saved.leagues.draft.teams[roster[4].id].score,scoreLiveTeam('draft',{picks},players,draft,[fixture],g).score);
assert.equal(saved.leagues.classic.snapshotTeams,undefined);
const stale=await check(url=>withSnapshot(url,g-1));
assert.equal(snapshotRequests,2);
assert.equal(Object.keys(stale.leagues.draft.teams).length,4);
assert.equal(stale.leagues.draft.diagnostic.issues.fetch_failed,5);
const picked=officialDraft.teams.squads[roster[0].id];
const classicBackup={...officialDraft,teams:{week:g,squads:{[roster[0].id]:{picks:picked.picks.map((p,i)=>({...p,c:i===1,v:i===4})),liveClassic:{hit:4,chip:null,subs:[]}}}}};
const classicSaved=await check(url=>{
 if(url.startsWith('https://amir28salehi.github.io/'))return Response.json({classic:classicBackup});
 if(url.includes(`fantasy.premierleague.com/api/entry/${roster[0].classic}/`))throw Error('fetch failed');
 return fetcher(url);
});
assert.equal(classicSaved.leagues.classic.snapshotTeams,1);
assert.equal(Object.keys(classicSaved.leagues.classic.teams).length,9);
assert.equal(classicSaved.leagues.classic.teams[roster[0].id].score,16);
assert.equal(playerPhotoCode({code:118748}),'118748');
assert.equal(playerPhotoCode({photo:'118748.png'}),'118748');
assert.equal(playerPhotoCode({code:'../photo'}),null);
const retained=retainCompleteLive(d,stale,{},now+60_000);
assert.equal(Object.keys(retained.leagues.draft.teams).length,9);
assert.equal(Object.keys(retainCompleteLive(d,{...stale,leagues:{...stale.leagues,draft:{...stale.leagues.draft,at:new Date(now+156_000).toISOString()}}},{},now+156_000).leagues.draft.teams).length,4);
assert.equal(retainCompleteLive(d,null,{classic:{events:[{id:g,finished:true}]},draft:{events:[{id:g,finished:true}]}},now),null);
const ids=roster.map(p=>p.id);
const snapshot=liveSnapshot(d.leagues,g);
const duel=evaluate({gw:g,player:ids[0],type:'D',opponent:ids[1]},snapshot);
assert.equal(duel.verdict,'draw');assert.equal(duel.ready,false);
assert.equal(evaluate({gw:g,player:ids[0],type:'D',opponent:ids[1]},liveSnapshot({classic:d.leagues.classic},g)).verdict,'waiting');
assert.deepEqual(liveSnapshot(d.leagues,g+1),{});
const outlook=medalOutlook(d.leagues.draft,null,80);
assert.equal(outlook.length,roster.length);assert.deepEqual(outlook,medalOutlook(d.leagues.draft,null,80));
assert.ok(outlook.every(x=>x.any>=0&&x.any<=100));
assert.equal(medalOutlook({...d.leagues.draft,teams:{[ids[0]]:d.leagues.draft.teams[ids[0]]}},null),null);
assert.ok(team.lineup.every(x=>x.remaining===0));
let redirectsSeen=0;
const blocked=await check(()=>{redirectsSeen++;return redirect('https://elsewhere.example/api/bootstrap-static/');});
assert.deepEqual(blocked.leagues.draft.diagnostic,{stage:'week',code:'redirect_outside_fpl_api'});
assert.equal(redirectsSeen,2); // One official request per league; neither external target was contacted.
const looping=await check(()=>redirect('/api/bootstrap-static/'));
assert.equal(looping.leagues.draft.diagnostic.code,'redirect_limit');
const network=await check(()=>{throw new Error('Network connection lost.');});
assert.equal(network.leagues.draft.diagnostic.code,'connection_error');
const timed=await check(()=>{throw new DOMException('Timed out','TimeoutError');});
assert.equal(timed.leagues.draft.diagnostic.code,'timeout');
const ff=globalThis.fetch;
try{
 globalThis.fetch=function(...args){assert.equal(this,globalThis);return fetcher(...args);};
 assert.equal((await getLive(req,{cache:null,now:()=>now})).leagues.draft.state,'live');
}finally{globalThis.fetch=ff;}
const callsBeforeFallback=calls;
missDraft=true;const fallback=await get(54_000);assert.equal(fallback.leagues.draft.state,'unavailable');assert.deepEqual(fallback.leagues.draft.diagnostic,{stage:'player_points',code:'http_503'});assert.equal(fallback.leagues.classic.state,'live');
assert.equal(calls-callsBeforeFallback,3); // Only two live requests and classic fixtures, no repeated bootstrap or picks.
assert.ok(liveLeague(d,{current:g-1},'draft',now));assert.equal(liveLeague(d,{current:g,events:[{id:g,finished:true}]},'draft',now),null);
assert.equal(liveLeague(d,{current:g+1},'draft',now),null);assert.equal(liveLeague(d,{},'draft',now+200_000),null);
assert.equal(liveLeague(fallback,{},'draft',now),null);
assert.equal(await readLive('https://example.test',()=>{throw Error('Cloudflare unreachable');}),null);
assert.equal(await readLive('https://example.test',()=>new Response(null,{status:503})),null);
assert.equal((await worker.fetch(new Request('https://test.example/live',{method:'POST'}),{})).status,405);
assert.equal((await worker.fetch(new Request('https://test.example/live',{method:'OPTIONS',headers:{Origin:'https://amir28salehi.github.io'}}),{})).headers.get('Access-Control-Allow-Origin'),'https://amir28salehi.github.io');
console.log('OK: Draft/Classic provisional points, bench, captain, cache, finalization guard, fallback and CORS');
