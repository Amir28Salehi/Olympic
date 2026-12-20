// Match-level FPL points and official fixture metadata, keyed by a name/club/role tuple
// for older snapshots and by the persistent Premier League player code otherwise.
export const playerKey=x=>JSON.stringify([x.name,x.club,x.role]);
export function profileFor(book,player){
 if(!book||!player)return null;
 const code=player.photo??book.index?.[playerKey(player)];
 return code==null?null:{photo:code,history:book.history?.[code]??[],upcoming:book.fixtures?.[book.clubs?.[code]]??[]};
}
export function buildProfiles(bootstrap,fixtures,feeds,prior=null,now=Date.now()){
 const teams=new Map(bootstrap.teams.map(t=>[t.id,t.name]));
 const matches=new Map(fixtures.map(f=>[f.id,f]));
 const options=new Map(bootstrap.elements.filter(x=>x.code&&[1,2,3,4].includes(x.element_type)).map(x=>[x.id,x]));
 const index={}, history={}, clubs={}, upcoming={}, knownWeeks=new Set(prior?.completeWeeks??[]);
 const date=f=>f.kickoff_time??null;
 for(const x of options.values()){
  const code=String(x.code), k=playerKey({name:x.web_name,club:teams.get(x.team),role:x.element_type});
  index[k]=Object.hasOwn(index,k)?null:code;clubs[code]=x.team;
  history[code]=(prior?.history?.[code]??[]).filter(row=>matches.get(row.id)?.finished);
 }
 for(const [g,feed] of feeds){
  if(!Array.isArray(feed?.elements)||!feed.elements.length)continue;
  const complete=fixtures.some(f=>f.event===g)&&fixtures.every(f=>f.event!==g||f.finished);
  if(complete)knownWeeks.add(g);
  for(const e of feed.elements){
   const player=options.get(e.id);if(!player)continue;
   const byFixture=new Map(history[player.code].map(r=>[r.id,r]));
   for(const part of e.explain??[]){
    const f=matches.get(part.fixture);if(!f?.finished||!part.stats?.length||!part.stats.every(s=>Number.isFinite(s.points)))continue;
    const match=`${teams.get(f.team_h)??'—'} – ${teams.get(f.team_a)??'—'}`;
    byFixture.set(f.id,{id:f.id,week:f.event,at:date(f),points:part.stats.reduce((s,x)=>s+x.points,0),match});
   }
   history[player.code]=[...byFixture.values()];
  }
 }
 const sort=(a,b)=>(Date.parse(a.at)||0)-(Date.parse(b.at)||0)||a.id-b.id;
 for(const code of Object.keys(history)){history[code].sort((a,b)=>sort(b,a));history[code]=history[code].slice(0,5);}
 for(const f of fixtures){
  if(f.started||f.finished||f.finished_provisional||(f.kickoff_time&&Date.parse(f.kickoff_time)<=now))continue;
  for(const [club,rival,home,difficulty] of [[f.team_h,f.team_a,true,f.team_h_difficulty],[f.team_a,f.team_h,false,f.team_a_difficulty]]){
   (upcoming[club]??=[]).push({id:f.id,week:f.event,at:date(f),rival:teams.get(rival)??null,home,difficulty});
  }
 }
 for(const club in upcoming)upcoming[club]=upcoming[club].sort((a,b)=>a.at&&b.at?sort(a,b):Number(!a.at)-Number(!b.at)||a.id-b.id).slice(0,5);
 return {index,clubs,history,fixtures:upcoming,completeWeeks:[...knownWeeks].sort((a,b)=>a-b)};
}
