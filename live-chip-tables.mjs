import {leagues,roster,weekly,medalTables} from './engine.mjs';
import {evaluate} from './chip-service/rules.mjs';
import {liveSnapshot} from './live-insights.mjs?v=live-2';

// Keep the published table at the latest consecutively finished and settled week.
export function officialCutoff(src,active=[]){
 let week=0;
 for(let g=1;g<=38;g++){
  if(active.some(c=>c.status==='active'&&c.gw===g)||!leagues.every(l=>src[l]?.events?.some(e=>e.id===g&&e.finished===true)&&roster.every(p=>Number.isFinite(src[l].scores?.[p[l]]?.[g]))))break;
  week=g;
 }
 return week;
}

// A read-only projection. Never put this ledger into the request service or official UI state.
export function projectChips(src,official,active,week,cards){
 if(!Array.isArray(cards)||!leagues.some(l=>active[l]?.week===week))return null;
 const snap=liveSnapshot(active,week);
 for(const l of leagues){
  if(active[l]?.week!==week&&src[l]?.events?.some(e=>e.id===week&&e.finished===true))snap[l]=src[l];
 }
 const base=weekly(snap,week),entries=[],mirrors=[],waiting=[];
 const booked=new Set((official.mirrors??[]).filter(x=>x.gw===week).map(x=>x.player));
 for(const c of cards){
  if(c.status!=='active'||c.gw!==week||booked.has(c.player))continue;
  const out=evaluate(c,snap);
  entries.push(...out.entries);mirrors.push(...out.mirrors);
  if(out.verdict==='waiting'||(c.type==='M'&&!leagues.every(l=>base.complete[l])))waiting.push(c.player);
 }
 const book={...official,entries:[...(official.entries??[]),...entries],mirrors:[...(official.mirrors??[]),...mirrors]};
 const w=weekly(snap,week,book);
 const medals=Object.fromEntries(leagues.map(l=>[l,new Map(roster.map(p=>{
  if(!w.complete[l])return [p.id,null];
  const v=[0,0,0],m=w.effective[l].get(p.id);
  if(m!=null)v[m]++;
  for(const a of book.entries)if(a.gw===week&&a.player===p.id&&a.league===l)a.delta.forEach((n,i)=>v[i]+=n);
  return [p.id,v];
 }))]));
 const adjustments=Object.fromEntries([...leagues,'shared'].map(l=>[l,new Map(roster.map(p=>[p.id,book.entries.filter(a=>a.gw===week&&a.player===p.id&&a.league===l).reduce((v,a)=>v.map((n,i)=>n+a.delta[i]),[0,0,0])]))]));
 let tables=null;
 if(leagues.every(l=>base.complete[l]&&(src[l]?.current??0)<=week)&&!w.finished){
  const projected=Object.fromEntries(leagues.map(l=>[l,{
   ...src[l],current:week,scores:Object.fromEntries(roster.map(p=>[p[l],{...src[l]?.scores?.[p[l]],[week]:snap[l].scores[p[l]][week]}])),
  }]));
  tables=medalTables(projected,book);
 }
 return {medals,adjustments,tables,waiting,hunger:w.hunger};
}
