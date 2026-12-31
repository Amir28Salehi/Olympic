import {config,roster,leagues,medalIcons,special,points,score,podium,rounds,weekly,medalTables,mean,form} from './engine.mjs';
import {fetchLeague,validLeague,canReplace} from './source.mjs?v=computed-1';
import {homeTableMode} from './week-close.mjs?v=computed-1';
import {calculatedLeague} from './calculated-week.mjs';
import {fplChipName} from './live-score.mjs';
import {fixtureCards} from './fixture-events.mjs';
import {CHIP_API} from './chip-config.mjs';
import {liveMatchday,readLive,retainCompleteLive,liveBadge as provisional} from './live-client.mjs?v=computed-1';
import {medalOutlook} from './live-insights.mjs?v=live-2';
import {champions,records} from './archive.mjs';
import {names,countries,leaguesFA as lf,medals,clubs,players,teamNames,roles,historyNames,historyRecords} from './fa.mjs';
import {predictAll,formHistory} from './models.mjs?v=analysis-1';
import {analyzeTeam} from './team-analysis.mjs?v=analysis-1';
import {setupChipService,bindChipForms,chipHome,chipLiveCards,chipRequestPage,settledChipCards,chipCardGrid,activeChipCards,publishedActiveCards} from './chip-ui.mjs?v=chip-current-1';
import {projectChips,officialCutoff} from './live-chip-tables.mjs?v=computed-1';
import {chipGuide,chipLink,chipRules} from './chip-guide.mjs?v=fa-1';
import {factsFor} from './week-facts.mjs';
import {archiveKey,archivedChipCards} from './historical-chips.mjs?v=archive-2';
import {tr,translateDOM,language} from './locale.mjs?v=fa-1';
import {profileFor} from './player-matches.mjs';
import {fixtureClock,fixtureGoalTimeline,observeFixtureScore,latestDeadlineWeek,matchdayFixtures,watchPlayers,watchScenarios,matchDay} from './matchday.mjs?v=computed-1';
const isEN=()=>false;
const $=s=>document.querySelector(s), esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf=(n,d=0)=>Number.isFinite(n)?n.toLocaleString(language(),{maximumFractionDigits:d}):'—', signed=n=>n>0?`+${nf(n)}`:nf(n);
const dt=x=>Number.isFinite(Date.parse(x))?new Date(x).toLocaleString(language(),{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Tehran'}):'—';
const digits=x=>String(x).replace(/[0-9]/g,n=>'۰۱۲۳۴۵۶۷۸۹'[n]);
const name=p=>`<a class="person" href="#team/${p.id}" title="نمایش تیم ${names[p.id]}"><span aria-hidden="true">${p.flag}</span> ${esc(rawName(p))}</a>`;
const rawName=p=>isEN()?p.name:names[p.id];
const routes={home:['⌂','نمای کلی'],medals:['◈','جدول مدال‌ها'],weeks:['▦','نتایج هفته‌ها'],teams:['⚽','تیم‌ها و آنالیز'],forecast:['◉','پیش‌بینی مدال'],compare:['⇄','مقایسه'],form:['⌁','شاخص فرم'],records:['◆','رکوردهای فصل'],chips:['✧','چیپ‌ها و گمبیت‌ها'],request:['✦','درخواست چیپ'],history:['▤','تالار افتخار']};
const heading=(s,d)=>`<div class="heading"><p class="eyebrow">المپیک فانتزی شمال</p><h1>${s}</h1>${d?`<p>${d}</p>`:''}</div>`;
const panel=(t,b,s='')=>`<section class="panel"><h2>${t}</h2>${s?`<div class="sub">${s}</div>`:''}${b}</section>`;
const empty=s=>`<p class="empty">${s}</p>`;
const badge=(s,c='')=>`<span class="badge ${c}">${s}</span>`;
const btn=(to,s)=>`<a class="button" href="#${to}">${s} ${isEN()?'→':'←'}</a>`;
const table=(h,rows,caption)=>`<div class="table" tabindex="0" role="region" aria-label="${caption}"><table><thead><tr>${h.map(x=>`<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(x=>`<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const med=i=>i==null?'—':`<span title="${medals[i]}" aria-label="${medals[i]}">${medalIcons[i]}</span>`;
const read=async path=>{const r=await fetch(path,{cache:'no-cache',signal:AbortSignal.timeout(14_000)});if(!r.ok)throw Error('دریافت فایل ناموفق بود.');return r.json();};
let src={},modes={},notices=null,ledger={entries:[],status:{}},ledgerIssue=false,networkError=false,relayIssue=false,busy=false,loaded=false,gwSelection=null,ca='amirreza',cb='amirali';
let serverLedger=false;
let predictions={},profileSeed=null;
let liveFeed=null,fixtureFeed=null,liveBusy=false,liveChecked=false;
const expandedFixtures=new Set(), fixtureProfiles=new Map(), fixtureScoreHistory=new Map();
const liveMarkup=new WeakMap();
const homeWeek=data=>Math.max(gw(),...leagues.map(l=>data[l]?.week??0));
const matchWeek=data=>Math.max(homeWeek(data),latestDeadlineWeek(src));
const gw=()=>Math.max(0,...rounds(src));
const getRoute=()=>{const [r,id]=location.hash.slice(1).split('/');return {r:r==='team'||(r==='form'&&id)?r:Object.hasOwn(routes,r)?r:'home',id,p:roster.find(p=>p.id===id)};};
const officialWeek=()=>officialCutoff(src,publishedActiveCards());
const leagueTables=()=>medalTables(src,ledger,officialWeek(),{includeUndated:true});
const isLive=(g,l=undefined)=>(l?[l]:leagues).some(k=>{
 const d=src[k],check=notices?.leagues?.[k];
 if(!d||d.current!==g||!d.events.some(e=>e.id===g&&e.finished===false)||networkError||['kept','failed'].includes(check?.state))return false;
 const checked=check?.week===g&&['updated','unchanged'].includes(check.state)?notices.checkedAt:null;
 const latest=Math.max(Date.parse(d.at),Date.parse(checked)||0);
 return Date.now()-latest<24*60*60*1000;
});
const liveState=()=>leagues.map(l=>isLive(gw(),l)).join();
const liveMark=(text='لایو')=>`<span class="live" title="این امتیاز هنوز نهایی نیست"><span class="live-dot" aria-hidden="true"></span>${text}</span>`;
function medalTable(k,list){return table(['رتبه','مربی','🥇 طلا','🥈 نقره','🥉 برنز','امتیاز مدالی'],list.map(r=>[nf(r.rank),name(r.p),...r[k].map(x=>`<span class="${x<0?'negative':''}">${nf(x)}</span>`),`<strong>${nf(points(r[k]))}</strong>`]),`جدول ${lf[k]}`);}
const deltaMedals=v=>v.map((n,i)=>n?`<bdi>${signed(n)} ${med(i)}</bdi>`:'').filter(Boolean).join(' · ')||'—';
const effectiveMedals=v=>v==null?'—':!v.some(Boolean)?tr('بدون مدال'):v.map((n,i)=>n>0?`${n>1?`${nf(n)} × `:''}${med(i)}`:n<0?`<bdi>${signed(n)} ${med(i)}</bdi>`:'').filter(Boolean).join(' · ');
const liveCardsForTable=()=>serverLedger&&!ledgerIssue?activeChipCards():null;
function tableState(data){
 const week=matchWeek(data), official=officialWeek(), results=weekly(src,week);
 const fixtures=fixtureDataFor(week)?.matchday;
 const ended=Boolean(results.finished||src.classic?.events?.find(e=>e.id===week)?.endedAt||(fixtures?.length&&fixtures.every(f=>f.finished)));
 const mode=homeTableMode(week,official,results.finished&&leagues.every(l=>results.complete[l]));
 return {week,official,ended,mode};
}
function liveStandings(data,week){
 return leagues.every(l=>src[l]&&data[l]?.week===week)?projectChips(src,ledger,data,week,liveCardsForTable())?.tables:null;
}
const settlementNote='نتایج مسابقه‌ها بسته شده‌اند؛ جدول پس از ثبت تسویهٔ چیپ‌ها به‌روز می‌شود.';
const tableMissing='جدول پس از دریافت امتیاز کامل هر دو لیگ و وضعیت چیپ‌ها نمایش داده می‌شود.';
function standings(data,{week,official,mode,ended},homeView){
 const keys=homeView?['combined']:['combined',...leagues];
 if(mode!=='live'){
  const t=official?leagueTables():null;
  return keys.map(k=>panel(`جدول رسمی ${lf[k]}${homeView&&official?` · تا هفته ${nf(official)}`:''}`,t?medalTable(k,t[k])+(homeView?btn('medals','همه جدول‌های مدال'):''):empty('هنوز هفته‌ای در جدول رسمی ثبت نشده است.'),k==='combined'&&mode==='settling'?settlementNote:'')).join('');
 }
 const t=liveStandings(data,week);
 const status=ended?badge('در انتظار نهایی‌شدن'):liveMark();
 return (t||homeView?keys:['combined']).map(k=>panel(`جدول لایو ${lf[k]} · هفته ${nf(week)} ${status}`,t?medalTable(k,t[k]):empty(tableMissing)+(homeView?btn('medals','جدول‌های مدال'):''))).join('');
}
function podiumBox(l,w,g,final){
 const rows=w.table[l].filter(x=>x.medal!=null);
 return panel(`سکوی پایه · ${lf[l]} · هفته ${nf(g)}`,`<ol class="podium">${rows.map(x=>`<li><span class="medal">${med(x.medal)}</span><div>${name(x.p)}<small>${medals[x.medal]}</small></div><strong>${nf(x.score)} <small>امتیاز</small></strong></li>`).join('')}</ol>${btn('weeks','همه امتیازها')}`,final?'نتیجه نهایی این لیگ':'آخرین امتیازهای منتشرشده · در انتظار تأیید نهایی');
}
function livePanel(l,d,ended=false){
 if(!d)return panel(`سکوی پایه · ${lf[l]}`,empty('امتیاز محاسبه‌شدهٔ این لیگ در دسترس نیست.'));
 const status=ended?badge('در حال تأیید'):provisional();
 const label=`${lf[l]} · هفته ${nf(d.week)}`, title=`سکوی پایه · ${label} ${status}`;
 const all=roster.filter(p=>d.teams[p.id]).map(p=>({p,score:d.teams[p.id].score}));
 const complete=all.length===roster.length;
 const rows=complete?podium(all):all.sort((a,b)=>b.score-a.score);
 const desc=complete?'':'داده بعضی تیم‌ها هنوز نرسیده؛ مدال موقت تا تکمیل داده نمایش داده نمی‌شود.';
 if(complete)return panel(title,`<ol class="podium">${rows.filter(x=>x.medal!=null).map(x=>`<li><span class="medal">${med(x.medal)}</span><div>${name(x.p)}<small>${medals[x.medal]}</small></div><strong>${nf(x.score)} <small>امتیاز</small></strong></li>`).join('')}</ol>${btn('weeks','همه امتیازها')}`);
 return panel(`${label} ${status}`,table(['مربی',ended?'امتیاز محاسبه‌شده':'امتیاز زنده'],rows.slice(0,3).map(x=>[name(x.p),`<strong>${nf(x.score)}</strong>`]),label)+btn('weeks','همه امتیازها'),desc);
}
const liveRegion=mode=>`<div data-live-region="${mode}"></div>`;
function updateRegion(box,html){if(box&&liveMarkup.get(box)!==html){box.innerHTML=html;translateDOM(box);liveMarkup.set(box,html);}}
function paintLive(){
 const box=$('[data-live-region]');if(!box)return;
 const mode=box.dataset.liveRegion,{p,id}=getRoute();
 const data=Object.fromEntries(leagues.map(l=>[l,calculatedLeague(src,liveFeed,l)]));
 rememberFixtures(matchWeek(data),data);
 if(mode==='team'){updateRegion(box,`<div class="split">${leagues.map(l=>teamLineup(l,p,data[l])).join('')}</div>`);return;}
 if(mode==='weeks'){paintWeeks(box,data);return;}
 if(mode==='forecast'){updateRegion(box,currentMedalOutlook(data,true));return;}
 if(mode==='medals'){
  const state=tableState(data);
  updateRegion(box,(state.mode!=='live'&&state.official?`<p class="callout">نتایج رسمی تا پایان هفته ${nf(state.official)}</p>`:'')+standings(data,state,false));return;
 }
 if(mode==='home'){
  const state=tableState(data),{week:current,mode,ended}=state;
  const week=homeWeek(data), w=weekly(src,week);
  const currentBadge=mode==='official'?badge('نتایج نهایی','green'):mode==='settling'?badge('در انتظار تسویهٔ چیپ‌ها'):ended?badge('در انتظار نهایی‌شدن'):liveMark();
  const finalized=l=>src[l]?.events?.some(e=>e.id===week&&e.finished)&&w.complete[l];
  updateRegion($('[data-hero-badges]'),current?badge(`هفته ${nf(current)}`,'week-badge')+currentBadge:'');
  updateRegion($('[data-matchday]'),homeMatchday(current,data));
  updateRegion($('[data-chip-live]'),chipLiveCards(data,current,{home:true}));
  updateRegion($('[data-fpl-chips]'),fplChipsPanel(current,data));
  updateRegion($('[data-week-facts]'),weekFacts(data));
  updateRegion($('[data-live-standings]'),standings(data,state,true));
  const scorePanels=leagues.map(l=>{
   const d=data[l]?.week===week?data[l]:null;
   return w.finished&&finalized(l)?podiumBox(l,w,week,true):livePanel(l,d,ended);
  });
  updateRegion(box,`<div class="split">${scorePanels.join('')}</div>`+(mode==='live'&&!ended?currentMedalOutlook(data):''));
 }else updateRegion(box,`<div class="split">${leagues.map(l=>livePanel(l,data[l])).join('')}</div>`+currentMedalOutlook(data));
}
async function refreshLive(){
 if(liveBusy)return;
 liveBusy=true;
 try{
  const next=await readLive(CHIP_API);
  if(next)fixtureFeed=next;
  liveFeed=retainCompleteLive(liveFeed,next,src);liveChecked=true;paintLive();
 }finally{liveBusy=false;}
}
function hunger(w,g,homeView=false){
 if(!leagues.every(l=>w.complete[l]))return empty('جریمه پس از تکمیل امتیازهای هر دو لیگ محاسبه می‌شود.');
 const status=w.finished?'نهایی: ':homeView?'':'موقت: ';
 return `<p>${status}کسر یک ${medals[special[g]]}</p><p class="name-list">${w.hunger.map(name).join(' · ')||'کسی جریمه نشده.'}</p>`;
}
const gameDate=new Intl.DateTimeFormat('fa-IR',{timeZone:'Asia/Tehran',weekday:'long',month:'long',day:'numeric'});
const gameTime=new Intl.DateTimeFormat('fa-IR',{timeZone:'Asia/Tehran',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const badgeCodes=new Map(Object.entries({'Arsenal':3,'Aston Villa':7,'Bournemouth':91,'Brentford':94,'Brighton':36,'Chelsea':8,'Coventry City':9,'Crystal Palace':31,'Everton':11,'Fulham':54,'Hull City':88,'Ipswich Town':40,'Leeds':2,'Liverpool':14,'Man City':43,'Man Utd':1,'Newcastle':4,"Nott'm Forest":17,'Spurs':6,'Sunderland':56}));
function matchClub(club,side){
 const code=badgeCodes.get(club);
 return `<div class="matchday-club matchday-${side}">${code?`<img src="./assets/club-badges/t${code}.png" width="42" height="42" alt="" decoding="async">`:''}<strong>${esc(clubs[club]??club)}</strong></div>`;
}
function homeWatchScenarios(facts){
 if(!facts.length)return '';
 return `<section class="matchday-scenarios" aria-labelledby="matchday-scenario-title"><h3 id="matchday-scenario-title">اگر بدرخشد، سکو چه تغییری می‌کند؟</h3><p class="sub">با امتیازهای فعلی و به شرط ثابت ماندن امتیاز بقیه بازیکنان؛ بدون اثر چیپ‌های لیگ.</p><ul>${facts.map(f=>{
  const movers=f.movers.map(p=>esc(rawName(p))).join(' و '), plural=f.movers.length>1;
  const rise=`${movers} ${f.from==null?'از بیرون سکو':`از ${medals[f.from]}`} به ${medals[f.to]} ${plural?'می‌رسند':'می‌رسد'}`;
  const d=f.displaced, drop=d?`؛ ${esc(rawName(d.p))} هم از ${medals[d.from]} ${d.to==null?'بیرون سکو می‌افتد':`به ${medals[d.to]} می‌رسد`}`:'';
  const who=esc(players[f.player.name]??f.player.name);
  const condition=f.needed===0?`<strong>${who}</strong> · <span class="matchday-reached">فعلا محقق شده:</span>`:f.needed!=null?`<strong>${who} · ${nf(f.needed)} امتیاز دیگر لازم دارد:</strong>`:`اگر <strong>${who} ${nf(f.points)} امتیاز فانتزی</strong> بگیرد،`;
  return `<li><span class="badge">${lf[f.league]}</span> ${condition} ${rise}${drop}.</li>`;
 }).join('')}</ul></section>`;
}
function fixtureDataFor(week){
 const published=src.classic?.matchResults?.[week]??(src.classic?.teams?.week===week?src.classic.teams:null);
 const fresh=liveMatchday(fixtureFeed,week);
 return fresh?.matchday?.[0]?.league==='classic'?fresh:published?.matchday?.length?{week,matchday:published.matchday}:fresh;
}
function rememberFixtures(week,data){
 if(!week)return;
 for(const key of fixtureScoreHistory.keys())if(!key.startsWith(`${week}/`))fixtureScoreHistory.delete(key);
 for(const g of matchdayFixtures(null,week,data,fixtureDataFor(week))){
  const key=`${week}/${g.id}`;
  const archive=src.classic?.matchResults?.[week]?.history?.[g.id]??[];
  const seen=fixtureScoreHistory.get(key)??archive;
  fixtureScoreHistory.set(key,observeFixtureScore(seen,g));
 }
}
function inPlayFixtures(fixtures,week,now,{completed=false}={}){
 const playing=fixtures.filter(g=>completed?g.finished:g.started&&!g.finished);
 if(!playing.length)return '';
 const icon=(symbol,label)=>`<span role="img" aria-label="${label}" title="${label}">${symbol}</span>`;
 const player=(x,g,side)=>{
  const l=g.league==='draft'?'draft':'classic';
  let id=x.id;
  if(!Number.isSafeInteger(id)){
   const catalog=src[l]?.teams?.players??{};
   const ids=new Set(Object.entries(catalog).filter(([,p])=>p.name===x.name&&p.club===g[side]).map(([n])=>+n));
   for(const t of Object.values(calculatedLeague(src,liveFeed,l)?.teams??{}))for(const p of t.lineup)if(p.name===x.name&&p.club===g[side])ids.add(p.id);
   if(ids.size===1)id=[...ids][0];
  }
  const label=esc(players[x.name]??x.name), count=x.count>1?` <bdi>×${nf(x.count)}</bdi>`:'';
  if(!Number.isSafeInteger(id)||id<=0)return label+count;
  const key=`${week}/${g.id}/${l}/${id}`;
  const profile={...fixtureProfiles.get(key)?.profile,...x,club:x.club??src[l]?.teams?.players?.[id]?.club??g[side]};
  fixtureProfiles.set(key,{l,id,profile,week});
  return `<button type="button" class="player-link" data-fixture-profile="${esc(key)}">${label}</button>${count}`;
 };
 const events=(g,key)=>{
  const history=fixtureScoreHistory.get(key)??src.classic?.matchResults?.[week]?.history?.[g.id];
  const {rows,unpaired}=fixtureGoalTimeline(g,history);
  const cards=fixtureCards(g);
  const logo=side=>{
   const club=g[side], label=esc(clubs[club]??club), code=badgeCodes.get(club);
   return `<span class="matchday-event-club" title="${label}">${code?`<img src="./assets/club-badges/t${code}.png" width="20" height="20" alt="${label}" decoding="async">`:label}</span>`;
  };
  const assist=(x,side)=>`<span class="matchday-event-person">${icon('👟','پاس گل فانتزی')} ${player(x,g,side)}</span>`;
  const scoreText=score=>score.map(n=>nf(n)).join('–');
  return `<div class="matchday-events">${rows.length?`<ol class="matchday-event-list">${rows.map(({side,score,range,player:x,own,assist:a})=>{
   const marker=score?`<bdi class="matchday-event-score" dir="ltr">(${scoreText(score)})</bdi>`:range?`<bdi class="matchday-event-score uncertain-score" dir="ltr" title="بازهٔ نتیجه؛ ترتیب دقیق مشخص نیست">(${range.map(scoreText).join(' → ')})</bdi>`:'<span class="matchday-event-note">نتیجهٔ لحظه‌ای نامشخص</span>';
   return `<li class="matchday-event-row">${logo(side)}${marker}<span class="matchday-event-person">${icon('⚽','گل')} ${x?player(x,g,own?(side==='home'?'away':'home'):side):'<span class="matchday-event-note">گل‌زن هنوز ثبت نشده</span>'}${own?' <span class="own-goal">گل‌به‌خودی</span>':''}</span>${a?assist(a,side):''}</li>`;
  }).join('')}</ol>${rows.some(r=>!r.score)?'<p class="matchday-event-note">ترتیب دقیق بعضی گل‌ها در فید مشخص نیست.</p>':''}`:'<p class="matchday-event-note">جزئیات گلی ثبت نشده.</p>'}${unpaired.length?`<div class="matchday-event-note">پاس گل‌هایی که گل مربوطشان مشخص نیست:</div><ul class="matchday-event-list">${unpaired.map(({side,player:x})=>`<li class="matchday-event-row">${logo(side)}${assist(x,side)}</li>`).join('')}</ul>`:''}${cards.length?`<div class="matchday-event-note">کارت‌ها</div><ul class="matchday-event-list">${cards.map(({side,player:x,red})=>`<li class="matchday-event-row">${logo(side)}<span class="matchday-event-person">${icon(red?'🟥':'🟨',red?'کارت قرمز':'کارت زرد')} ${player(x,g,side)}</span></li>`).join('')}</ul>`:''}</div>`;
 };
 return `<section class="panel matchday-agenda"><header><h2>${completed?'نتایج بازی‌ها':'بازی‌های در جریان'} · هفته ${nf(week)}</h2></header><ol class="matchday-games matchday-in-play">${playing.map(g=>{
  const key=`${week}/${g.id}`, clock=fixtureClock(g,now);
  const score=g.score?`<b class="matchday-score" dir="rtl"><span>${nf(g.score[0])}</span><span aria-hidden="true">–</span><span>${nf(g.score[1])}</span></b>`:'<b>—</b>';
  const minute=completed?'<small>پایان</small>':clock?`<small${clock.estimated?' title="دقیقه حدودی"':''}>${clock.estimated?'≈ ':''}<bdi>${nf(clock.minute)}′</bdi></small>`:'<small>لایو</small>';
  return `<li><details data-live-fixture="${esc(key)}"${expandedFixtures.has(key)?' open':''}><summary>${matchClub(g.home,'home')}<div class="matchday-kickoff">${score}<div class="matchday-clock">${completed?'':'<span class="live-dot" aria-hidden="true"></span>'}${minute}<span class="matchday-chevron" aria-hidden="true"></span></div></div>${matchClub(g.away,'away')}</summary>${events(g,key)}</details></li>`;
 }).join('')}</ol></section>`;
}
function homeMatchday(week,data){
 fixtureProfiles.clear();
 const now=Date.now(), book=src.classic?.current>=week&&src.classic.profiles?src.classic.profiles:profileSeed;
 const fixtures=matchdayFixtures(book,week,data,fixtureDataFor(week));
 const playing=inPlayFixtures(fixtures,week,now);
 const games=fixtures.filter(g=>!g.started&&!g.finished&&(!Number.isFinite(g.time)||g.time>now));
 const agenda=games.length?`<section class="panel matchday-agenda"><header><h2>بازی‌های باقی‌مانده هفته ${nf(week)}</h2><span>به وقت ایران</span></header><ol class="matchday-games">${games.map(g=>`<li>${matchClub(g.home,'home')}<div class="matchday-kickoff">${Number.isFinite(g.time)?`<time datetime="${esc(g.at)}"><b>${gameTime.format(g.time)}</b><small>${matchDay(g.time)===matchDay(now)?'امروز':gameDate.format(g.time)}</small></time>`:'<small>زمان نامشخص</small>'}</div>${matchClub(g.away,'away')}</li>`).join('')}</ol></section>`:'';
 const watch=watchPlayers(fixtures,week,now,src,data,book);
 if(!watch.length)return playing+agenda;
 const facts=watchScenarios(watch), explained=new Set(facts.map(f=>f.player));
 const role=n=>n===3?'کاپیتان سه‌برابر':n===2?'کاپیتان':'';
 const cards=watch.map(({player,reason:r,owners,status,scenarios})=>{
  const flag=status?.finished?'پایان بازی':status?.exit==='substituted'?'از بازی خارج شد':status?.exit==='sent_off'?'اخراج شد':'زنده';
  const tally=status?`<div class="matchday-tally"><strong>${nf(status.points)} <small>امتیاز</small></strong><span>${flag}</span></div>`:'';
  const closest=status?Math.min(...scenarios.map(s=>s.needed??Infinity)):Infinity;
  const byOwner=Map.groupBy(owners,o=>o.p.id);
  const ownerLabels=[...byOwner.values()].map(links=>`<span class="matchday-owner">${name(links[0].p)} <small>${links.map(o=>`${lf[o.league]}${o.multiplier>1?`، ${role(o.multiplier)}`:''}`).join(' / ')}</small></span>`).join('');
  const reason=explained.has(player)?'':status?(Number.isFinite(closest)?`<p>${closest===0?'سناریو فعلا محقق شده':`${nf(closest)} امتیاز دیگر تا نزدیک‌ترین سناریو`}</p>`:''):`<p>می‌تواند ${esc(rawName(r.p))} را در ${lf[r.league]} به ${medals[r.medal]} برساند.</p>`;
  return `<li><div class="matchday-player-head">${playerPortrait(player)}<div><h3>${esc(players[player.name]??player.name)}</h3><small>${esc(clubs[player.club]??player.club)}</small></div>${tally}</div>${reason}<div class="matchday-owners"><span class="matchday-owner-label">مالک‌ها</span>${ownerLabels}</div></li>`;
 }).join('');
 return playing+agenda+panel('بازیکنان زیر نظر امروز',`<ul class="matchday-watch">${cards}</ul>${homeWatchScenarios(facts)}`);
}
function home(){
 return `<section class="hero"><div><p class="eyebrow">فانتزی لیگ برتر انگلیس</p><h1>المپیک فانتزی <em>شمال</em></h1><p>دو لیگ، یک رقابت برای مدال.</p><div class="badges" data-hero-badges></div></div><img src="./logo.svg?v=draft-theme-1" alt="" width="170" height="170"></section>${chipHome(src)}<div data-matchday></div><div data-chip-live></div><div data-fpl-chips></div><div data-live-standings></div>${liveRegion('home')}<div data-week-facts></div>${forecastHome()}`;
}
function medalPage(){
 return heading('جدول مدال‌ها','در طول هفته جدول لایو است. بعد از بسته‌شدن نتایج و تسویهٔ چیپ‌ها، جدول رسمی نمایش داده می‌شود.')+liveRegion('medals')+'<p class="callout">طلا ۴، نقره ۲ و برنز ۱ امتیاز دارد. در امتیاز برابر، تعداد طلا، سپس نقره و برنز ملاک رتبه‌بندی است.</p>';
}
function weeklyChips(g,w){
 const entries=ledger.entries.filter(a=>a.gw===g),mirrors=(ledger.mirrors??[]).filter(a=>a.gw===g);
 if(!entries.length&&!mirrors.length)return empty('برای این هفته نتیجه چیپی ثبت نشده.');
 const mirrorRows=mirrors.map(m=>`<li><span>${name(roster.find(p=>p.id===m.player))} <small>· ${chipLink('M')} روی ${name(roster.find(p=>p.id===m.target))}</small></span><strong>${leagues.map(l=>`${lf[l]}: ${w.complete[l]?med(w.effective[l].get(m.player)):'در انتظار نتایج'}`).join(' · ')}</strong></li>`).join('');
 const chipResult=delta=>delta.map((n,i)=>n?`<bdi>${signed(n)}</bdi> ${medals[i]}`:'').filter(Boolean).join('، ')||'بدون تغییر مدال';
 return `<ul class="chip-week">${mirrorRows}${entries.map(a=>`<li><span>${name(roster.find(p=>p.id===a.player))}${typeof a.chip==='string'&&a.chip.trim()?` <small>· ${chipLink(a.chip,esc(chipRules[a.chip]?.[1]??a.chip.trim()))}</small>`:''}</span><strong>${chipResult(a.delta)}</strong></li>`).join('')}</ul>`;
}
function paintWeeks(box,data){
 const all=[...new Set([...rounds(src),...leagues.map(l=>data[l]?.week).filter(Boolean),...(gwSelection?[gwSelection]:[])])].sort((a,b)=>b-a);
 const g=gwSelection??all[0],w=weekly(src,g,ledger),hasMirror=(ledger.mirrors??[]).some(m=>m.gw===g);
 updateRegion($('[data-week-picker]'),all.length?`<label class="control chooser">هفته <select id="gw"><option value=""${gwSelection==null?' selected':''}>آخرین هفته در دسترس</option>${all.map(x=>`<option value="${x}"${x===gwSelection?' selected':''}>هفته ${nf(x)}</option>`).join('')}</select></label>`:'');
 if(!g){updateRegion(box,empty('هنوز نتایج هفتگی در دسترس نیست.'));return;}
 const fixtures=matchdayFixtures(null,g,data,fixtureDataFor(g)), now=Date.now();
 const pending=!w.finished&&(src.classic?.events?.find(e=>e.id===g)?.endedAt||fixtures.length&&fixtures.every(f=>f.finished));
 fixtureProfiles.clear();
 const matchResults=inPlayFixtures(fixtures,g,now)+inPlayFixtures(fixtures,g,now,{completed:true});
 const preview=projectChips(src,ledger,data,g,liveCardsForTable());
 const shown=leagues.map(l=>{
  const d=data[l],live=d?.week===g;
  const seen=live?roster.filter(p=>d.teams[p.id]).map(p=>({p,score:d.teams[p.id].score})):pending?[]:w.table[l];
  const complete=live?seen.length===roster.length:!pending&&w.complete[l];
  const rows=live?(complete?podium(seen):seen.sort((a,b)=>b.score-a.score)):seen;
  const mirror=!preview&&!live&&hasMirror;
  const cols=['مربی','امتیاز فانتزی',live?'مدال پایهٔ موقت':'مدال پایه',...(preview?['مدال پس از چیپ‌ها']:mirror?['مدال پس از میرر']:[])];
  const cells=[...rows,...roster.filter(p=>!rows.some(x=>x.p===p)).map(p=>({p}))].map(x=>[name(x.p),nf(x.score),med(x.medal),...(preview?[effectiveMedals(preview.medals[l].get(x.p.id))]:mirror?[complete?med(w.effective[l].get(x.p.id)):'—']:[])]);
  const state=live?(pending?badge('در حال تأیید'):provisional()):w.finished&&complete?'نتیجه نهایی':pending?'در انتظار امتیاز محاسبه‌شده':complete?'آخرین نتیجه رسمی · نهایی نشده':'';
  return panel(`${lf[l]} · هفته ${nf(g)}${live?` ${state}`:''}`,table(cols,cells,`نتایج ${lf[l]}`),!complete?(live?'داده بعضی تیم‌ها هنوز نرسیده؛ مدال موقت پس از تکمیل داده نمایش داده می‌شود.':state||'نتیجه بعضی تیم‌ها هنوز منتشر نشده.'):live?'':state);
 }).join('');
 const liveChips=chipLiveCards(data,g);
 const shared=preview?roster.flatMap(p=>{const v=preview.adjustments.shared.get(p.id);return v.some(Boolean)?[[name(p),deltaMedals(v)]]:[];}):[];
 const active=leagues.some(l=>data[l]?.week===g);
 const effects=preview?panel(`اثر چیپ‌ها در مجموع ${provisional()}`,`${shared.length?table(['مربی','تغییر مدال'],shared,'تغییر مدال مجموع'):empty('فعلاً تغییری در مدال‌های مشترک ثبت نشده.')}${preview.waiting.length?`<p class="sub">اثر بعضی چیپ‌ها هنوز به دادهٔ بیشتر نیاز دارد.</p>`:''}`,'تغییرات این بخش جدا از مدال‌های هر لیگ‌اند و در جدول موقت مجموع لحاظ می‌شوند.'):
 active?`<p class="callout">وضعیت تازهٔ چیپ‌ها در دسترس نیست؛ مدال‌های زنده فقط مدال پایه‌اند.</p>`:'';
 const hungerView=preview?{...w,hunger:preview.hunger,finished:false,complete:Object.fromEntries(leagues.map(l=>[l,preview.medals[l].values().next().value!=null]))}:w;
 updateRegion(box,`<div class="split">${shown}</div>${matchResults}${effects}${g in special?panel('هانگرگیم ویک',hunger(hungerView,g)):''}${liveChips||panel('چیپ‌های زده‌شده در این هفته',weeklyChips(g,w))}`);
}
function weeks(){return heading('نتایج هفته‌ها','')+'<div data-week-picker></div>'+liveRegion('weeks');}
function teams(){return heading('تیم‌ها و آنالیز','مربی را انتخاب کن تا ترکیب رسمی، پیشنهاد تعویض و ترکیب هفته بعد را در کلاسیک و درفت ببینی.')+`<div class="team-grid">${roster.map(p=>`<a class="team-card" href="#team/${p.id}"><span>${p.flag}</span><strong>${rawName(p)}</strong><small>${countries[p.id]} ←</small></a>`).join('')}</div>`;}

function teamLabel(s,l,p){if(!s.name)return '';if(l==='draft'&&/(Norway|France|Virgin islands|Ivory coast|Syria|Sweden|Georgia|Curacao|Guatemala)/i.test(s.name))return countries[p.id];return (isEN()?s.name:teamNames[s.name])??digits(s.name);}
const getProfile=x=>profileFor(src.classic?.profiles, x)??profileFor(profileSeed,x);
function playerPortrait(x){
 const code=x?.photo??getProfile(x)?.photo;
 const image=/^\d{1,9}$/.test(code??'')?`<img src="https://resources.premierleague.com/premierleague25/photos/players/110x140/${code}.png" width="55" height="70" alt="" loading="lazy" decoding="async" data-player-photo="${code}">`:'';
 return `<span class="portrait" aria-hidden="true"><span class="portrait-placeholder">⚽</span>${image}</span>`;
}
const playerButton=(l,id,label,css='')=>`<button type="button" class="player-link ${css}" data-profile="${l}/${Number(id)}">${label}</button>`;
function playerProfile(l,id,fixturePlayer){
 const d=calculatedLeague(src,liveFeed,l),t=src[l]?.teams;
 const snapshot=t?.players?.[id];
 const live=Object.values(d?.teams??{}).flatMap(x=>x.lineup).find(x=>x.id===id);
 const liveWeek=fixturePlayer?.week??d?.week;
 const current=(!fixturePlayer||d?.week===liveWeek)?live:null;
 const snapshots=liveWeek>t?.week?null:t?.weekFacts?.points?.[id];
 const p=fixturePlayer?.profile;
 const x=p?{...live,...snapshot,...p}:snapshot??live;if(!x)return;
 const values=[['امتیاز هفته',p?.points??current?.points??snapshots?.points],['دقایق هفته',p?.minutes??current?.minutes??snapshots?.minutes],['امتیاز فصل',x.seasonPoints],['میانگین امتیاز',x.ppg],['فرم',x.form],['دقایق فصل',x.minutes],['گل',x.goals],['پاس گل',x.assists],['کلین‌شیت',x.cleanSheets],['درصد مالکیت',x.ownership,'%'],['قیمت',x.price==null?null:x.price/10,' £m'],['شانس بازی هفته بعد',x.chance,'%']].filter(([,y])=>Number.isFinite(y));
 const book=getProfile(x), history=book?.history??[];
 const upcoming=(book?.upcoming??[]).filter(f=>!f.at||Date.parse(f.at)>Date.now());
 const fixtures=upcoming.length?upcoming:(x.fixtures??[]).filter(()=>Date.parse(t?.deadline)>Date.now()).map(f=>({...f,rival:f.club,week:t.next}));
 const stats=`<h3>پنج بازی آخر</h3>${history.length?table(['هفته','بازی','امتیاز'],history.map(f=>[nf(f.week),esc(f.match.split(' – ').map(club=>clubs[club]??club).join(' – ')),nf(f.points)]),'امتیاز پنج بازی آخر'):empty('امتیاز بازی‌های قبلی این بازیکن در دسترس نیست.')}<h3>بازی‌های پیش رو</h3>${fixtures.length?table(['هفته','حریف','میزبان یا مهمان','زمان بازی'],fixtures.map(f=>[nf(f.week),esc(clubs[f.rival]??f.rival??'—'),f.home?'میزبان':'مهمان',f.at?dt(f.at):'—']),'بازی‌های پیش رو'):empty('بازی آینده تاییدشده در دسترس نیست.')}`;
 const dialog=$('#player-profile');
 dialog.innerHTML=`<div class="profile-head">${playerPortrait(x)}<div><p class="eyebrow">پروفایل بازیکن</p><h2 id="profile-title">${esc((!isEN()&&players[x.name])||x.name)}</h2><p>${esc((!isEN()&&clubs[x.club])||x.club||'—')} · ${roles[x.role]??'—'} · ${lf[l]}</p></div><form method="dialog"><button class="mini" aria-label="بستن">✕</button></form></div><dl class="profile-stats">${values.map(([label,val,unit])=>`<div><dt>${label}</dt><dd><bdi>${nf(val,1)}${unit??''}</bdi></dd></div>`).join('')}</dl>${!values.length?empty('آمار این بازیکن هنوز در دسترس نیست.'):''}${current||fixturePlayer?`<p class="sub">هفته ${nf(liveWeek)} · ${provisional()}</p>`:''}${stats}`;
 translateDOM(dialog);if(!dialog.open)dialog.showModal();
}
function weekFacts(data){
 const week=Math.max(gw(),...leagues.map(l=>data[l]?.week??0));
 const topics={incoming:['📥','بهترین ترنسفر ورودی'],outgoing:['📤','بدترین فروش (بیشترین امتیاز از دست‌رفته)'],captain:['⭐','بهترین کاپیتان'],lowCaptain:['🪫','کم‌امتیازترین کاپیتان'],top:['👑','دارندگان پُرامتیازترین بازیکن'],bench:['🪑','بیشترین امتیاز روی نیمکت']};
 const html=leagues.map(l=>{
  const f=factsFor(src[l],data[l]);if(f.week!==week)return '';
  const rows=Object.entries(f.cards).filter(([k,a])=>a.length&&(k==='outgoing'||k==='incoming'?f.transfersComplete:f.complete));
  if(!rows.length)return panel(lf[l],empty('هنوز داده کافی برای فکت‌های این لیگ در دسترس نیست.'));
  return `<section class="facts-league"><h3>${lf[l]} ${f.live?provisional():''}</h3><div class="fact-grid">${rows.map(([k,a])=>{
   const grouped=Map.groupBy(a,x=>x.id);
   return `<article class="fact-tile"><h4>${topics[k][0]} ${k==='top'&&!f.maxGlobal?'بیشترین امتیاز بین ترکیب‌ها':topics[k][1]}</h4>${[...grouped.values()].map(group=>{const [{x,id,points}]=group;return `<div class="fact-row">${playerPortrait(x)}<div>${playerButton(l,id,esc((!isEN()&&players[x.name])||x.name))}<small>${[...new Set(group.map(a=>a.manager))].map(id=>{const p=roster.find(x=>x.id===id);return p?name(p):'';}).join(' · ')}</small></div><strong class="fact-points"><bdi>${nf(points)}</bdi><small>امتیاز</small></strong></div>`;}).join('')}</article>`;
  }).join('')}</div>${l==='classic'&&!f.transfersComplete?'<p class="sub">فکت‌های ترنسفر پس از دریافت داده هر ۹ مربی نمایش داده می‌شوند.</p>':''}</section>`;
 }).join('');
 return panel(`فکت‌های هفته${week?` ${nf(week)}`:''}`,html||empty('هنوز داده‌ای برای فکت‌های هفته نداریم.'),'امتیاز کاپیتان‌ها بدون ضریب است. در «بدترین فروش»، بازیکن خروجی بیشترین امتیاز خام را گرفته است.');
}
function managerFplChip(p,week,data){
 const d=data?.classic, snapshot=src.classic?.teams;
 return fplChipName((d?.week===week?d.teams[p.id]?.chip:null)??(snapshot?.week===week?snapshot.squads?.[p.id]?.liveClassic?.chip:null));
}
function fplChipsPanel(week,data){
 const chips=roster.flatMap(p=>{const chip=managerFplChip(p,week,data);return chip?`<li>${name(p)} ${badge(chip,'gold')}</li>`:[];});
 return chips.length?panel(`چیپ‌های بازی زده‌شده · هفته ${nf(week)}`,`<ul class="fpl-chip-list">${chips.join('')}</ul>`):'';
}
function teamLineup(l,p,d){
 const t=src[l]?.teams,s=t?.squads?.[p.id],live=d?.teams[p.id];
 if(!live&&!s)return panel(lf[l],empty('ترکیب رسمی قابل نمایش نیست.'));
 const lineup=live?.lineup??s.picks.map(x=>({...t.players[x.id],...x}));
 const label=x=>esc((!isEN()&&players[x.name])||x.name||'—');
 const pos=x=>x.effectivePos??x.pos;
 const row=(xs,bench=false)=>xs.length?`<div class="pitch-row${bench?' pitch-bench':''}">${xs.map(x=>`<div class="shirt ${x.c?'captain':''}">${playerPortrait(x.photo?x:(t?.players?.[x.id]??x))}${x.c||x.v?`<span class="pitch-armband" title="${x.c?'کاپیتان':'نایب‌کاپیتان'}">${x.c?'★':'☆'}</span>`:''}${playerButton(l,x.id,label(x),'pitch-player')}${live?`<small class="pitch-points" title="${x.subFor?'تعویض خودکار به‌جای '+label(lineup.find(y=>y.id===x.subFor)??{})+'؛ ':''}امتیاز بازیکن${x.multiplier>1?` با ضریب ${nf(x.multiplier)}`:''}${x.multiplier===0?'؛ فعلاً در جمع تیم نیست':''}">${x.subFor?'↔ ':''}${nf(x.points*(x.multiplier||1))}${x.multiplier===0?'*':''}</small>`:''}</div>`).join('')}</div>`:'';
 const bench=lineup.filter(x=>pos(x)>11).sort((a,b)=>pos(a)-pos(b));
 const field=roles.slice(1).map((_,i)=>row(lineup.filter(x=>pos(x)<=11&&x.role===i+1).sort((a,b)=>pos(a)-pos(b)))).join('');
 const rows=(arr)=>arr.map(x=>[`${playerButton(l,x.id,label(x))}${x.c?` ${badge('کاپیتان','gold')}`:x.v?` ${badge('نایب‌کاپیتان')}`:''}`,esc(roles[x.role]??'—'),esc((!isEN()&&clubs[x.club])||x.club||'—')]);
 const official=!live?`<h3>ترکیب اصلی</h3>${table(['بازیکن','پست','باشگاه'],rows(lineup.filter(x=>x.pos<=11)),`ترکیب اصلی ${lf[l]}`)}<h3>نیمکت</h3>${row(bench,true)}${table(['بازیکن','پست','باشگاه'],rows(bench),`نیمکت ${lf[l]}`)}`:'';
 const chip=l==='classic'?managerFplChip(p,d?.week??t?.week,{classic:d}):null;
 const waiting=Boolean(d?.ended||d?.matchday?.length&&d.matchday.every(f=>f.finished));
 return panel(`${lf[l]}${live?` · هفته ${nf(d.week)} ${waiting?badge('در حال تأیید'):provisional()}`:''}`,`${chip?`<p class="fpl-chip-used">چیپ این هفته: ${badge(chip,'gold')}</p>`:''}${live?`<p><strong>${nf(live.score)} ${waiting?'امتیاز محاسبه‌شده':'امتیاز زنده'}</strong>${live.hit?` · پس از کسر ${nf(live.hit)} امتیاز ترنسفر`:''}</p>`:''}<div class="pitch" role="group" aria-label="ترکیب اصلی ${lf[l]}">${field}</div>${live?`<h3>نیمکت</h3>${row(bench,true)}<p class="sub">* فعلاً در جمع تیم نیست. ${l==='draft'?'↔ تعویض خودکار · ممکن است با بازی نفرات جلوتر در ترتیب نیمکت تغییر کند.':'امتیاز کاپیتان با ضریب نمایش داده می‌شود.'}</p>`:official}`,!live?`${esc(teamLabel(s,l,p))}${s.name?' · ':''}آخرین ترکیب عمومی، هفته ${nf(t.week)}${t.week<src[l].current?' · ترکیب جدید هنوز در دسترس نیست.':''}`:'');
}
function team(p){if(!p)return teams();return heading(`${p.flag} ${rawName(p)}`,`نمای تیم · ${countries[p.id]}`)+`<div class="controls chooser">${btn('teams','همه تیم‌ها')}${btn(`form/${p.id}`,'نمودار فرم فصل')}${btn('forecast','پیش‌بینی هفته بعد')}</div>`+liveRegion('team');}
const adviceName=x=>esc((!isEN()&&players[x.player.name])||x.player.name);
const adviceClub=x=>esc((!isEN()&&clubs[x.player.club])||x.player.club);
function advicePlayer(l,x,label,kind='',points=''){
 return `<div class="advice-player">${playerPortrait(x.player)}<span class="advice-tag ${kind}">${label}</span>${playerButton(l,x.id,adviceName(x))}<small>${adviceClub(x)}</small>${points?`<small class="advice-points">${points}</small>`:''}</div>`;
}
function adviceLineup(a,l){
 const shape=a.xi.shape.map(x=>nf(x)).join('–');
 const row=(xs,bench=false)=>`<div class="pitch-row${bench?' pitch-bench':''}">${xs.map((x,i)=>`<div class="shirt">${playerPortrait(x.player)}${playerButton(l,x.id,`${bench?`${nf(i+1)}. `:''}${adviceName(x)}`,'pitch-player')}<small class="pitch-points" aria-label="${nf(x.now,1)} امتیاز تخمینی">${nf(x.now,1)}</small></div>`).join('')}</div>`;
 return `<details class="advice-lineup"><summary>⚽ ترکیب و نیمکت پیشنهادی <bdi>${shape}</bdi></summary><div class="pitch" role="group" aria-label="ترکیب پیشنهادی">${roles.slice(1).map((_,i)=>row(a.xi.xi.filter(x=>x.player.role===i+1))).join('')}</div><h4>ترتیب نیمکت</h4>${row(a.bench,true)}<p class="sub">اعداد کنار بازیکنان، امتیاز تخمینی هفته آینده‌اند.</p></details>`;
}
function fixtureLabel(x,g,next){
 const f=x.player.schedule?.[g]??(g===next?x.player.fixtures??[]:[]);
 return f.length?f.map(a=>`${esc((!isEN()&&clubs[a.club])||a.club)} (${a.home?'خانه':'خارج'}${Number.isFinite(a.difficulty)?`، سختی ${nf(a.difficulty)} از ۵`:''})`).join(' + '):'بدون بازی ثبت‌شده';
}
function teamAdvice(p,l){
 const d=src[l],a=analyzeTeam(d,l,p.id),classic=l==='classic';
 if(!a)return panel(`آنالیز ${lf[l]}`,empty('برای پیشنهاد قابل اتکا، ترکیب عمومی و برنامه هفته آینده لازم است. اگر مهلت گذشته باشد، آنالیز بعد از انتشار داده هفته جدید برمی‌گردد.'));
 const notes=classic?`${Number.isFinite(a.bank)?`موجودی ثبت‌شده: ${nf(a.bank/10,1)} میلیون. `:''}اختلاف قیمت، بر اساس قیمت بازار است؛ قیمت فروش واقعی، تعداد ترنسفر رایگان و جریمه را در FPL بررسی کن.${a.pool?'':' فهرست ورودی فعلاً محدود به بازیکنان حاضر در ترکیب‌های منتشرشده است.'}`:'نامزدها در ترکیب منتشرشده هیچ تیم لیگ دیده نشده‌اند؛ آزادبودن قطعی و اولویت ویور را در Draft بررسی کن.';
 const captains=classic?`<h3>کاپیتان و نایب</h3>${a.captains.length?`<div class="advice-captains">${a.captains.map((x,i)=>advicePlayer(l,x,i?'☆ نایب‌کاپیتان':'★ کاپیتان','lead',`${nf(x.now,1)} امتیاز تخمینی`)).join('')}</div>`:empty('کاپیتان مطمئنی از ترکیب فعلی پیدا نشد.')}`:'';
 const moves=a.transfers.length?`<ol class="analysis-moves">${a.transfers.map(({out,incoming,cost,gain})=>{
  const delta=`+${nf(gain,1)}`, price=classic&&cost!==null?`${cost>0?'+':''}${nf(cost/10,1)}`:null;
  return `<li class="advice-move"><div class="advice-swap">${advicePlayer(l,out,'↗ خروج','out')}<span class="advice-arrow" aria-hidden="true">←</span>${advicePlayer(l,incoming,'↙ ورود','in')}</div><div class="advice-metrics"><span><span aria-hidden="true">📈 </span><bdi>${delta}</bdi> امتیاز تخمینی</span>${price===null?'':`<span><span aria-hidden="true">💰 </span><bdi>${price}</bdi> میلیون</span>`}</div><details class="advice-explanation"><summary>چرا این پیشنهاد؟</summary><p>این تعویض هم‌پست (${esc(roles[incoming.player.role])}) در افق بررسی، میانگین وزنی امتیاز ترکیب اصلی را حدود <bdi>${delta}</bdi> امتیاز بهتر می‌کند.${price===null?'':` اختلاف قیمت بازار دو بازیکن <bdi>${price}</bdi> میلیون است.`}</p><ul>${a.weeks.map(g=>`<li>هفته ${nf(g)}: ${fixtureLabel(incoming,g,a.next)}</li>`).join('')}</ul></details></li>`;
 }).join('')}</ol>`:empty(!classic&&!a.fullDraft?'برای پیشنهاد ویور، فهرست کامل بازیکنان و ترکیب هر ۹ تیم باید به‌روز شود.':'در داده‌های فعلی، تعویض هم‌پست با بهبود کافی پیدا نشد.');
 const captainReasons=classic&&a.captains.length?`<p>کاپیتان و نایب از ترکیب پیشنهادی، به‌ترتیب امتیاز تخمینی هفته بعد انتخاب شده‌اند:</p><ul>${a.captains.map(x=>`<li>${adviceName(x)}: ${fixtureLabel(x,a.next,a.next)}</li>`).join('')}</ul>`:'';
 return panel(`آنالیز ${lf[l]} · هفته ${nf(a.next)}`,`<div class="analysis-team">${captains}${adviceLineup(a,l)}<h3>${classic?'پیشنهاد ترنسفر':'پیشنهاد ویور یا بازیکن آزاد'}</h3>${moves}<details class="advice-explanation advice-method"><summary>روش محاسبه و نکات مهم</summary>${captainReasons}<p>مدل از فرم، میانگین امتیاز، دقایق بازی، وضعیت حضور، سختی و میزبانی بازی‌ها و امتیاز مورد انتظار رسمی (در صورت وجود) استفاده می‌کند و به هفته‌های نزدیک‌تر وزن بیشتری می‌دهد.</p><p>${notes} پیشنهادها مستقل‌اند، نه یک بسته چندتعویضی.</p><p>مبنای ترکیب: هفته ${nf(a.week)} · هفته‌های بررسی: ${a.weeks.map(x=>nf(x)).join('، ')}</p></details></div>`);
}
function teamPage(p){return p?team(p)+`<section aria-label="آنالیز فانتزی"><h2>آنالیز و پیشنهادهای تیم</h2><div class="split">${leagues.map(l=>teamAdvice(p,l)).join('')}</div></section>`:teams();}
const forecastLeagues=leagues;
function forecastData(){
 const active=Object.fromEntries(leagues.map(l=>[l,Date.parse(src[l]?.teams?.deadline)>Date.now()?src[l]:null]));
 if(leagues.some(l=>predictions.sources?.[l]!==active[l]))predictions={sources:active,rows:predictAll(active)};
 return predictions.rows??{};
}
const forecastWeek=l=>src[l]?.teams?.next;
const chance=x=>`<div class="chance"><b>${nf(x.any,1)}٪</b><meter min="0" max="100" value="${x.any}" aria-label="شانس کسب مدال"></meter></div>`;
function currentMedalOutlook(data,full=false){
 const columns=['مربی','🥇 طلا','🥈 نقره','🥉 برنز','شانس مدال'];
 if(full)return `<section class="panel" id="forecast-current" tabindex="-1"><h2>شانس مدال هفته جاری · همه مربیان</h2><p class="sub">تخمین لایو است و در مدال رسمی اثر ندارد.</p><div class="split">${leagues.map(l=>{const d=data[l],r=medalOutlook(d,src[l]);return panel(`${lf[l]}${d?` · هفته ${nf(d.week)}`:''}`,r?table(columns,r.map(x=>[name(x.p),...x.pct.map(y=>`${nf(y,1)}٪`),chance(x)]),lf[l]):empty('برای تخمین شانس، داده زنده کامل هر ۹ تیم لازم است.'));}).join('')}</div></section>`;
 return forecastBoard('current','رقابت برای سکو','هفتهٔ در جریان',leagues.map(l=>({l,week:data[l]?.week,rows:medalOutlook(data[l],src[l])})), 'برآورد بر پایهٔ امتیاز فعلی و بازی‌های باقی‌مانده است؛ بدون اثر چیپ‌ها و تعویض‌های احتمالی.','forecast/current');
}
function forecastBoard(kind,title,tag,groups,description,link){
 const blocks=groups.map(({l,week,rows})=>{
  const visual=rows?.length?`<ol class="forecast-race">${rows.slice(0,3).map((x,i)=>{
   const total=Math.max(0,Math.min(100,x.any)), pct=x.pct.map(n=>Math.max(0,Math.min(100,n)));
   const details=pct.map((n,j)=>`<span class="forecast-medal medal-${j}" aria-label="${medals[j]}: ${nf(n,1)} درصد"><span aria-hidden="true">${medalIcons[j]}</span> ${nf(n,1)}٪</span>`).join('');
   return `<li class="forecast-runner"><span class="forecast-rank" aria-label="جایگاه ${nf(i+1)}">${nf(i+1)}</span><div class="forecast-runner-body"><div class="forecast-runner-head">${name(x.p)}<div class="forecast-prob"><strong>${nf(total,1)}٪</strong><small>شانس مدال</small></div></div><div class="forecast-track" aria-hidden="true">${pct.map((n,j)=>`<span class="medal-${j}" style="--share:${n}%"></span>`).join('')}</div><div class="forecast-breakdown">${details}</div></div></li>`;
  }).join('')}</ol>`:`<p class="forecast-empty">${kind==='current'?'با رسیدن امتیاز زندهٔ هر ۹ تیم، شانس مدال نمایش داده می‌شود.':'ترکیب‌ها یا برنامهٔ مسابقات برای پیش‌بینی هنوز کامل نیست.'}</p>`;
  return `<section class="forecast-lane"><h3><span class="forecast-league">${lf[l]}</span>${week?`<span class="forecast-week">هفته ${nf(week)}</span>`:''}</h3>${visual}</section>`;
 }).join('');
 return `<section class="forecast-board forecast-${kind}" aria-labelledby="home-forecast-${kind}"><header class="forecast-board-head"><div><p class="forecast-kicker"><span aria-hidden="true"></span>${tag}</p><h2 id="home-forecast-${kind}">${title}</h2><p>${description}</p></div><span class="forecast-orbit" aria-hidden="true">${kind==='current'?'ϟ':'✦'}</span></header><div class="forecast-lanes">${blocks}</div><a class="forecast-board-link" href="#${link}">پیش‌بینی همهٔ مربیان <span aria-hidden="true">←</span></a></section>`;
}
function forecastHome(){
 const rows=forecastData();
 return forecastBoard('next','مدعیان هفتهٔ بعد','نگاه به هفتهٔ بعد',leagues.map(l=>({l,week:forecastWeek(l),rows:rows[l]})),'برآورد بر پایهٔ آخرین ترکیب عمومی، فرم بازیکنان و برنامهٔ مسابقه‌هاست.','forecast');
}
function forecast(){
 const rows=forecastData();
 return heading('پیش‌بینی مدال','شانس طلا، نقره، برنز و کسب هر مدال در هفته بعد.')+liveRegion('forecast')+forecastLeagues.map(l=>{
   const r=rows[l];if(!r)return panel(lf[l],empty('ترکیب‌های رسمی و برنامه هفته آینده هنوز برای این پیش‌بینی کافی نیستند.'));
   return panel(`${lf[l]} · هفته ${nf(forecastWeek(l))}`,table(['مربی','امتیاز مورد انتظار','🥇 طلا','🥈 نقره','🥉 برنز','شانس مدال'],r.map(x=>[name(x.p),nf(x.score,1),...x.pct.map(n=>`${nf(n,1)}٪`),chance(x)]),`پیش‌بینی ${lf[l]}`),`بر پایه تیم‌های هفته ${nf(src[l].teams.week)} · مهلت: ${dt(src[l].teams.deadline)}`);
 }).join('')+panel('روش پیش‌بینی','',`<p>مدل ۵۰۰۰ سناریو بر پایه آخرین ترکیب عمومی، احتمال بازی، فرم و برنامه مسابقه‌ها محاسبه می‌کند. کاپیتان، نایب‌کاپیتان و تعویض نیمکت به‌صورت تقریبی لحاظ می‌شوند.</p><p>تغییرهای منتشرنشده ترکیب، چیپ‌ها و جریمه‌ها در تخمین لحاظ نمی‌شوند.</p>`,true);
}
const select=(key,selected)=>`<label class="control">مربی ${key==='ca'?'اول':'دوم'} <select id="${key}">${roster.map(p=>`<option value="${p.id}"${selected===p.id?' selected':''}>${rawName(p)}</option>`).join('')}</select></label>`;
const sum=(a,b)=>a==null||b==null?null:a+b;
function duelStat(label,vals,dec=0){
 const valid=vals.every(Number.isFinite), floor=valid?Math.min(0,...vals):0, max=valid?Math.max(...vals)-floor:0;
 const width=n=>max>0?100*(n-floor)/max:0;
 return `<div class="duel-row"><div class="duel-line"><strong>${nf(vals[0],dec)}</strong><span>${label}</span><strong>${nf(vals[1],dec)}</strong></div><div class="duel-bars" aria-hidden="true">${vals.map(n=>`<div class="duel-track"><i style="--fill:${width(n)}%"></i></div>`).join('')}</div></div>`;
}
function compare(){
 const p=roster.find(x=>x.id===ca),q=roster.find(x=>x.id===cb),pair=[p,q],t=leagueTables().combined;
 const ok=rounds(src).map(g=>pair.map(x=>({c:score(src,'classic',x,g),d:score(src,'draft',x,g)}))).filter(r=>r.every(a=>Number.isFinite(a.c)&&Number.isFinite(a.d)));
 const indexes=[0,1], aggregate=key=>indexes.map(i=>mean(ok.map(r=>key(r[i]))));
 const match=r=>r[0].c+r[0].d-r[1].c-r[1].d;
 const highlights=[duelStat('امتیاز مدالی',pair.map(x=>gw()?points(t.find(a=>a.p===x).combined):null)),duelStat('میانگین امتیاز هفتگی',aggregate(x=>x.c+x.d),1),duelStat('میانگین کلاسیک',aggregate(x=>x.c),1),duelStat('میانگین درفت',aggregate(x=>x.d),1),duelStat('برد هفتگی رودررو',ok.length?[ok.filter(r=>match(r)>0).length,ok.filter(r=>match(r)<0).length]:[null,null])].join('');
 const profile=`<div class="duel-head">${name(p)}<strong>رودررو</strong>${name(q)}</div>`;
 return heading('مقایسه مربیان','')+`<div class="controls chooser">${select('ca',ca)}${select('cb',cb)}</div>`+panel('آمار مقایسه',p===q?empty('برای مقایسه، دو مربی متفاوت انتخاب کن.'):profile+highlights,ok.length&&p!==q?`مبنای مقایسه: ${nf(ok.length)} هفته با امتیاز هر دو مربی`:'');
}

function chart(p){const data=formHistory(src,p),w=740,h=280;const x=g=>46+(g-1)*660/Math.max(1,data.length-1),y=n=>236-n*2.1;let path='',open=false;for(const {g,index} of data){if(index==null){open=false;continue;}path+=`${open?'L':'M'}${x(g)},${y(index)} `;open=true;}const step=Math.ceil(data.length/10)||1;return panel(`نمودار فرم فصل · ${rawName(p)}`,path?`<div class="chart"><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="نمودار شاخص فرم فصل از صفر تا صد؛ مقادیر در جدول زیر آمده است">${[0,25,50,75,100].map(v=>`<line x1="46" x2="706" y1="${y(v)}" y2="${y(v)}"/><text x="36" y="${y(v)+4}" text-anchor="end">${nf(v)}</text>`).join('')}<path d="${path}"/>${data.map(a=>`${a.index==null?'':`<circle cx="${x(a.g)}" cy="${y(a.index)}" r="4"><title>هفته ${nf(a.g)}: ${nf(a.index,1)}</title></circle>`}${a.g===data.length||(a.g-1)%step===0?`<text x="${x(a.g)}" y="260" text-anchor="middle">${nf(a.g)}</text>`:''}`).join('')}</svg></div><details><summary>مقادیر شاخص به تفکیک هفته</summary>${table(['هفته','فرم از ۱۰۰'],data.map(a=>[nf(a.g),nf(a.index,1)]),'روند فرم فصل')}</details>`:empty('برای این مربی هنوز شاخصی قابل محاسبه نیست.'),'در هر هفته شاخص با حداکثر پنج هفته کامل قبل از آن یا خود آن هفته محاسبه می‌شود. فاصله منحنی یعنی داده کافی نیست.');}
function formPage(p){const data=form(src);return heading('شاخص فرم','فرم اخیر مربیان از ۰ تا ۱۰۰')+(p?chart(p):'')+panel('جدول فرم',table(['مربی','شاخص فرم','صدک اخیر','درصد سکو','ثبات','شتاب'],data.map(r=>[`${name(r.p)} <a class="mini" href="#form/${r.p.id}" aria-label="نمودار فرم فصل ${rawName(r.p)}">⌁ نمودار</a>`,nf(r.index,1),...[r.rec,r.medalRate,r.steady,r.momentum].map(n=>nf(n,1))]),'جدول فرم'),`هفته‌های مبنا: ${data[0]?.weeks.map(x=>nf(x.g)).join('، ')||'—'}`)+panel('روش محاسبه','<p>۵۰٪ صدک امتیاز اخیر با وزن بیشتر برای هفته‌های تازه، ۲۰٪ نرخ حضور روی سکو، ۱۵٪ ثبات و ۱۵٪ شتاب. چیپ‌ها و جریمه‌ها در این شاخص اثر ندارند.</p>');}
function recordPage(){
 const gs=rounds(src),t=leagueTables(),labels=['بالاترین امتیاز هفته','پایین‌ترین امتیاز هفته','بهترین میانگین','بیشترین طلا'];
 const best=(data,min=false,unit='امتیاز')=>{
   const rows=data.filter(r=>Number.isFinite(r.s));
   if(!rows.length)return '<strong>—</strong>';
   const m=(min?Math.min:Math.max)(...rows.map(r=>r.s));
   const holders=rows.filter(r=>r.s===m).map(r=>`<li>${name(r.p)}${r.g?` <small>· هفته ${nf(r.g)}</small>`:''}</li>`).join('');
   return `<strong>${nf(m,1)}</strong><small>${unit}</small><ul>${holders}</ul>`;
 };
 const cards=[...leagues,'combined'].map(k=>{
   const data=gs.flatMap(g=>roster.map(p=>({p,g,s:k==='combined'?sum(score(src,'classic',p,g),score(src,'draft',p,g)):score(src,k,p,g)})));
   const val=[best(data),best(data,true),best(roster.map(p=>({p,s:mean(data.filter(r=>r.p===p&&r.s!=null).map(r=>r.s))}))),gw()?best(t[k].map(r=>({p:r.p,s:r[k][0]})),false,'طلا'):'<strong>—</strong>'];
   return `<section class="panel record-card"><h2>${lf[k]}</h2><dl>${labels.map((label,i)=>`<div class="record-stat"><dt>${label}</dt><dd>${val[i]}</dd></div>`).join('')}</dl></section>`;
 });
 const complete=gs.map(g=>weekly(src,g)).filter(w=>leagues.every(l=>w.complete[l]));
 const streaks=roster.map(p=>{let streak=0,max=0,both=0,none=0;for(const g of gs){const w=weekly(src,g,ledger);if(!leagues.every(l=>w.complete[l])){streak=0;continue;}const n=leagues.filter(l=>w.effective[l].get(p.id)!=null).length;streak=n?streak+1:0;max=Math.max(streak,max);both+=n===2;none+=n===0;}return {p,max,both,none};});
 return heading('رکوردهای فصل','رکوردهای امتیاز و مدال‌گیری')+`<div class="record-grid">${cards.join('')}</div><p class="record-caption">رکوردهای هفته‌ای که هنوز نهایی نشده ممکن است تغییر کنند.</p>`+panel('روند مدال‌گیری',complete.length?`<details><summary>نمایش آمار همه مربیان</summary>${table(['مربی','رکورد مدال پیاپی','مدال در هر دو لیگ','هفته بدون مدال'],streaks.sort((a,b)=>b.max-a.max||b.both-a.both).map(r=>[name(r.p),nf(r.max),nf(r.both),nf(r.none)]),'روند مدال‌گیری')}</details>`:empty('هنوز داده کافی نیست.'));
}

function history(){const hist=x=>isEN()?x:x.split(' vs ').map(y=>historyNames[y]??y).join(' مقابل ');return heading('تالار افتخار','قهرمانان دوره‌های قبل و رکوردهای تاریخی ثبت‌شده لیگ.')+panel('قهرمانان دوره‌ها',table(['فصل (شمسی)','کلاسیک','رودررو','درفت','جام حذفی','جام جهانی','یورو'],champions.map(r=>[digits(r[0]),...r.slice(1).map(x=>esc(x?hist(x):'—'))]),'قهرمانان دوره‌ها'))+panel('رکوردهای تاریخی',table(['رکورد','مربی','امتیاز یا تعداد'],records.flatMap((r,i)=>/margin$/i.test(r[2])?[]:[[isEN()?r[0]:historyRecords[i],esc(hist(r[1])),isEN()?esc(r[2]):digits(r[2])]]),'رکوردهای تاریخی'));}
const chipLabels=['ارتقا','آینه','دوئل طلا','دوئل نقره','نجات‌بخش'];
function validate(x){if(!x||!Array.isArray(x.entries)||!x.status||typeof x.status!=='object'||Array.isArray(x.status))throw Error('ساختار دفتر ثبت معتبر نیست.');for(const a of x.entries)if(!a||!roster.some(p=>p.id===a.player)||!(a.gw===null||(Number.isInteger(a.gw)&&a.gw>=1&&a.gw<=38))||!['classic','draft','shared'].includes(a.league)||!Array.isArray(a.delta)||a.delta.length!==3||!a.delta.every(n=>Number.isSafeInteger(n)&&Math.abs(n)<=99)||typeof a.note!=='string')throw Error('یکی از ردیف‌های تغییر مدال معتبر نیست.');for(const [id,s] of Object.entries(x.status))if(!roster.some(p=>p.id===id)||!s||typeof s.used!=='string'||!/^[AMDXS]*$/.test(s.used)||!Array.isArray(s.gambits)||s.gambits.length!==3||!s.gambits.every(v=>['unused','success','failed'].includes(v)))throw Error('وضعیت چیپ یا گمبیت معتبر نیست.');   const idSet=new Set(roster.map(p=>p.id)),seen=new Set();
   if(Object.hasOwn(x,'mirrors')){
     if(!Array.isArray(x.mirrors))throw Error('فهرست میرر معتبر نیست.');
     for(const m of x.mirrors){
       if(!m||!idSet.has(m.player)||!idSet.has(m.target)||m.player===m.target||!Number.isInteger(m.gw)||m.gw<1||m.gw>38||seen.has(`${m.gw}:${m.player}`))throw Error('یکی از ردیف‌های میرر معتبر نیست.');
       seen.add(`${m.gw}:${m.player}`);
     }
   }
   return x;
}
 function archiveResult(c){
 if(c.historicalSavior)return `<p>${c.historicalSavior==='won'?'موفق · 🥇 یک طلا':'ناموفق · بدون مدال'}</p>`;
 return c.outcome?chipCardGrid([c],archivePerson):empty('جزئیات نتیجه هنوز در دسترس نیست.');
}
const usageKey=(p,type)=>`usage-${p.id}-${type}`;
const archiveFilter={player:'',type:''};
const archivePerson=id=>{const p=roster.find(p=>p.id===id);return p?`<span class="archive-person"><span aria-hidden="true">${p.flag}</span> ${esc(rawName(p))}</span>`:'مربی نامشخص';};
function applyArchiveFilters(){
 const area=$('#chip-archive');if(!area)return;
 const visible=[...area.querySelectorAll('[data-archive-card]')].filter(card=>{
  card.hidden=!!((archiveFilter.player&&![card.dataset.player,card.dataset.opponent].includes(archiveFilter.player))||(archiveFilter.type&&archiveFilter.type!==card.dataset.type));
  return !card.hidden;
 }).length;
 $('#archive-empty').hidden=visible>0;
}
function chipArchive(cards){
 const option=(id,label,value)=>`<option value="${esc(id)}"${id===value?' selected':''}>${esc(label)}</option>`;
 const filters=`<div class="archive-filters" role="group" aria-label="فیلترهای آرشیو"><label for="archive-player">مربی <select id="archive-player" aria-controls="archive-cards">${option('','همه مربی‌ها',archiveFilter.player)}${roster.map(p=>option(p.id,`${p.flag} ${rawName(p)}`,archiveFilter.player)).join('')}</select></label><label for="archive-type">نوع چیپ <select id="archive-type" aria-controls="archive-cards">${option('','همه چیپ‌ها',archiveFilter.type)}${Object.entries(chipRules).map(([id,rule])=>option(id,rule[1],archiveFilter.type)).join('')}</select></label></div>`;
 const documented=cards.map(c=>{const key=esc(archiveKey(c));return `<details class="chip-archive-week" id="${key}" data-disclosure="${key}" data-archive-card data-player="${esc(c.player)}" data-opponent="${esc(c.opponent??'')}" data-type="${esc(c.type)}"><summary>${archivePerson(c.player)}${c.opponent?` در برابر ${archivePerson(c.opponent)}`:''} · ${c.gw==null?'هفته نامشخص':`هفته ${nf(c.gw)}`} · ${esc(chipRules[c.type]?.[1]??'چیپ نامشخص')}</summary>${archiveResult(c)}</details>`;}).join('');
 const {id}=getRoute();
 const [,player,type]=/^usage-([a-z]+)-([A-Z0-9]+)$/.exec(id??'')??[];
 const p=roster.find(p=>p.id===player);
 const active=publishedActiveCards().find(c=>c.player===player&&c.type===type);
 const used=p&&((ledger.status[p.id]?.used??p.used).includes(type)||(type?.startsWith('G')&&['success','failed'].includes(ledger.status[p.id]?.gambits?.[+type[1]-1])));
 const notice=p&&Object.hasOwn(chipRules,type)?`<div id="${usageKey(p,type)}" tabindex="-1" class="callout"><strong>${archivePerson(p.id)} · ${chipRules[type][1]}</strong>${active?`<p>فعال در هفته ${nf(active.gw)}</p>${chipCardGrid([active],archivePerson)}`:`<p>${used?'چیپ مصرف شده ولی نتیجه آن در آرشیو ثبت نشده است.':'هنوز نتیجه‌ای برای این چیپ ثبت نشده است.'}</p>`}</div>`:'';
 return `<section class="panel" id="chip-archive" tabindex="-1"><h2>آرشیو نتایج چیپ‌ها</h2>${notice}${filters}<div id="archive-cards">${documented}</div><p id="archive-empty" class="sub" role="status" hidden>${cards.length?'با این فیلترها نتیجه‌ای پیدا نشد.':'هنوز نتیجه نهایی قابل نمایش نیست.'}</p></section>`;
}
function chips(){
 const active=publishedActiveCards(), cards=archivedChipCards(src,settledChipCards());
 const usedLink=(p,type,text,cls='')=>{const card=cards.find(c=>c.player===p.id&&c.type===type);return `<a class="chip-usage${cls?' '+cls:''}" href="#chips/${card?archiveKey(card):usageKey(p,type)}">${text}</a>`;};
 const usage=(p,c)=>{const row=active.find(a=>a.player===p.id&&a.type===c);return row?`<a class="chip-usage badge green" href="#chips/${usageKey(p,c)}">فعال · هفته ${nf(row.gw)}</a>`:null;};
 const types=[...'AMDXS'],gambits=['G1','G2','G3'];
 return heading('چیپ‌ها و گمبیت‌ها','')+`<div class="controls chooser">${btn('request','درخواست چیپ')}</div>`+chipGuide()+panel('وضعیت چیپ‌ها',table(['مربی',...types.map(c=>chipLink(c))],roster.map(p=>[name(p),...types.map(c=>usage(p,c)??(cards.some(x=>x.player===p.id&&x.type===c)||(ledger.status[p.id]?.used??p.used).includes(c)?usedLink(p,c,'استفاده شده','badge green'):usedLink(p,c,'استفاده نشده')))]),'وضعیت چیپ'))+panel('وضعیت گمبیت‌ها',table(['مربی',...gambits.map(c=>chipLink(c))],roster.map(p=>{const s=ledger.status[p.id]?.gambits??['unused','unused','unused'];return [name(p),...s.map((x,i)=>usage(p,gambits[i])??usedLink(p,gambits[i],x==='success'?'موفق':x==='failed'?'ناموفق':s.slice(0,i).includes('failed')?'بسته':s.slice(0,i).every(y=>y==='success')?'قابل استفاده':'قفل تا موفقیت مرحله قبل'))];}),'وضعیت گمبیت'))+chipArchive(cards);
}
function accept(l,d,mode){if(!validLeague(d,l)||!canReplace(d,src[l]))return false;if(src[l]&&Date.parse(src[l].at)===Date.parse(d.at)&&modes[l]===mode)return true;src[l]=d;modes[l]=mode;return true;}
const renderers={home,medals:medalPage,weeks,teams,team:teamPage,forecast,compare,form:formPage,records:recordPage,chips,request:chipRequestPage,history};
function sourceUI(){
 const checks=notices?.leagues;
 const issue=networkError||relayIssue||leagues.some(l=>['failed','kept'].includes(checks?.[l]?.state));
 const hasSaved=leagues.some(l=>src[l]);
 const checked=notices?.checkedAt;
 const status=$('#sources');
 status.classList.toggle('feed-warning',issue||ledgerIssue);
 const label=issue?(hasSaved?'در حال نمایش آخرین نتایج ذخیره‌شده':'دریافت نتایج ناموفق بود'):ledgerIssue?'داده مدال‌ها ناقص است':checked?`آخرین بررسی خودکار: ${dt(checked)}`:hasSaved?'نتایج منتشرشده':'در انتظار نتایج';
 if(status.textContent!==tr(label))status.textContent=tr(label);
}
function render(){
 const {r,p}=getRoute(),active=r==='team'?'teams':r;
 $('#nav').innerHTML=Object.entries(routes).map(([id,[icon,label]])=>`<a href="#${id}"${id===active?' aria-current="page"':''}><span aria-hidden="true">${icon}</span>${tr(label)}</a>`).join('');
 $('#view').innerHTML=renderers[r](p);translateDOM($('#view'));sourceUI();paintLive();
 if(r==='chips')applyArchiveFilters();
}
function rerender(){
 const focus=document.activeElement?.id, open=new Set([...document.querySelectorAll('#view details[open]')].map(e=>e.id||e.dataset.disclosure).filter(Boolean));
 render();
 for(const e of document.querySelectorAll('#view details'))if(open.has(e.id||e.dataset.disclosure))e.open=true;
 if(['gw','ca','cb','archive-player','archive-type'].includes(focus))document.getElementById(focus)?.focus({preventScroll:true});
}
async function refresh(first=false){
 if(busy)return;
 busy=true;const b=$('#refresh');b.disabled=true;b.textContent=tr('در حال بررسی…');
 try{
   const wasLive=liveState();
   const [snap,status,adj,seed]=await Promise.allSettled([read('./data/results.json'),read('./data/feed-status.json'),first?read('./data/adjustments.json'):Promise.resolve(null),first?read('./data/player-profiles.json'):Promise.resolve(null)]);
   if(seed.status==='fulfilled'&&seed.value)profileSeed=seed.value;
   let changed=false;
   networkError=snap.status!=='fulfilled';
   if(!networkError){
     for(const l of leagues){const prior=src[l];accept(l,snap.value[l],'snapshot');changed||=prior!==src[l];}
     networkError=!leagues.some(l=>src[l]);
   }
   if(status.status==='fulfilled'&&status.value?.leagues)notices=status.value;
   if(first){
     try{if(adj.status!=='fulfilled')throw adj.reason; const saved=validate(adj.value); if(!serverLedger){ledger=saved;ledgerIssue=false;}}catch{if(!serverLedger)ledgerIssue=true;}
     loaded=true;
   }
   if(config.relay){
     const responses=await Promise.allSettled(leagues.map(l=>fetchLeague(l,config.relay,{browser:true,previous:src[l]})));
     relayIssue=false;
     for(const [i,l] of leagues.entries()){
       const r=responses[i],prior=src[l];
       if(r.status==='fulfilled'&&accept(l,r.value,'relay'))changed||=prior!==src[l];else relayIssue=true;
     }
   }
   if(getRoute().r!=='request'||first) {if(first||changed||wasLive!==liveState())rerender();else sourceUI();}else sourceUI();
   if(first&&/^(#chips\/|#forecast\/current)/.test(location.hash))locationFocus();
 }finally{busy=false;b.disabled=false;b.textContent=tr('↻ به‌روزرسانی');}
}

const hidePhoto=e=>{const img=e.target;if(!img.matches?.('[data-player-photo]'))return;if(!img.dataset.retried){img.dataset.retried='1';img.src=`https://resources.premierleague.com/premierleague/photos/players/250x250/p${img.dataset.playerPhoto}.png`;}else img.hidden=true;};
$('#view').addEventListener('toggle',e=>{
 const d=e.target;
 if(!d.isConnected||!d.matches?.('[data-live-fixture]'))return;
 if(d.open)expandedFixtures.add(d.dataset.liveFixture);else expandedFixtures.delete(d.dataset.liveFixture);
},true);
$('#view').addEventListener('error',hidePhoto,true);
$('#view').addEventListener('change',e=>{
 const {id,value}=e.target;
 if(id==='archive-player'||id==='archive-type'){archiveFilter[id==='archive-player'?'player':'type']=value;applyArchiveFilters();return;}
 if(id==='gw')gwSelection=value?+value:null;else if(id==='ca')ca=value;else if(id==='cb')cb=value;else return;
 render();document.getElementById(id)?.focus({preventScroll:true});
});
function locationFocus(){
 const {r,id}=getRoute(),focus=r==='chips'?(id==='archive'?'chip-archive':/^(archive|usage)-/.test(id??'')?id:Object.hasOwn(chipRules,id)?`rule-${id}`:null):r==='forecast'&&id==='current'?'forecast-current':null;
 const target=focus&&document.getElementById(focus);
 if(target){
  if(target.matches('[data-archive-card]')&&target.hidden){
   if(archiveFilter.player&&![target.dataset.player,target.dataset.opponent].includes(archiveFilter.player))archiveFilter.player=$('#archive-player').value='';
   if(archiveFilter.type&&archiveFilter.type!==target.dataset.type)archiveFilter.type=$('#archive-type').value='';
   applyArchiveFilters();
  }
  if(target.matches('details'))target.open=true;target.scrollIntoView({block:'start'});(target.querySelector('summary')??target).focus({preventScroll:true});return;
 }
 window.scrollTo(0,0);$('#main').focus({preventScroll:true});
}
$('#view').addEventListener('click',e=>{const b=e.target.closest('[data-profile]');if(b){const [l,id]=b.dataset.profile.split('/');playerProfile(l,+id);}const incident=e.target.closest('[data-fixture-profile]');if(incident){const item=fixtureProfiles.get(incident.dataset.fixtureProfile);if(item)playerProfile(item.l,item.id,item);}const a=e.target.closest('a[href]');if(a&&a.getAttribute('href')===location.hash&&/^(#chips\/|#forecast\/current)/.test(location.hash))locationFocus();});
const profile=$('#player-profile');
profile.addEventListener('error',hidePhoto,true);
profile.addEventListener('click',e=>{if(e.target===profile)profile.close();});
translateDOM(document.body);
const closeNav=()=>{$('#nav-toggle').setAttribute('aria-expanded','false');$('#nav').classList.remove('open');};$('#nav-toggle').addEventListener('click',()=>{const open=$('#nav').classList.toggle('open');$('#nav-toggle').setAttribute('aria-expanded',String(open));});$('#refresh').addEventListener('click',()=>{refresh(!loaded);refreshLive();});window.addEventListener('hashchange',()=>{if(location.hash==='#main')return;closeNav();render();locationFocus();});
bindChipForms();
setupChipService((next,form)=>{
 if(next){try{ledger=validate(next);serverLedger=true;ledgerIssue=false;}catch{ledgerIssue=true;}}
 if(form||getRoute().r!=='request')rerender();
});
refresh(true);refreshLive();
setInterval(()=>{if(!document.hidden)refresh(!loaded);},config.refresh);
setInterval(()=>{if(!document.hidden)refreshLive();},65_000);
setInterval(()=>{if(!document.hidden&&getRoute().r==='home')paintLive();},20_000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){paintLive();refresh(!loaded);refreshLive();}});
