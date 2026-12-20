const finite=Number.isFinite;
export const pickExtremes=(rows,high=true)=>{
 if(!rows.length)return [];
 const score=(high?Math.max:Math.min)(...rows.map(r=>r.points));
 return rows.filter(r=>r.points===score);
};
export function factsFor(official,live){
 const week=Math.max(official?.current??0,live?.week??0), data=official?.teams;
 const snapshot=data?.week===week?data.weekFacts:null;
 const fromLive=live?.week===week&&Object.keys(live.teams).length>0;
 const teams=fromLive?live.teams:{};
 const points=fromLive?Object.fromEntries(Object.values(teams).flatMap(t=>t.lineup.map(x=>[x.id,{points:x.points,minutes:x.minutes}]))):snapshot?.points??{};
 const read=(id,manager)=>{const q=points[id],x=data?.players?.[id]??Object.values(teams).flatMap(t=>t.lineup).find(p=>p.id===id);return x&&finite(q?.points)?{id,manager,points:q.points,minutes:q.minutes,x}:null;};
 const squadRows=fromLive?Object.entries(teams).map(([m,t])=>[m,t.lineup]):data?.week===week?Object.entries(data?.squads??{}).map(([m,s])=>[m,s.picks]):[];
 const taken=squadRows.flatMap(([m,picks])=>picks.map(x=>read(x.id,m)).filter(Boolean));
 const caps=squadRows.flatMap(([m,picks])=>picks.filter(x=>x.c).map(x=>read(x.id,m)).filter(x=>x?.minutes>0));
 const moves=Object.entries(snapshot?.transfers??{}).flatMap(([m,rows])=>rows.map(t=>[read(t.in,m),read(t.out,m)]));
 const incoming=moves.map(a=>a[0]).filter(Boolean),outgoing=moves.map(a=>a[1]).filter(Boolean);
 // Use the official all-player maximum when available, and label the squad-only fallback separately.
 const universe=snapshot?Object.keys(snapshot.points??{}).map(id=>read(+id,null)).filter(Boolean):[];
 const max=pickExtremes(universe.length?universe:taken), maxIds=new Set(max.map(x=>x.id));
 return {week,live:fromLive,complete:squadRows.length===9,transfersComplete:Object.keys(snapshot?.transfers??{}).length===9,maxGlobal:universe.length>0,cards:{
  incoming:pickExtremes(incoming),outgoing:pickExtremes(outgoing),captain:pickExtremes(caps),lowCaptain:pickExtremes(caps,false),top:taken.filter(x=>maxIds.has(x.id)),
  bench:pickExtremes(squadRows.flatMap(([m,picks])=>picks.filter(x=>x.pos>11&&(x.multiplier==null||x.multiplier===0)).map(x=>read(x.id,m)).filter(x=>x?.minutes>0)))
 }};
}
