import {leagues,podium,roster,score} from './engine.mjs';
import {playerKey} from './player-matches.mjs';

const iranDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',calendar:'gregory'});
export const matchDay=time=>iranDay.format(time);

export function remainingFixtures(book,week,now){
 return listedFixtures(book,week).filter(f=>!f.started&&!f.finished&&(!Number.isFinite(f.time)||f.time>now));
}

function listedFixtures(book,week){
 const clubs=new Map();
 for(const [key,code] of Object.entries(book?.index??{})){
  const id=book.clubs?.[code];
  if(id!=null&&!clubs.has(String(id)))clubs.set(String(id),JSON.parse(key)[1]);
 }
 const games=new Map();
 for(const [club,rows] of Object.entries(book?.fixtures??{}))for(const f of rows){
  if(f.week!==week)continue;
  const time=Date.parse(f.at);
  const own=clubs.get(club), rival=f.rival;
  const game=games.get(f.id)??{id:f.id,time,at:f.at,started:!!f.started,finished:!!(f.finished||f.finished_provisional)};
  game.home??=f.home?own:rival;
  game.away??=f.home?rival:own;
  games.set(f.id,game);
 }
 return [...games.values()].filter(f=>f.home&&f.away).sort((a,b)=>(Number.isFinite(a.time)?a.time:Infinity)-(Number.isFinite(b.time)?b.time:Infinity)||a.id-b.id);
}

export function latestDeadlineWeek(src,now=Date.now()){
 return Math.max(0,...leagues.flatMap(l=>(src[l]?.events??[]).filter(e=>Date.parse(e.deadline)<=now).map(e=>e.id)));
}

export function fixtureClock(f,now){
 if(!f.started||f.finished)return null;
 if(f.minutes>0)return {minute:f.minutes};
 const elapsed=Math.floor((now-f.time)/60_000);
 if(!Number.isFinite(elapsed)||elapsed<0)return null;
 return {minute:Math.min(90,elapsed>=60?elapsed-15:Math.min(45,elapsed)),estimated:true};
}

// FPL lists totals by player, not individual goal incidents. Only link an
// assist when the score and the feed leave exactly one possible goal.
export function fixtureGoalDetails(f,side){
 const goals=[...(f.goals?.[side]??[]).map(player=>({player,own:false})),...(f.ownGoals?.[side]??[]).map(player=>({player,own:true}))];
 const assists=f.assists?.[side]??[];
 const recorded=goals.reduce((n,g)=>n+g.player.count,0);
 const score=f.score?.[side==='home'?0:1];
 const missing=Number.isSafeInteger(score)?Math.max(0,score-recorded):0;
 const linked=score===1&&recorded<=1&&assists.length===1&&assists[0].count===1?assists[0]:null;
 return {goals,missing,linked,unpaired:linked?[]:assists};
}

export function matchdayFixtures(book,week,active,fixtureData){
 const fresh=(fixtureData?.week===week?fixtureData.matchday:null)??[active.classic,active.draft].find(d=>d?.week===week&&d.matchday?.length)?.matchday;
 return fresh?fresh.map(f=>({...f,time:Date.parse(f.at)})).sort((a,b)=>a.time-b.time||a.id-b.id):listedFixtures(book,week);
}

export function liveMedalScenario(rows,owners,current,closed){
 const base=rows.map(r=>({...r,score:r.score-current*(owners.get(r.p.id)??0)}));
 const target=medalSwing(base,owners,Math.min(30,Math.max(12,current)));
 if(!target)return null;
 const needed=Math.max(0,target.points-current);
 if(closed&&needed>0)return null;
 if(!needed){
  const reached=medalSwing(base,owners,0,current);
  return reached?{...reached,points:target.points,current,needed}:null;
 }
 return {...target,current,needed};
}

function snapshotLineup(data,manager,league,week){
 const team=data?.teams;
 if(team?.week!==week)return null;
 const s=team.squads?.[manager.id];
 if(s?.picks?.length!==15)return null;
 const meta=s.liveClassic,subs=league==='classic'?(meta?.subs??[]).filter(x=>x.event===week):[];
 const inIds=new Set(subs.map(x=>x.element_in)),outIds=new Set(subs.map(x=>x.element_out));
 const cap=s.picks.find(x=>x.c);
 return s.picks.map(x=>{
  const active=meta?.chip==='bboost'||inIds.has(x.id)||(x.pos<=11&&!outIds.has(x.id));
  const captain=league==='classic'&&(cap&&outIds.has(cap.id)?x.v:x.c);
  return {id:x.id,multiplier:active?(captain?(meta?.chip==='3xc'?3:2):1):0};
 });
}

const strength=x=>{
 const form=x?.form, ppg=x?.ppg;
 const value=Number.isFinite(form)&&Number.isFinite(ppg)?.55*form+.45*ppg:form??ppg??2.6;
 return Math.min(9,Math.max(1,value));
};
const unavailable=x=>['i','u','s','n'].includes(x?.status)||x?.chance===0;
const medalValue=m=>m==null?0:3-m;

export function medalSwing(rows,owners,limit=12,exact=null){
 const before=podium(rows), prior=new Map(before.map(r=>[r.p.id,r]));
 const changesAt=points=>{
  const after=podium(rows.map(r=>({...r,score:r.score+points*(owners.get(r.p.id)??0)})));
  const changes=after.flatMap(r=>{
   const a=prior.get(r.p.id), gain=medalValue(r.medal)-medalValue(a.medal);
   if(!owners.has(r.p.id)||gain<=0)return [];
   const passed=after.filter(o=>o.p.id!==r.p.id&&prior.get(o.p.id).score>=a.score&&o.score<r.score&&prior.get(o.p.id).medal!=null);
   if(!passed.length)return []; // A tie alone is not an overtake.
   const displaced=passed.map(o=>({p:o.p,from:prior.get(o.p.id).medal,to:o.medal})).filter(o=>medalValue(o.from)>medalValue(o.to)).sort((a,b)=>a.from-b.from)[0];
   return [{p:r.p,from:a.medal,to:r.medal,gain,displaced}];
  }).sort((a,b)=>b.gain-a.gain||a.to-b.to);
  if(changes.length){
   const best=changes[0], same=changes.filter(c=>c.from===best.from&&c.to===best.to);
   return {...best,points,movers:same.map(c=>c.p)};
  }
  return null;
 };
 if(exact!=null)return changesAt(exact);
 for(let points=1;points<=limit;points++){
  const result=changesAt(points);
  if(result)return result;
 }
 return null;
}

export function watchScenarios(watch){
 const all=watch.flatMap(c=>c.scenarios.map(s=>({...s,player:c.player}))).sort((a,b)=>Number(b.needed!=null)-Number(a.needed!=null)||b.gain-a.gain||a.to-b.to||(a.needed??a.points)-(b.needed??b.points)||b.movers.length-a.movers.length);
 const players=new Set(), moves=new Set();
 return all.filter(s=>{
  const player=playerKey(s.player), move=`${s.league}:${s.to}:${s.movers.map(p=>p.id).sort()}`;
  if(players.has(player)||moves.has(move))return false;
  players.add(player);moves.add(move);return true;
 }).slice(0,4);
}

export function watchPlayers(fixtures,week,now,official,active,book){
 const upcoming=new Map(),today=new Map(),targetDay=matchDay(now);
 for(const f of fixtures)for(const club of [f.home,f.away]){
  if(!f.finished&&!f.started&&(f.time>now||!Number.isFinite(f.time)))upcoming.set(club,(upcoming.get(club)??0)+1);
  if(Number.isFinite(f.time)&&(matchDay(f.time)===targetDay||(f.started&&now>=f.time&&now-f.time<4*60*60_000))){
   const day=today.get(club)??{started:false,open:false,pending:false};
   day.started||=!!(f.started||f.finished);
   day.pending||=!f.started&&!f.finished&&f.time<=now;
   day.open||=!f.finished;
   today.set(club,day);
  }
 }
 if(!today.size)return [];
 const candidates=new Map();
 for(const league of leagues){
  const d=official[league],live=active[league],pool=d?.teams?.players??{};
  if(d?.events?.some(e=>e.id===week&&e.finished))continue;
  const useLive=live?.week===week&&roster.every(p=>live.teams?.[p.id]);
  const rows=roster.map(p=>({p,score:useLive?live.teams[p.id].score:score(official,league,p,week),lineup:useLive?live.teams[p.id].lineup:snapshotLineup(d,p,league,week)}));
  if(rows.some(r=>!Number.isFinite(r.score)||!Array.isArray(r.lineup)))continue;
  const picks=new Map();
  const projected=rows.map(r=>{
   let base=r.score;
   for(const pick of r.lineup){
    if(!(pick.multiplier>0))continue;
    const x=pool[pick.id], player=pick.name?pick:x;
    if(!player?.name||(!upcoming.has(player.club)&&!today.has(player.club)))continue;
    const stats=x?.name===player.name&&x.club===player.club?x:null;
    const expected=unavailable(stats)?0:strength(stats);
    base+=pick.multiplier*expected*(upcoming.get(player.club)??0);
    const day=today.get(player.club);
    if(!day||(day.started&&!useLive)||(!day.started&&day.pending))continue;
    const key=playerKey(player), code=player.photo??book?.index?.[key]??null;
    const identity=code!=null?`code:${code}`:key;
    const item=picks.get(identity)??{player,owners:new Map(),expected,key:identity,day,live:day.started&&Number.isSafeInteger(pick.points)?pick:null};
    item.owners.set(r.p.id,pick.multiplier);
    picks.set(identity,item);
   }
   return {p:r.p,score:base};
  });
  const before=new Map(podium(projected).map(r=>[r.p.id,medalValue(r.medal)]));
  for(const [key,item] of picks){
   const {player,owners,expected,day,live:status}=item;
   const entry=candidates.get(key)??{player,owners:[],chances:[],scenarios:[],status:null};
   const gainByOwner=new Map();
   if(status){
    const closed=!day.open||!!status.matchExit;
    entry.status={points:status.points,minutes:status.minutes,exit:status.matchExit,finished:!day.open};
    const scenario=liveMedalScenario(rows,owners,status.points,closed);
    if(scenario){
     entry.scenarios.push({...scenario,league});
     const impact=scenario.gain*10+expected+(scenario.needed===0?3:0);
     for(const p of scenario.movers){
      gainByOwner.set(p.id,impact);
      entry.chances.push({p,league,multiplier:owners.get(p.id),medal:scenario.to,from:scenario.from,impact});
     }
    }
   }else if(!day.started&&expected>0&&(expected>=3.5||[...owners.values()].some(n=>n>1))){
    const scenario=medalSwing(rows,owners);
    if(scenario)entry.scenarios.push({...scenario,league});
    // One strong performance today. A shared asset moves every owning team together.
    const swing=Math.max(4,10-expected);
    const after=podium(projected.map(r=>({...r,score:r.score+swing*(owners.get(r.p.id)??0)})));
    for(const row of after){
     const multiplier=owners.get(row.p.id), gain=medalValue(row.medal)-before.get(row.p.id);
     if(multiplier&&gain>0){
      const impact=gain*10+multiplier*2+expected;
      gainByOwner.set(row.p.id,impact);
      entry.chances.push({p:row.p,league,multiplier,medal:row.medal,from:before.get(row.p.id),impact});
     }
    }
   }
   for(const p of roster)if(owners.has(p.id))entry.owners.push({p,league,multiplier:owners.get(p.id),impact:gainByOwner.get(p.id)??0});
   candidates.set(key,entry);
  }
 }
 return [...candidates.values()].filter(c=>c.chances.length).map(c=>({...c,reason:c.chances.sort((a,b)=>b.impact-a.impact)[0],owners:c.owners.sort((a,b)=>b.impact-a.impact||b.multiplier-a.multiplier)})).sort((a,b)=>b.reason.impact-a.reason.impact||b.chances.length-a.chances.length||a.player.name.localeCompare(b.player.name)).slice(0,5);
}
