import {config,roster,leagues,medalIcons,special,points,score,podium,rounds,weekly,medalTables,mean,form} from './engine.mjs';
import {fetchLeague,validLeague,canReplace} from './source.mjs';
import {CHIP_API} from './chip-config.mjs';
import {liveLeague,readLive,retainCompleteLive,liveBadge as provisional} from './live-client.mjs?v=pitch-1';
import {medalOutlook} from './live-insights.mjs?v=live-2';
import {champions,records} from './archive.mjs';
import {names,countries,leaguesFA as lf,medals,clubs,players,teamNames,roles,historyNames,historyRecords} from './fa.mjs';
import {predictAll,formHistory} from './models.mjs?v=analysis-1';
import {analyzeTeam} from './team-analysis.mjs?v=analysis-1';
import {setupChipService,bindChipForms,chipHome,chipRequestPage,chipLiveCards} from './chip-ui.mjs?v=mirror-savior-1';
const $=s=>document.querySelector(s), esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf=(n,d=0)=>Number.isFinite(n)?n.toLocaleString('fa-IR',{maximumFractionDigits:d}):'—', signed=n=>n>0?`+${nf(n)}`:nf(n);
const dt=x=>Number.isFinite(Date.parse(x))?new Date(x).toLocaleString('fa-IR',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Tehran'}):'—';
const digits=x=>String(x).replace(/[0-9]/g,n=>'۰۱۲۳۴۵۶۷۸۹'[n]);
const name=p=>`<a class="person" href="#team/${p.id}" title="نمایش تیم ${names[p.id]}"><span aria-hidden="true">${p.flag}</span> ${names[p.id]}</a>`;
const rawName=p=>names[p.id];
const routes={home:['⌂','نمای کلی'],medals:['◈','جدول مدال‌ها'],weeks:['▦','نتایج هفته‌ها'],teams:['⚽','تیم‌ها و آنالیز'],forecast:['◉','پیش‌بینی مدال'],compare:['⇄','مقایسه'],form:['⌁','شاخص فرم'],records:['◆','رکوردهای فصل'],chips:['✧','چیپ‌ها و گمبیت‌ها'],request:['✦','درخواست چیپ'],history:['▤','تالار افتخار']};
const heading=(s,d)=>`<div class="heading"><p class="eyebrow">المپیک فانتزی شمال</p><h1>${s}</h1>${d?`<p>${d}</p>`:''}</div>`;
const panel=(t,b,s='')=>`<section class="panel"><h2>${t}</h2>${s?`<p class="sub">${s}</p>`:''}${b}</section>`;
const empty=s=>`<p class="empty">${s}</p>`;
const badge=(s,c='')=>`<span class="badge ${c}">${s}</span>`;
const btn=(to,s)=>`<a class="button" href="#${to}">${s} ←</a>`;
const table=(h,rows,caption)=>`<div class="table" tabindex="0" role="region" aria-label="${caption}"><table><thead><tr>${h.map(x=>`<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(x=>`<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const med=i=>i==null?'—':`<span title="${medals[i]}" aria-label="${medals[i]}">${medalIcons[i]}</span>`;
const read=async path=>{const r=await fetch(path,{cache:'no-cache',signal:AbortSignal.timeout(14_000)});if(!r.ok)throw Error('دریافت فایل ناموفق بود.');return r.json();};
let src={},modes={},notices=null,ledger={entries:[],status:{}},ledgerIssue=false,networkError=false,relayIssue=false,busy=false,loaded=false,gwSelection=null,ca='amirreza',cb='amirali';
let serverLedger=false;
let predictions={};
let liveFeed=null,liveBusy=false,liveChecked=false;
const liveMarkup=new WeakMap();
const gw=()=>Math.max(0,...rounds(src));
const getRoute=()=>{const [r,id]=location.hash.slice(1).split('/');return {r:r==='team'||(r==='form'&&id)?r:Object.hasOwn(routes,r)?r:'home',p:roster.find(p=>p.id===id)};};
const leagueTables=()=>medalTables(src,ledger);
const isLive=(g,l=undefined)=>(l?[l]:leagues).some(k=>{
 const d=src[k],check=notices?.leagues?.[k];
 if(!d||d.current!==g||!d.events.some(e=>e.id===g&&e.finished===false)||networkError||['kept','failed'].includes(check?.state))return false;
 const checked=check?.week===g&&['updated','unchanged'].includes(check.state)?notices.checkedAt:null;
 const latest=Math.max(Date.parse(d.at),Date.parse(checked)||0);
 return Date.now()-latest<24*60*60*1000;
});
const liveState=()=>leagues.map(l=>isLive(gw(),l)).join();
const liveMark=()=>`<span class="live" title="آخرین داده منتشرشده رسمی؛ این امتیاز هنوز نهایی نیست">رسمی · نهایی نشده</span>`;
function medalTable(k,list){return table(['رتبه','مربی','🥇 طلا','🥈 نقره','🥉 برنز','امتیاز مدالی'],list.map(r=>[nf(r.rank),name(r.p),...r[k].map(x=>`<span class="${x<0?'negative':''}">${nf(x)}</span>`),`<strong>${nf(points(r[k]))}</strong>`]),`جدول ${lf[k]}`);}
function podiumBox(l,w,g){
 const rows=w.table[l].filter(x=>x.medal!=null);
 return panel(`سکوی ${lf[l]}`,rows.length?`<ol class="podium">${rows.map(x=>`<li><span class="medal">${med(x.medal)}</span><div>${name(x.p)}<small>${medals[x.medal]}</small></div><strong>${nf(x.score)} <small>امتیاز</small></strong></li>`).join('')}</ol>`:empty('هنوز امتیازی برای این هفته منتشر نشده.'),!w.complete[l]?'داده ناقص است.':`هفته ${nf(g)}${w.finished?' · نهایی':''}`);
}
function livePanel(l,d){
 if(!d){const g=gw();return podiumBox(l,weekly(src,g,ledger),g);}
 const label=`${lf[l]} · هفته ${nf(d.week)}`, title=`سکوی موقت ${label} ${provisional()}`;
 const all=roster.filter(p=>d.teams[p.id]).map(p=>({p,score:d.teams[p.id].score}));
 const complete=all.length===roster.length;
 const rows=complete?podium(all):all.sort((a,b)=>b.score-a.score);
 const desc=complete?'':'داده بعضی تیم‌ها هنوز نرسیده؛ مدال موقت تا تکمیل داده نمایش داده نمی‌شود.';
 if(complete)return panel(title,`<ol class="podium">${rows.filter(x=>x.medal!=null).map(x=>`<li><span class="medal">${med(x.medal)}</span><div>${name(x.p)}<small>${medals[x.medal]}</small></div><strong>${nf(x.score)} <small>امتیاز</small></strong></li>`).join('')}</ol>${btn('weeks','همه امتیازها')}`);
 return panel(`${label} ${provisional()}`,table(['مربی','امتیاز زنده'],rows.slice(0,3).map(x=>[name(x.p),`<strong>${nf(x.score)}</strong>`]),label)+btn('weeks','همه امتیازها'),desc);
}
const liveRegion=mode=>`<div data-live-region="${mode}"></div>`;
function updateRegion(box,html){if(box&&liveMarkup.get(box)!==html){box.innerHTML=html;liveMarkup.set(box,html);}}
function paintLive(){
 const box=$('[data-live-region]');if(!box)return;
 const mode=box.dataset.liveRegion,{p}=getRoute();
 const data=Object.fromEntries(leagues.map(l=>[l,liveLeague(liveFeed,src[l],l)]));
 if(mode==='team'){updateRegion(box,`<div class="split">${leagues.map(l=>teamLineup(l,p,data[l])).join('')}</div>`);return;}
 if(mode==='weeks'){paintWeeks(box,data);return;}
 if(mode==='chips'){updateRegion(box,chipLiveCards(data));return;}
 const active=leagues.some(l=>data[l]);
 const failed=liveChecked&&(!liveFeed||leagues.some(l=>liveFeed.leagues?.[l]?.state==='unavailable'));
 const status=failed?`<p class="sub">${active?'داده زنده یکی از لیگ‌ها در دسترس نیست؛ برای آن لیگ آخرین نتایج رسمی نمایش داده می‌شود.':'داده زنده در دسترس نیست؛ آخرین نتایج رسمی نمایش داده می‌شود.'}</p>`:'';
 updateRegion(box,status+`<div class="split">${leagues.map(l=>livePanel(l,data[l])).join('')}</div>`+currentMedalOutlook(data));
 updateRegion($('[data-chip-live]'),chipLiveCards(data,null,{home:true}));
}
async function refreshLive(){
 if(liveBusy)return;
 liveBusy=true;
 try{liveFeed=retainCompleteLive(liveFeed,await readLive(CHIP_API),src);liveChecked=true;paintLive();}finally{liveBusy=false;}
}
function hunger(w,g,homeView=false){
 if(!leagues.every(l=>w.complete[l]))return empty('جریمه پس از تکمیل امتیازهای هر دو لیگ محاسبه می‌شود.');
 const status=w.finished?'نهایی: ':homeView?'':'موقت: ';
 return `<p>${status}کسر یک ${medals[special[g]]}</p><p class="name-list">${w.hunger.map(name).join(' · ')||'کسی جریمه نشده.'}</p>`;
}
function home(){
 const g=gw(),w=weekly(src,g,ledger),t=leagueTables();
 return `<section class="hero"><div><p class="eyebrow">فانتزی لیگ برتر انگلیس</p><h1>المپیک فانتزی <em>شمال</em></h1><p>دو لیگ، یک رقابت برای مدال.</p><div class="badges">${badge(g?`آخرین هفته رسمی ${nf(g)}`:'در انتظار نتایج','week-badge')}${g&&isLive(g)?liveMark():''}</div></div><img src="./logo.svg?v=draft-theme-1" alt="" width="170" height="170"></section>${chipHome(src)}${liveRegion('home')}${g in special?panel('هانگرگیم ویک',hunger(w,g,true)):''}${panel('صدر جدول مجموع',g?medalTable('combined',t.combined.filter(r=>r.rank<=3))+btn('medals','همه جدول‌ها'):empty('هنوز نتایجی بارگذاری نشده.'))}${forecastHome()}`;
}
function medalPage(){
 const t=leagueTables(),g=gw(),w=weekly(src,g);
 return heading('جدول مدال‌ها','طلا ۴، نقره ۲، برنز ۱ امتیاز. در امتیاز برابر، اول تعداد طلا، بعد نقره و برنز رتبه را تعیین می‌کند.')+(g?`<p class="callout">تا هفته ${nf(g)}${w.finished?'':'؛ نتیجه هفته جاری هنوز نهایی نشده.'}</p>`:empty('هنوز نتایجی بارگذاری نشده.'))+['combined',...leagues].map(k=>panel(`جدول ${lf[k]}`,medalTable(k,t[k]))).join('');
}
function weeklyChips(g,w){
 const entries=ledger.entries.filter(a=>a.gw===g),mirrors=(ledger.mirrors??[]).filter(a=>a.gw===g);
 if(!entries.length&&!mirrors.length)return empty('برای این هفته نتیجه چیپی ثبت نشده.');
 const mirrorRows=mirrors.map(m=>`<li><span>${name(roster.find(p=>p.id===m.player))} <small>· میرر روی ${name(roster.find(p=>p.id===m.target))}</small></span><strong>${leagues.map(l=>`${lf[l]}: ${w.complete[l]?med(w.effective[l].get(m.player)):'در انتظار نتایج'}`).join(' · ')}</strong></li>`).join('');
 const chipResult=delta=>delta.map((n,i)=>n?`<bdi>${signed(n)}</bdi> ${medals[i]}`:'').filter(Boolean).join('، ')||'بدون تغییر مدال';
 return `<ul class="chip-week">${mirrorRows}${entries.map(a=>`<li><span>${name(roster.find(p=>p.id===a.player))}${typeof a.chip==='string'&&a.chip.trim()?` <small>· ${esc(a.chip.trim())}</small>`:''}</span><strong>${chipResult(a.delta)}</strong></li>`).join('')}</ul>`;
}
function paintWeeks(box,data){
 const all=[...new Set([...rounds(src),...leagues.map(l=>data[l]?.week).filter(Boolean),...(gwSelection?[gwSelection]:[])])].sort((a,b)=>b-a);
 const g=gwSelection??all[0],w=weekly(src,g,ledger),hasMirror=(ledger.mirrors??[]).some(m=>m.gw===g);
 updateRegion($('[data-week-picker]'),all.length?`<label class="control chooser">هفته <select id="gw"><option value=""${gwSelection==null?' selected':''}>آخرین هفته در دسترس</option>${all.map(x=>`<option value="${x}"${x===gwSelection?' selected':''}>هفته ${nf(x)}</option>`).join('')}</select></label>`:'');
 if(!g){updateRegion(box,empty('هنوز نتایج هفتگی در دسترس نیست.'));return;}
 const shown=leagues.map(l=>{
  const d=data[l],live=d?.week===g;
  const seen=live?roster.filter(p=>d.teams[p.id]).map(p=>({p,score:d.teams[p.id].score})):w.table[l];
  const complete=live?seen.length===roster.length:w.complete[l];
  const rows=live?(complete?podium(seen):seen.sort((a,b)=>b.score-a.score)):seen;
  const mirror=!live&&hasMirror;
  const cols=['مربی','امتیاز فانتزی',live?'مدال موقت':'مدال پایه',...(mirror?['مدال پس از میرر']:[])];
  const cells=[...rows,...roster.filter(p=>!rows.some(x=>x.p===p)).map(p=>({p}))].map(x=>[name(x.p),nf(x.score),med(x.medal),...(mirror?[complete?med(w.effective[l].get(x.p.id)):'—']:[])]);
  const state=live?provisional():src[l]?.events?.some(e=>e.id===g&&e.finished)&&complete?'نتیجه نهایی':complete?'آخرین نتیجه رسمی · نهایی نشده':'';
  return panel(`${lf[l]} · هفته ${nf(g)}${live?` ${state}`:''}`,table(cols,cells,`نتایج ${lf[l]}`),!complete?(live?'داده بعضی تیم‌ها هنوز نرسیده؛ مدال موقت پس از تکمیل داده نمایش داده می‌شود.':'نتیجه بعضی تیم‌ها هنوز منتشر نشده.'):live?'':state);
 }).join('');
 const liveChips=chipLiveCards(data,g);
 updateRegion(box,`<div class="split">${shown}</div>${g in special?panel('هانگرگیم ویک',hunger(w,g)):''}${liveChips||panel('چیپ‌های زده‌شده در این هفته',weeklyChips(g,w))}`);
}
function weeks(){return heading('نتایج هفته‌ها','')+'<div data-week-picker></div>'+liveRegion('weeks');}
function teams(){return heading('تیم‌ها و آنالیز','مربی را انتخاب کن تا ترکیب رسمی، پیشنهاد تعویض و ترکیب هفته بعد را در کلاسیک و درفت ببینی.')+`<div class="team-grid">${roster.map(p=>`<a class="team-card" href="#team/${p.id}"><span>${p.flag}</span><strong>${rawName(p)}</strong><small>${countries[p.id]} ←</small></a>`).join('')}</div>`;}

function teamLabel(s,l,p){if(!s.name)return '';if(l==='draft'&&/(Norway|France|Virgin islands|Ivory coast|Syria|Sweden|Georgia|Curacao|Guatemala)/i.test(s.name))return countries[p.id];return teamNames[s.name]??digits(s.name);}
function playerPortrait(code){
 const image=/^\d{1,9}$/.test(code??'')?`<img src="https://resources.premierleague.com/premierleague/photos/players/110x140/p${code}.png" width="55" height="70" alt="" loading="lazy" decoding="async" data-player-photo>`:'';
 return `<span class="portrait" aria-hidden="true"><span class="portrait-placeholder">⚽</span>${image}</span>`;
}
function teamLineup(l,p,d){
 const t=src[l]?.teams,s=t?.squads?.[p.id],live=d?.teams[p.id];
 if(!live&&!s)return panel(lf[l],empty('ترکیب رسمی قابل نمایش نیست.'));
 const lineup=live?.lineup??s.picks.map(x=>({...t.players[x.id],...x}));
 const label=x=>esc(players[x.name]??x.name??'—');
 const row=(xs,bench=false)=>xs.length?`<div class="pitch-row${bench?' pitch-bench':''}">${xs.map(x=>`<div class="shirt ${x.c?'captain':''}">${playerPortrait(x.photo??t?.players?.[x.id]?.photo)}${x.c||x.v?`<span class="pitch-armband" title="${x.c?'کاپیتان':'نایب‌کاپیتان'}">${x.c?'★':'☆'}</span>`:''}<b>${label(x)}</b>${live?`<small class="pitch-points" title="امتیاز بازیکن${x.multiplier>1?` با ضریب ${nf(x.multiplier)}`:''}${x.multiplier===0?'؛ فعلاً در جمع تیم نیست':''}">${nf(x.points*(x.multiplier||1))}${x.multiplier===0?'*':''}</small>`:''}</div>`).join('')}</div>`:'';
 const bench=lineup.filter(x=>x.pos>11);
 const field=roles.slice(1).map((_,i)=>row(lineup.filter(x=>x.pos<=11&&x.role===i+1))).join('');
 const rows=(arr)=>arr.map(x=>[`<b>${label(x)}</b>${x.c?` ${badge('کاپیتان','gold')}`:x.v?` ${badge('نایب‌کاپیتان')}`:''}`,esc(roles[x.role]??'—'),esc(clubs[x.club]??x.club??'—')]);
 const official=!live?`<h3>ترکیب اصلی</h3>${table(['بازیکن','پست','باشگاه'],rows(lineup.filter(x=>x.pos<=11)),`ترکیب اصلی ${lf[l]}`)}<h3>نیمکت</h3>${row(bench,true)}${table(['بازیکن','پست','باشگاه'],rows(bench),`نیمکت ${lf[l]}`)}`:'';
 return panel(`${lf[l]}${live?` · هفته ${nf(d.week)} ${provisional()}`:''}`,`${live?`<p><strong>${nf(live.score)} امتیاز زنده</strong>${live.hit?` · پس از کسر ${nf(live.hit)} امتیاز ترنسفر`:''}</p>`:''}<div class="pitch" role="group" aria-label="ترکیب اصلی ${lf[l]}">${field}</div>${live?`<h3>نیمکت</h3>${row(bench,true)}<p class="sub">* فعلاً در جمع تیم نیست. امتیاز کاپیتان با ضریب نمایش داده می‌شود.</p>`:official}`,!live?`${esc(teamLabel(s,l,p))}${s.name?' · ':''}آخرین ترکیب عمومی، هفته ${nf(t.week)}${t.week<src[l].current?' · ترکیب جدید هنوز در دسترس نیست.':''}`:'');
}
function team(p){if(!p)return teams();return heading(`${p.flag} ${rawName(p)}`,`نمای تیم · ${countries[p.id]}`)+`<div class="controls chooser">${btn('teams','همه تیم‌ها')}${btn(`form/${p.id}`,'نمودار فرم فصل')}${btn('forecast','پیش‌بینی هفته بعد')}</div>`+liveRegion('team');}
const adviceName=x=>esc(players[x.player.name]??x.player.name);
const adviceClub=x=>esc(clubs[x.player.club]??x.player.club);
function advicePlayer(x,label,kind='',points=''){
 return `<div class="advice-player">${playerPortrait(x.player.photo)}<span class="advice-tag ${kind}">${label}</span><b>${adviceName(x)}</b><small>${adviceClub(x)}</small>${points?`<small class="advice-points">${points}</small>`:''}</div>`;
}
function adviceLineup(a){
 const shape=a.xi.shape.map(x=>nf(x)).join('–');
 const row=(xs,bench=false)=>`<div class="pitch-row${bench?' pitch-bench':''}">${xs.map((x,i)=>`<div class="shirt">${playerPortrait(x.player.photo)}<b>${bench?`${nf(i+1)}. `:''}${adviceName(x)}</b><small class="pitch-points" aria-label="${nf(x.now,1)} امتیاز تخمینی">${nf(x.now,1)}</small></div>`).join('')}</div>`;
 return `<details class="advice-lineup"><summary>⚽ ترکیب و نیمکت پیشنهادی <bdi>${shape}</bdi></summary><div class="pitch" role="group" aria-label="ترکیب پیشنهادی">${roles.slice(1).map((_,i)=>row(a.xi.xi.filter(x=>x.player.role===i+1))).join('')}</div><h4>ترتیب نیمکت</h4>${row(a.bench,true)}<p class="sub">اعداد کنار بازیکنان، امتیاز تخمینی هفته آینده‌اند.</p></details>`;
}
function fixtureLabel(x,g,next){
 const f=x.player.schedule?.[g]??(g===next?x.player.fixtures??[]:[]);
 return f.length?f.map(a=>`${esc(clubs[a.club]??a.club)} (${a.home?'خانه':'خارج'}${Number.isFinite(a.difficulty)?`، سختی ${nf(a.difficulty)} از ۵`:''})`).join(' + '):'بدون بازی ثبت‌شده';
}
function teamAdvice(p,l){
 const d=src[l],a=analyzeTeam(d,l,p.id),classic=l==='classic';
 if(!a)return panel(`آنالیز ${lf[l]}`,empty('برای پیشنهاد قابل اتکا، ترکیب عمومی و برنامه هفته آینده لازم است. اگر مهلت گذشته باشد، آنالیز بعد از انتشار داده هفته جدید برمی‌گردد.'));
 const notes=classic?`${Number.isFinite(a.bank)?`موجودی ثبت‌شده: ${nf(a.bank/10,1)} میلیون. `:''}اختلاف قیمت، بر اساس قیمت بازار است؛ قیمت فروش واقعی، تعداد ترنسفر رایگان و جریمه را در FPL بررسی کن.${a.pool?'':' فهرست ورودی فعلاً محدود به بازیکنان حاضر در ترکیب‌های منتشرشده است.'}`:'نامزدها در ترکیب منتشرشده هیچ تیم لیگ دیده نشده‌اند؛ آزادبودن قطعی و اولویت ویور را در Draft بررسی کن.';
 const captains=classic?`<h3>کاپیتان و نایب</h3>${a.captains.length?`<div class="advice-captains">${a.captains.map((x,i)=>advicePlayer(x,i?'☆ نایب‌کاپیتان':'★ کاپیتان','lead',`${nf(x.now,1)} امتیاز تخمینی`)).join('')}</div>`:empty('کاپیتان مطمئنی از ترکیب فعلی پیدا نشد.')}`:'';
 const moves=a.transfers.length?`<ol class="analysis-moves">${a.transfers.map(({out,incoming,cost,gain})=>{
  const delta=`+${nf(gain,1)}`, price=classic&&cost!==null?`${cost>0?'+':''}${nf(cost/10,1)}`:null;
  return `<li class="advice-move"><div class="advice-swap">${advicePlayer(out,'↗ خروج','out')}<span class="advice-arrow" aria-hidden="true">←</span>${advicePlayer(incoming,'↙ ورود','in')}</div><div class="advice-metrics"><span><span aria-hidden="true">📈 </span><bdi>${delta}</bdi> امتیاز تخمینی</span>${price===null?'':`<span><span aria-hidden="true">💰 </span><bdi>${price}</bdi> میلیون</span>`}</div><details class="advice-explanation"><summary>چرا این پیشنهاد؟</summary><p>این تعویض هم‌پست (${esc(roles[incoming.player.role])}) در افق بررسی، میانگین وزنی امتیاز ترکیب اصلی را حدود <bdi>${delta}</bdi> امتیاز بهتر می‌کند.${price===null?'':` اختلاف قیمت بازار دو بازیکن <bdi>${price}</bdi> میلیون است.`}</p><ul>${a.weeks.map(g=>`<li>هفته ${nf(g)}: ${fixtureLabel(incoming,g,a.next)}</li>`).join('')}</ul></details></li>`;
 }).join('')}</ol>`:empty(!classic&&!a.fullDraft?'برای پیشنهاد ویور، فهرست کامل بازیکنان و ترکیب هر ۹ تیم باید به‌روز شود.':'در داده‌های فعلی، تعویض هم‌پست با بهبود کافی پیدا نشد.');
 const captainReasons=classic&&a.captains.length?`<p>کاپیتان و نایب از ترکیب پیشنهادی، به‌ترتیب امتیاز تخمینی هفته بعد انتخاب شده‌اند:</p><ul>${a.captains.map(x=>`<li>${adviceName(x)}: ${fixtureLabel(x,a.next,a.next)}</li>`).join('')}</ul>`:'';
 return panel(`آنالیز ${lf[l]} · هفته ${nf(a.next)}`,`<div class="analysis-team">${captains}${adviceLineup(a)}<h3>${classic?'پیشنهاد ترنسفر':'پیشنهاد ویور یا بازیکن آزاد'}</h3>${moves}<details class="advice-explanation advice-method"><summary>روش محاسبه و نکات مهم</summary>${captainReasons}<p>مدل از فرم، میانگین امتیاز، دقایق بازی، وضعیت حضور، سختی و میزبانی بازی‌ها و امتیاز مورد انتظار رسمی (در صورت وجود) استفاده می‌کند و به هفته‌های نزدیک‌تر وزن بیشتری می‌دهد.</p><p>${notes} پیشنهادها مستقل‌اند، نه یک بسته چندتعویضی.</p><p>مبنای ترکیب: هفته ${nf(a.week)} · هفته‌های بررسی: ${a.weeks.map(x=>nf(x)).join('، ')}</p></details></div>`);
}
function teamPage(p){return p?team(p)+`<section aria-label="آنالیز فانتزی"><h2>آنالیز و پیشنهادهای تیم</h2><div class="split">${leagues.map(l=>teamAdvice(p,l)).join('')}</div></section>`:teams();}
const forecastLeagues=[...leagues,'combined'];
function forecastData(){
 const active=Object.fromEntries(leagues.map(l=>[l,Date.parse(src[l]?.teams?.deadline)>Date.now()?src[l]:null]));
 if(leagues.some(l=>predictions.sources?.[l]!==active[l]))predictions={sources:active,rows:predictAll(active)};
 return predictions.rows??{};
}
const forecastWeek=l=>src[l==='combined'?'classic':l]?.teams?.next;
const chance=x=>`<div class="chance"><b>${nf(x.any,1)}٪</b><meter min="0" max="100" value="${x.any}" aria-label="شانس کسب مدال"></meter></div>`;
const combinedNote='«مجموع» بر پایه جمع امتیاز خام کلاسیک و درفت همان هفته است؛ در لیگ مدال رسمی جداگانه‌ای ندارد.';
function currentMedalOutlook(data){
 return panel('بیشترین شانس مدال در هفته جاری',`<div class="forecast-top">${leagues.map(l=>{
  const d=data[l], rows=medalOutlook(d,src[l]);
  return `<section><h3>${lf[l]}${d?` · هفته ${nf(d.week)}`:''}</h3>${rows?`<ol>${rows.slice(0,3).map(x=>`<li><div><strong>${name(x.p)}</strong><small class="outlook-colors">${x.pct.map((n,i)=>`<span aria-label="${medals[i]}: ${nf(n,1)} درصد">${medalIcons[i]} ${nf(n,1)}٪</span>`).join('')}</small></div>${chance(x)}</li>`).join('')}</ol>`:empty(d?'برای تخمین شانس، داده زنده کامل هر ۹ تیم لازم است.':'وقتی امتیازهای زنده هفته برسند، تخمین نمایش داده می‌شود.')}</section>`;
 }).join('')}</div>`,'تخمین موقت بر اساس امتیاز فعلی، فرم بازیکنان و بازی‌های باقی‌مانده یا در جریان. ترکیب موثر فعلی مبناست؛ تعویض احتمالی و اثر چیپ‌ها در این درصدها نیست.');
}
function forecastHome(){
 const rows=forecastData();
 return panel('سه تیم با بیشترین شانس مدال در هفته بعد',`<div class="forecast-top">${leagues.map(l=>{
   const r=rows[l];return `<section><h3>${lf[l]}${r?` · هفته ${nf(forecastWeek(l))}`:''}</h3>${r?`<ol>${r.slice(0,3).map(x=>`<li><strong>${name(x.p)}</strong>${chance(x)}</li>`).join('')}</ol>`:empty('داده کافی برای پیش‌بینی هنوز در دسترس نیست.')}</section>`;
 }).join('')}</div>${btn('forecast','دیدن پیش‌بینی‌ها')}`);
}
function forecast(){
 const rows=forecastData();
 return heading('پیش‌بینی مدال','شانس طلا، نقره، برنز و کسب هر مدال در هفته بعد.')+forecastLeagues.map(l=>{
   const r=rows[l];if(!r)return panel(lf[l],empty('ترکیب‌های رسمی و برنامه هفته آینده هنوز برای این پیش‌بینی کافی نیستند.'));
   return panel(`${lf[l]} · هفته ${nf(forecastWeek(l))}`,table(['مربی','امتیاز مورد انتظار','🥇 طلا','🥈 نقره','🥉 برنز','شانس مدال'],r.map(x=>[name(x.p),nf(x.score,1),...x.pct.map(n=>`${nf(n,1)}٪`),chance(x)]),`پیش‌بینی ${lf[l]}`),l==='combined'?combinedNote:`بر پایه تیم‌های هفته ${nf(src[l].teams.week)} · مهلت: ${dt(src[l].teams.deadline)}`);
 }).join('')+panel('این درصدها چطور حساب می‌شوند؟','<p>مدل ۵۰۰۰ سناریو با آخرین ترکیب عمومی، احتمال بازی، فرم و برنامه مسابقه‌ها اجرا می‌کند. کاپیتان، نایب و تعویض نیمکت به‌شکل تقریبی لحاظ می‌شوند.</p><p class="sub">درصدها تخمین مدل‌اند و کالیبره نشده‌اند. نقل‌وانتقال و تغییر کاپیتان منتشرنشده، چیپ و جریمه لحاظ نمی‌شوند. تساوی در مرز سکو ممکن است تعداد مدال‌گیرها را بیشتر کند.</p>');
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
 const gs=rounds(src),t=leagueTables(),labels=['بالاترین امتیاز هفته','پایین‌ترین امتیاز هفته','بهترین میانگین','بیشترین اختلاف برد','بیشترین طلا'];
 const best=(data,min=false,unit='امتیاز')=>{
   const rows=data.filter(r=>Number.isFinite(r.s));
   if(!rows.length)return '<strong>—</strong>';
   const m=(min?Math.min:Math.max)(...rows.map(r=>r.s));
   const holders=rows.filter(r=>r.s===m).map(r=>`<li>${name(r.p)}${r.g?` <small>· هفته ${nf(r.g)}</small>`:''}</li>`).join('');
   return `<strong>${nf(m,1)}</strong><small>${unit}</small><ul>${holders}</ul>`;
 };
 const cards=[...leagues,'combined'].map(k=>{
   const data=gs.flatMap(g=>roster.map(p=>({p,g,s:k==='combined'?sum(score(src,'classic',p,g),score(src,'draft',p,g)):score(src,k,p,g)})));
   const margins=gs.flatMap(g=>{
     const rows=podium(data.filter(x=>x.g===g).map(x=>({...x,score:x.s})));
     return rows.length===roster.length?[{...rows[0],s:rows[0].score-rows[1].score}]:[];
   });
   const val=[best(data),best(data,true),best(roster.map(p=>({p,s:mean(data.filter(r=>r.p===p&&r.s!=null).map(r=>r.s))}))),best(margins),gw()?best(t[k].map(r=>({p:r.p,s:r[k][0]})),false,'طلا'):'<strong>—</strong>'];
   return `<section class="panel record-card"><h2>${lf[k]}</h2><dl>${labels.map((label,i)=>`<div class="record-stat"><dt>${label}</dt><dd>${val[i]}</dd></div>`).join('')}</dl></section>`;
 });
 const complete=gs.map(g=>weekly(src,g)).filter(w=>leagues.every(l=>w.complete[l]));
 const streaks=roster.map(p=>{let streak=0,max=0,both=0,none=0;for(const g of gs){const w=weekly(src,g,ledger);if(!leagues.every(l=>w.complete[l])){streak=0;continue;}const n=leagues.filter(l=>w.effective[l].get(p.id)!=null).length;streak=n?streak+1:0;max=Math.max(streak,max);both+=n===2;none+=n===0;}return {p,max,both,none};});
 return heading('رکوردهای فصل','رکوردهای امتیاز و مدال‌گیری')+`<div class="record-grid">${cards.join('')}</div><p class="record-caption">رکوردهای هفته‌ای که هنوز نهایی نشده ممکن است تغییر کنند.</p>`+panel('روند مدال‌گیری',complete.length?`<details><summary>نمایش آمار همه مربیان</summary>${table(['مربی','رکورد مدال پیاپی','مدال در هر دو لیگ','هفته بدون مدال'],streaks.sort((a,b)=>b.max-a.max||b.both-a.both).map(r=>[name(r.p),nf(r.max),nf(r.both),nf(r.none)]),'روند مدال‌گیری')}</details>`:empty('هنوز داده کافی نیست.'));
}

function history(){const hist=x=>x.split(' vs ').map(y=>historyNames[y]??y).join(' مقابل ');return heading('تالار افتخار','قهرمانان دوره‌های قبل و رکوردهای تاریخی ثبت‌شده لیگ.')+panel('قهرمانان دوره‌ها',table(['فصل (شمسی)','کلاسیک','رودررو','درفت','جام حذفی','جام جهانی','یورو'],champions.map(r=>[digits(r[0]),...r.slice(1).map(x=>esc(x?hist(x):'—'))]),'قهرمانان دوره‌ها'))+panel('رکوردهای تاریخی',table(['رکورد','مربی','امتیاز یا تعداد'],records.map((r,i)=>[historyRecords[i],esc(hist(r[1])),digits(r[2].replace('-point margin',' امتیاز اختلاف'))]),'رکوردهای تاریخی'));}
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
function chips(){return heading('چیپ‌ها و گمبیت‌ها','')+liveRegion('chips')+panel('چیپ‌های ویژه',table(['مربی',...chipLabels],roster.map(p=>[name(p),...[...'AMDXS'].map(c=>(ledger.status[p.id]?.used??p.used).includes(c)?badge('استفاده شده','green'):'استفاده نشده')]),'وضعیت چیپ'))+panel('گمبیت‌های درفت',table(['مربی','مرحله اول','مرحله دوم','مرحله سوم'],roster.map(p=>{const s=ledger.status[p.id]?.gambits??['unused','unused','unused'];return [name(p),...s.map((x,i)=>x==='success'?'موفق':x==='failed'?'ناموفق':s.slice(0,i).includes('failed')?'بسته':s.slice(0,i).every(y=>y==='success')?'استفاده نشده · قابل استفاده':'قفل تا موفقیت مرحله قبل')];}),'وضعیت گمبیت'));}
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
 if(status.textContent!==label)status.textContent=label;
}
function render(){
 const {r,p}=getRoute(),active=r==='team'?'teams':r;
 $('#nav').innerHTML=Object.entries(routes).map(([id,[icon,label]])=>`<a href="#${id}"${id===active?' aria-current="page"':''}><span aria-hidden="true">${icon}</span>${label}</a>`).join('');
 $('#view').innerHTML=renderers[r](p);sourceUI();paintLive();
}
function rerender(){const focus=document.activeElement?.id;render();if(['gw','ca','cb'].includes(focus))document.getElementById(focus)?.focus({preventScroll:true});}
async function refresh(first=false){
 if(busy)return;
 busy=true;const b=$('#refresh');b.disabled=true;b.textContent='در حال بررسی…';
 try{
   const wasLive=liveState();
   const [snap,status,adj]=await Promise.allSettled([read('./data/results.json'),read('./data/feed-status.json'),first?read('./data/adjustments.json'):Promise.resolve(null)]);
   let changed=false;
   networkError=snap.status!=='fulfilled';
   if(!networkError){
     for(const l of leagues){const prior=src[l];accept(l,snap.value[l],'snapshot');changed||=prior!==src[l];}
     networkError=!leagues.some(l=>src[l]);
   }
   if(status.status==='fulfilled'&&status.value?.leagues)notices=status.value;
   if(first){
     try{if(!serverLedger){if(adj.status!=='fulfilled')throw adj.reason;ledger=validate(adj.value);ledgerIssue=false;}}catch{ledgerIssue=true;}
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
 }finally{busy=false;b.disabled=false;b.textContent='↻ به‌روزرسانی';}
}

$('#view').addEventListener('error',e=>{if(e.target.matches?.('[data-player-photo]'))e.target.hidden=true;},true);
$('#view').addEventListener('change',e=>{if(e.target.id==='gw')gwSelection=e.target.value?+e.target.value:null;else if(e.target.id==='ca')ca=e.target.value;else if(e.target.id==='cb')cb=e.target.value;else return;const id=e.target.id;render();document.getElementById(id)?.focus({preventScroll:true});});
const closeNav=()=>{$('#nav-toggle').setAttribute('aria-expanded','false');$('#nav').classList.remove('open');};$('#nav-toggle').addEventListener('click',()=>{const open=$('#nav').classList.toggle('open');$('#nav-toggle').setAttribute('aria-expanded',String(open));});$('#refresh').addEventListener('click',()=>{refresh(!loaded);refreshLive();});window.addEventListener('hashchange',()=>{if(location.hash==='#main')return;closeNav();render();window.scrollTo(0,0);$('#main').focus({preventScroll:true});});
bindChipForms();
setupChipService((next,form)=>{
 if(next){try{ledger=validate(next);serverLedger=true;ledgerIssue=false;}catch{ledgerIssue=true;}}
 if(form||getRoute().r!=='request')rerender();
});
refresh(true);refreshLive();
setInterval(()=>{if(!document.hidden)refresh(!loaded);},config.refresh);
setInterval(()=>{if(!document.hidden)refreshLive();},65_000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){paintLive();refresh(!loaded);refreshLive();}});
