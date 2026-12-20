export const config={classic:96643,draft:16941,relay:'',refresh:60_000,season:'2026-08-21T17:30:00Z'};
export const roster=[
 ['mehdi','🇳🇴','Mehdi Alimohammadi','Norway',514930,86071,''],
 ['amirali','🇫🇷','Seyed Amirali Alavi','France',118140,167935,'S'],
 ['navid','🇻🇮','Navid Jahani','U.S. Virgin Islands',33439,199960,'AMDXS'],
 ['hatef','🇨🇮','Hatef Kiabakht','Ivory Coast',3081596,191186,'S'],
 ['amirreza','🇸🇾','Seyed Amirreza Salehi Amiri','Syria',79457,85862,'XS'],
 ['fatemeh','🇸🇪','Fatemeh Mohammadzadeh','Sweden',1523696,187738,''],
 ['akbari','🇬🇪','Mohammadhossein Akbari','Georgia',1554568,207192,'S'],
 ['maziar','🇨🇼','Maziar Rezaei','Curaçao',1252363,118788,'A'],
 ['hossein','🇬🇹','Hossein Marani','Guatemala',1252935,114560,'DX']
].map(([id,flag,name,country,classic,draft,used])=>({id,flag,name,country,classic,draft,used}));
export const leagues=['classic','draft'];
export const medalNames=['Gold','Silver','Bronze'];
export const medalIcons=['🥇','🥈','🥉'];
export const special={10:2,20:1,30:0};
export const points=m=>4*m[0]+2*m[1]+m[2];
export const score=(src,k,p,g)=>src[k]?.scores?.[p[k]]?.[g]??null;
export function podium(rows){ // Dense medal colors, but count people toward the three-person cutoff.
 let color=-1,last;return rows.filter(r=>Number.isFinite(r.score)).sort((a,b)=>b.score-a.score).map((r,i)=>{
   if(r.score!==last){color=i<3?color+1:3;last=r.score;}return {...r,medal:color<3?color:null};
 });
}
export function rounds(src){return Array.from({length:Math.max(0,...leagues.map(l=>src[l]?.current??0))},(_,i)=>i+1);}
export function weekly(src,g,ledger={}){
 const table=Object.fromEntries(leagues.map(l=>[l,podium(roster.map(p=>({p,score:score(src,l,p,g)})))]));
 const complete=Object.fromEntries(leagues.map(l=>[l,table[l].length===roster.length]));
 const finished=leagues.every(l=>src[l]?.events?.some(e=>e.id===g&&e.finished));
 const effective=Object.fromEntries(leagues.map(l=>{
   const base=new Map(table[l].map(r=>[r.p.id,r.medal]));
   const final=new Map(base);
   if(complete[l])for(const m of ledger.mirrors??[])if(m.gw===g)final.set(m.player,base.get(m.target)??null);
   return [l,final];
 }));
 const chipMedal=new Set((ledger.entries??[]).filter(a=>a.gw===g&&a.delta.some(n=>n>0)).map(a=>a.player));
 const hunger=g in special&&leagues.every(l=>complete[l])?roster.filter(p=>!chipMedal.has(p.id)&&leagues.every(l=>effective[l].get(p.id)==null)):[];
 return {table,complete,finished,effective,hunger};
}
const zero=()=>[0,0,0];const put=(a,b)=>a.forEach((_,i)=>{a[i]+=b[i]});
export function medalTables(src,ledger={},through=Infinity,{includeUndated=through===Infinity}={}){
 if(Array.isArray(ledger))ledger={entries:ledger};
 const acc=Object.fromEntries(roster.map(p=>[p.id,{p,classic:zero(),draft:zero(),shared:zero()}]));
 for(const g of rounds(src).filter(g=>g<=through)){
   const w=weekly(src,g,ledger);
   for(const l of leagues) if(w.complete[l])for(const [id,medal] of w.effective[l]) if(medal!=null)acc[id][l][medal]++;
   for(const p of w.hunger)acc[p.id].shared[special[g]]--;
 }
 for(const a of ledger.entries??[])if(a.gw==null?includeUndated:a.gw<=through)put(acc[a.player][a.league],a.delta);
 for(const a of Object.values(acc))a.combined=a.classic.map((x,i)=>x+a.draft[i]+a.shared[i]);
 const cmp=(a,b,k)=>points(b[k])-points(a[k])||b[k][0]-a[k][0]||b[k][1]-a[k][1]||b[k][2]-a[k][2];
 return Object.fromEntries([...leagues,'combined'].map(k=>{let last,rank=0;return [k,Object.values(acc).sort((a,b)=>cmp(a,b,k)||a.p.name.localeCompare(b.p.name)).map((a,i)=>{if(!last||cmp(last,a,k))rank=i+1;last=a;return {...a,rank};})];}));
}
export const mean=x=>x.length?x.reduce((a,b)=>a+b,0)/x.length:null;
export function percentile(rows,p){const x=rows.find(a=>a.p===p);return x&&rows.length>1?100*(rows.filter(a=>a.score<x.score).length+.5*rows.filter(a=>a.p!==p&&a.score===x.score).length)/(rows.length-1):null;}
export function form(src){
 const data=rounds(src).map(g=>[g,weekly(src,g)]).filter(([,w])=>leagues.every(l=>w.complete[l])).slice(-5);
 return roster.map(p=>{
  const weeks=data.map(([g,w])=>({g,pct:mean(leagues.map(l=>percentile(w.table[l],p))),medals:leagues.filter(l=>w.table[l].some(r=>r.p===p&&r.medal!=null)).length}));
  if(!weeks.length)return {p,index:null,weeks};
  const pct=mean(weeks.map(x=>x.pct)), den=weeks.length*(weeks.length+1)/2, rec=weeks.reduce((a,x,i)=>a+x.pct*(i+1),0)/den;
  const medalRate=100*weeks.reduce((a,x)=>a+x.medals,0)/(2*weeks.length);
  const steady=weeks.length>1?100-Math.min(100,2*Math.sqrt(mean(weeks.map(x=>(x.pct-pct)**2)))):50;
  const split=Math.floor(weeks.length/2);const momentum=split?Math.max(0,Math.min(100,50+(mean(weeks.slice(-split).map(x=>x.pct))-mean(weeks.slice(0,split).map(x=>x.pct))))):50;
  return {p,index:.50*rec+.20*medalRate+.15*steady+.15*momentum,rec,medalRate,steady,momentum,weeks};
 }).sort((a,b)=>(b.index??-1)-(a.index??-1));
}
