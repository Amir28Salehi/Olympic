export function fixtureSummary(f,clubNames,players,points,league){
 const stats=Object.fromEntries((Array.isArray(f.stats)?f.stats:[]).map(s=>[s.identifier,s]));
 const events=Object.fromEntries([['goals','goals_scored'],['assists','assists'],['ownGoals','own_goals'],['yellowCards','yellow_cards'],['redCards','red_cards']].flatMap(([key,id])=>{
  const stat=stats[id];
  if(!Array.isArray(stat?.h)||!Array.isArray(stat?.a))return [];
  const sides={home:[],away:[]};
  for(const [side,rows] of [['home',stat.h],['away',stat.a]])for(const e of rows){
   if(!Number.isSafeInteger(e?.element)||e.element<=0||!Number.isSafeInteger(e.value)||e.value<=0)continue;
   const p=players[e.element], live=points[e.element];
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
export function fixtureCards(f){
 return ['home','away'].flatMap(side=>['yellowCards','redCards'].flatMap(key=>(f[key]?.[side]??[]).map(player=>({side,player,red:key==='redCards'}))));
}
