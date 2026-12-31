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

const goalSides=['home','away'];
const validScore=s=>Array.isArray(s)&&s.length===2&&s.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=50);
const sameScore=(a,b)=>a[0]===b[0]&&a[1]===b[1];
const countGoals=rows=>rows.reduce((n,row)=>n+row.count,0);
const incidentKey=x=>x.id??x.name;
function eventDelta(before=[],after=[]){
 const prior=new Map(before.map(x=>[incidentKey(x),x.count]));
 const added=[];
 for(const x of after){
  const key=incidentKey(x), diff=x.count-(prior.get(key)??0);prior.delete(key);
  if(diff<0)return null;
  if(diff>0)added.push({...x,count:diff});
 }
 return prior.size?null:added;
}

// Keep one aggregate snapshot per observed score. A correction discards the
// inferred sequence so that a VAR reversal cannot leave a phantom goal.
export function observeFixtureScore(history=[],fixture){
 if(!validScore(fixture.score))return history;
 const last=history.at(-1), score=fixture.score;
 if(!last||last.league!==fixture.league||score.some((n,i)=>n<last.score[i]))return [fixture];
 return sameScore(last.score,score)?[...history.slice(0,-1),fixture]:[...history,fixture];
}

function goalSegment(before,after){
 const sides=goalSides.map((side,i)=>{
  const increment=after.score[i]-before.score[i];
  const get=(f,key)=>f[key]?.[side]??[];
  const goals=eventDelta(get(before,'goals'),get(after,'goals'));
  const own=eventDelta(get(before,'ownGoals'),get(after,'ownGoals'));
  const assists=eventDelta(get(before,'assists'),get(after,'assists'));
  const priorGoals=countGoals(get(before,'goals'))+countGoals(get(before,'ownGoals'));
  if(!goals||!own||!assists||countGoals(goals)+countGoals(own)>increment||countGoals(assists)>increment||increment>0&&priorGoals!==before.score[i])return null;
  const named=[...goals.map(player=>({player,own:false})),...own.map(player=>({player,own:true}))];
  const missing=increment-countGoals(goals)-countGoals(own);
  const group=[...named,...(missing?[{player:null,missing}]:[])];
  // Even a single new assist may be for an earlier goal whose details arrived late.
  const uniformAssist=assists.length===1&&countGoals(assists)===increment&&countGoals(get(before,'assists'))===before.score[i]?assists[0]:null;
  const linked=uniformAssist&&increment===1?uniformAssist:null;
  const everyGoalAssisted=uniformAssist&&increment>1?uniformAssist:null;
  return {side,i,increment,group,linked,everyGoalAssisted,unpaired:uniformAssist?[]:assists};
 });
 if(sides.some(s=>!s))return null;
 const scoring=sides.filter(s=>s.increment>0);
 const rows=scoring.flatMap(({side,i,increment,group,linked,everyGoalAssisted})=>{
  let step=before.score[i];
  const ordered=scoring.length===1&&group.length===1;
  const range=ordered?null:scoring.length===1?[before.score.map((n,j)=>j===i?n+1:n),after.score]:[before.score,after.score];
  return group.flatMap(row=>Array.from({length:row.player?.count??row.missing??1},()=>{
   const score=ordered?before.score.map((n,j)=>j===i?++step:n):null;
   return {side,score,...(range?{range}:{}),player:row.player?{...row.player,count:1}:null,own:row.own,assist:linked??(everyGoalAssisted?{...everyGoalAssisted,count:1}:null)};
  }));
 });
 return {rows,unpaired:sides.flatMap(({side,unpaired})=>unpaired.map(player=>({side,player})))};
}

export function fixtureGoalTimeline(f,history=[]){
 const zero={score:[0,0]};
 const observations=observeFixtureScore(history,f);
 const interval=validScore(f.score)?[[0,0],f.score]:null;
 if(observations.length){
  const parts=observations.map((end,i)=>goalSegment(observations[i-1]??zero,end));
  if(parts.every(Boolean))return {rows:parts.flatMap(p=>p.rows),unpaired:parts.flatMap(p=>p.unpaired)};
  const aggregate=goalSegment(zero,observations.at(-1));
  if(aggregate)return aggregate;
 }
 // Inconsistent or missing score: keep the events visible without numbering them.
 const rows=[], unpaired=[];
 for(const side of goalSides){
  const details=fixtureGoalDetails(f,side);
  for(const g of details.goals)rows.push({side,...g,range:interval});
  for(let i=0;i<Math.min(details.missing,50);i++)rows.push({side,player:null});
  if(details.linked&&details.missing+details.goals.length===1)rows.find(r=>r.side===side).assist=details.linked;
  else if(details.linked)unpaired.push({side,player:details.linked});
  unpaired.push(...details.unpaired.map(player=>({side,player})));
 }
 return {rows,unpaired};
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
