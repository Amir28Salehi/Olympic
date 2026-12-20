import {roster,medalIcons} from './engine.mjs';
import {names,leaguesFA} from './fa.mjs';
import {CHIP_API} from './chip-config.mjs';
import {evaluate} from './chip-service/rules.mjs';
import {liveSnapshot} from './live-insights.mjs?v=live-2';
import {liveBadge} from './live-client.mjs?v=pitch-1';
import {chipLink,hungerSchedule} from './chip-guide.mjs';
import {language,isEN,tr} from './locale.mjs';
const labels={D:'دوئل طلا',X:'دوئل نقره',S:'ناجی',M:'میرر',A:'ارتقا',G1:'گمبیت مرحله اول',G2:'گمبیت مرحله دوم',G3:'گمبیت مرحله سوم'};
const summary={won:'موفق',lost:'ناموفق',draw:'مساوی؛ بدون انتقال',saved:'طلا کسب شد؛ چیپ برای هفته‌های بعد می‌ماند',mirrored:'مدال‌های پایه کپی شدند',waiting:'در انتظار امتیاز'};
const errors={auth:'کد ورود معتبر نیست یا نشست تمام شده است.',closed:'مهلت ثبت یا لغو این هفته تمام شده است.',active:'برای این هفته یک چیپ فعال داری.',locked:'این درخواست قابل لغو نیست.',ineligible:'این چیپ برای تو قابل استفاده نیست.',rank:'رتبه‌بندی شروع هفته هنوز در دسترس نیست.',provider:'دریافت ددلاین رسمی یا نتایج ممکن نشد. تغییری ثبت نشد.',pending:'ابتدا باید تکلیف چیپ ارتقای هفته قبل مشخص شود.',rate:'تعداد تلاش‌های ورود بیش از حد است. حداکثر تا ۳۰ دقیقه صبر کن و بعد دوباره امتحان کن.',input:'انتخاب‌ها را بررسی کن.'};
const n=x=>Number.isFinite(x)?x.toLocaleString(language()):'—';
const time=x=>new Date(x).toLocaleString(language(),{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Tehran'});
const html=x=>String(x??'').replace(/[&<>"']/g,a=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[a]));
const name=id=>(isEN()?roster.find(p=>p.id===id)?.name:names[id])??'—';
const langs=['classic','draft'];
let pub=null, disconnected=false, player='',token='',me=null, msg='',busy=false, onChange=()=>{}, choice='',selection='',admin=false,target='amirreza',loginMode=false,lastPublic=0;
const duelTypes=['D','X'];
const formErrors={setup:'سامانه هنوز کامل راه‌اندازی نشده است.',dependent:'ابتدا مرحله بعدی گمبیت را لغو کن.',retry:'درخواست هم‌زمان دیگری ثبت شد؛ دوباره امتحان کن.'};
const api=async (part,body)=>{
 const res=await fetch(CHIP_API.replace(/\/$/,'')+part,{cache:'no-store',signal:AbortSignal.timeout(15_000),method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(token&&part!=='/public'?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 const js=await res.json();if(!res.ok)throw Error(js.error);return js;
};
let refreshing=false;
export function setupChipService(update){
 onChange=update;
 if(!CHIP_API)return;
 const show=()=>{if(!document.hidden)reload();};show();setInterval(show,30_000);setInterval(paintClock,1000);document.addEventListener('visibilitychange',show);
}
async function reload(){
 if(refreshing||!CHIP_API)return;refreshing=true;
 try{const p=await api('/public');if(!Array.isArray(p.cards)||!p.ledger)throw Error('setup');const changed=JSON.stringify(p)!==JSON.stringify(pub)||disconnected;pub=p;lastPublic=Date.now();disconnected=false;if(changed)onChange(p.ledger,false);}
 catch{if(!disconnected){disconnected=true;onChange(null,false);}}finally{refreshing=false;}
}
const opts=(values,current,toLabel=x=>x)=>values.map(v=>`<option value="${html(v)}"${current===v?' selected':''}>${html(toLabel(v))}</option>`).join('');
const medal=x=>medalIcons[x]??'—';
const heading=(t,s)=>`<div class="heading"><p class="eyebrow">المپیک فانتزی شمال</p><h1>${t}</h1><p>${s}</p></div>`;
const panel=(t,x)=>`<section class="panel chip-service-panel"><h2>${t}</h2>${x}</section>`;
const kinds=t=>t==='M'?roster.map(p=>p.id).filter(x=>x!==(admin?target:player)):t==='A'?langs:[];
const getMe=()=>api(admin?`/me?player=${encodeURIComponent(target)}`:'/me').then(x=>me=x);
const disabled=()=>busy?'disabled':'';
const formButton=t=>`<button class="button" ${disabled()}>${t}</button>`;
const activeText=r=>`${chipLink(r.type)}${r.opponent?` · رقیب: ${html(name(r.opponent))}`:''}${r.selection?` · ${html(leaguesFA[r.selection]??name(r.selection))}`:''}`;
export function chipRequestPage(){
 const intro=heading('درخواست چیپ','بازیکنان فقط تا ددلاین رسمی هفته می‌توانند درخواست ثبت کنند. دوئل پس از ثبت قفل می‌شود.');
 if(!CHIP_API)return intro+panel('وضعیت ثبت','<p>سامانه ثبت هنوز به سرور متصل نشده است.</p>');
 const note=msg?`<p class="chip-status" role="status">${html(msg)}</p>`:'';
 if(!token)return intro+panel(loginMode?'ورود مدیر':'ورود مربی',`<form id="chip-login" class="chip-form">${loginMode?'<p>سید امیررضا صالحی</p>':`<label>نام مربی<select name="player" required><option value="">انتخاب مربی</option>${opts(roster.map(p=>p.id),player,name)}</select></label>`}<label>${loginMode?'کد مدیریت':'کد شخصی'}<input name="code" type="password" required autocomplete="off" inputmode="numeric" autocapitalize="characters" spellcheck="false" maxlength="${loginMode?32:24}" dir="ltr"></label>${formButton('ورود')}</form><button type="button" class="mini chip-mode" id="chip-mode" ${disabled()}>${loginMode?'بازگشت به ورود مربی':'ورود مدیر'}</button>${note}`);
 const info=me?.next,open=info&&info.time>Date.now(),active=me?.mine.find(r=>r.gw===info?.gw),past=me?.mine.filter(r=>r.gw!==info?.gw)??[];
 const status=open?`هفته ${n(info.gw)} · ددلاین: ${time(info.time)} به وقت ایران`:'پنجره فعال ثبت درخواست در دسترس نیست.';
 const selected=(me?.available.includes(choice)?choice:me?.available[0])??'';
 const options=kinds(selected);
 const editor=selected?`<form id="chip-apply" class="chip-form" data-chip-ends="${info?.time??0}"><label>چیپ<select name="type">${opts(me.available,selected,k=>tr(labels[k]))}</select></label><p class="sub">${chipLink(selected)} · راهنمای چیپ</p>${options.length?`<label>${selected==='M'?'مربی هدف':'لیگ ارتقا'}<select name="selection" required><option value="">انتخاب کن</option>${opts(options,selection,x=>leaguesFA[x]??name(x))}</select></label>`:''}${formButton(active?'جایگزینی چیپ':duelTypes.includes(selected)?'ثبت قطعی و قرعه‌کشی':'ثبت درخواست')}</form>`:'<p>چیپ قابل ثبت دیگری موجود نیست.</p>';
 const activeLine=active?`<p>درخواست فعال: <b>${activeText(active)}</b></p>`:'';
 const form=!open?'':active&&!admin?`${activeLine}${duelTypes.includes(active.type)?'<p class="chip-status">دوئل قطعی است و بازیکن نمی‌تواند آن را لغو کند.</p>':`<form id="chip-cancel" data-chip-ends="${info.time}">${formButton('لغو درخواست')}</form>`}`:`${activeLine}${editor}<p class="sub">در هر هفته یک چیپ فعال مجاز است.</p>`;
 const control=admin?`<div class="chip-admin"><label>مدیریت درخواست‌های <select id="chip-player" ${disabled()}>${opts(roster.map(p=>p.id),target,name)}</select></label><p class="sub">می‌توانی برای هر مربی ثبت یا جایگزین کنی، یا در شرایط خاص حتی دوئل را لغو کنی. لغو نتیجه نهایی، اثر آن را هم از جدول برمی‌دارد.</p></div>`:'';
 const history=admin&&me?.managed?.length?`<div class="chip-admin-list">${me.managed.map(r=>`<div><span>هفته ${n(r.gw)} · ${activeText(r)}${r.status==='settled'?' · نهایی':''}</span><button type="button" class="mini" data-admin-cancel="${r.gw}" ${disabled()}>لغو مدیریتی</button></div>`).join('')}</div>`:'';
 return intro+panel(admin?'مدیریت چیپ‌ها':`مربی: ${html(name(player))}`,`${control}<p>${status}</p>${note}${form}${history}${!admin&&past.length?`<p class="sub">در انتظار نتیجه: ${past.map(r=>`${chipLink(r.type)} هفته ${n(r.gw)}`).join('، ')}</p>`:''}${!admin&&me?.history?.length?`<details><summary>تاریخچه چیپ‌های نهایی‌شده (${n(me.history.length)})</summary>${grid(me.history)}</details>`:''}<div class="chip-actions"><button type="button" class="mini" id="chip-update" ${disabled()}>به‌روزرسانی وضعیت</button><button type="button" class="mini" id="chip-logout" ${disabled()}>خروج</button></div>`);
}
const marks=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?a>b?'chip-score-win':a<b?'chip-score-loss':'':'';
const sum=x=>x?.length===2&&x.every(Number.isFinite)?x[0]+x[1]:null;
const liveTime=c=>c.status==='settled'?'نهایی':c.live?liveBadge():'آخرین داده منتشرشده';
function duel(c){
 const r=c.outcome, left=r?.own??[], right=r?.opp??[];
 const label=r?.verdict&&r.verdict!=='waiting'?(r.verdict==='draw'?'مساوی · بدون انتقال':`برنده${c.status==='settled'?'':' فعلی'}: ${name(r.verdict==='won'?c.player:c.opponent)}`):'در انتظار شروع یا دریافت امتیاز';
 return `<article class="chip-event chip-duel-event"><div class="chip-event-top"><b>${c.type==='D'?'🥇':'🥈'} ${chipLink(c.type)}</b><small>هفته ${n(c.gw)} · ${liveTime(c)}</small></div><div class="chip-versus"><strong>${name(c.player)}</strong><span>در برابر</span><strong>${name(c.opponent)}</strong></div>${[...langs,'combined'].map((k,i)=>{const a=i===2?sum(left):left[i],b=i===2?sum(right):right[i];return `<div class="chip-score"><strong class="${marks(a,b)}">${n(a)}</strong><span>${leaguesFA[k]}</span><strong class="${marks(b,a)}">${n(b)}</strong></div>`;}).join('')}<p class="chip-verdict">${label}</p></article>`;
}
function positions(id,scores,pos){
 if(!scores?.some(Number.isFinite))return '';
 return `<div class="chip-position"><b>${html(name(id))}</b><ul>${langs.map((l,i)=>{
 const p=pos?.[i];return `<li>${leaguesFA[l]}: ${n(scores[i])} امتیاز${p?.rank?` · رتبه ${n(p.rank)}${p.complete?'':' (داده ناقص)'}`:''}${p?.complete?` · ${p.medal==null?'بدون مدال':medal(p.medal)}`:''}</li>`;
 }).join('')}<li>مجموع: ${n(sum(scores))}</li></ul></div>`;
}
function mirrorCard(c){
 const r=c.outcome;
 return `<dl class="chip-mirror-lines"><div><dt>زننده چیپ:</dt><dd>${html(name(c.player))}</dd></div><div><dt>کپی نتایج از:</dt><dd>${html(name(c.selection))}</dd></div>${langs.map((l,i)=>{
  const score=r?.target?.scores?.[i],pos=r?.target?.position?.[i],award=r?.medals?.[i];
  const performance=Number.isFinite(score)?`<span>${n(score)} امتیاز</span>${pos?.complete?`${pos.rank!=null?`<span>رتبه ${n(pos.rank)}</span>`:''}<span>${award==null?'بدون مدال':`${medal(award)} ${['طلا','نقره','برنز'][award]}`}</span>`:'<span>در انتظار رتبه و مدال</span>'}`:'<span>در انتظار امتیاز</span>';
  return `<div class="chip-mirror-league"><dt>عملکرد ${c.status==='settled'?'نهایی':'تا این لحظه'} در ${leaguesFA[l]}:</dt><dd>${performance}</dd></div>`;
 }).join('')}</dl>`;
}
function saviorCard(c){
 const r=c.outcome;
 const rivals=c.top?.length?c.top.map(id=>({player:id,scores:r?.targets?.find(t=>t.player===id)?.scores})):r?.targets??[];
 const ownCells=langs.map((_,i)=>{
  const score=r?.own?.[i], wins=rivals.filter(t=>Number.isFinite(score)&&Number.isFinite(t.scores?.[i])&&score>t.scores[i]);
  const why=html(wins.map(t=>name(t.player)).join('، '));
  return `<td>${wins.length?`<span class="chip-savior-win" title="بالاتر از ${why}">${n(score)}<span class="sr">، بالاتر از ${why}</span></span>`:n(score)}</td>`;
 }).join('');
 const state=r?.verdict==='won'?`${c.status==='settled'?'موفق':'فعلاً موفق'} · ${n(1)} 🥇`:r?.verdict==='lost'?`${c.status==='settled'?'ناموفق':'فعلاً ناموفق'} · بدون مدال`:'در انتظار نتیجه';
 return `<table class="chip-savior-scores" aria-label="مقایسه امتیازهای چیپ ناجی"><thead><tr><th scope="col">مربی</th>${langs.map(l=>`<th scope="col">${leaguesFA[l]}</th>`).join('')}</tr></thead><tbody><tr class="chip-savior-owner"><th scope="row">${html(name(c.player))}<small>زننده چیپ</small></th>${ownCells}</tr>${rivals.map(t=>`<tr><th scope="row">${html(name(t.player))}</th>${langs.map((_,i)=>`<td>${n(t.scores?.[i])}</td>`).join('')}</tr>`).join('')}</tbody></table><p class="chip-savior-status"><b>${state}</b>${r?.verdict==='won'?'<small>امتیاز دایره‌دار از دست‌کم یکی از رقبا در همان لیگ بالاتر است.</small>':''}</p>`;
}
function compact(c){
 return `<article class="chip-event chip-event-compact" data-chip-type="${c.type}"><div class="chip-event-top"><b>${chipLink(c.type)}</b><small>${liveTime(c)}</small></div>${c.type==='M'?mirrorCard(c):saviorCard(c)}</article>`;
}
function other(c){
 if(c.type==='M'||c.type==='S')return compact(c);
 const r=c.outcome, verdict=(r&&summary[r.verdict])??'ثبت شده';
 const league=langs.indexOf(c.selection);
 const detail=c.type==='A'?`لیگ انتخابی: ${leaguesFA[c.selection]}${r?.position?.[league]?.complete?` · مدال پس از ارتقا: ${r?.medals?.[league]==null?'بدون مدال':medal(r.medals[league])}`:''}`:'لیگ درفت';
 const delta=r?.entries?.filter(x=>x.player===c.player).flatMap(e=>e.delta.map((d,i)=>d?`${d>0?'+':'−'}${n(Math.abs(d))} ${medal(i)}`:'').filter(Boolean)).join(' · ');
 return `<article class="chip-event"><div class="chip-event-top"><b>${chipLink(c.type)}</b><small>هفته ${n(c.gw)} · ${liveTime(c)}</small></div><h3>${name(c.player)}</h3><p>${detail}</p>${positions(c.player,r?.own,r?.position)}<p class="chip-verdict">${verdict}${delta?` · <bdi>${delta}</bdi>`:''}</p></article>`;
}
function deadlineOf(src){
 if(pub?.deadline?.time>Date.now()&&Date.now()-lastPublic<95_000)return pub.deadline;
 return langs.map(k=>src?.[k]?.teams).filter(t=>t?.next&&Date.parse(t.deadline)>Date.now()).map(t=>({gw:t.next,time:Date.parse(t.deadline)})).sort((a,b)=>a.time-b.time)[0];
}
function clockHTML(ms){return [86400,3600,60,1].map((v,i)=>{const count=Math.floor(ms/1000/v)%(i===0?Infinity:i===1?24:60);return `<span><strong>${count.toLocaleString(document.documentElement.lang==='en'?'en-GB':'fa-IR',{minimumIntegerDigits:2})}</strong><small>${tr(['روز','ساعت','دقیقه','ثانیه'][i])}</small></span>`;}).join('');}
function paintClock(){
 const el=document.getElementById('chip-clock');if(el){const ms=+el.dataset.deadline-Date.now();if(ms>0)el.innerHTML=clockHTML(ms);else if(!el.dataset.closed){el.dataset.closed=1;el.innerHTML=`<span class="chip-clock-ended">${tr('ددلاین این هفته گذشت.')}</span>`;reload();}}
 for(const h of document.querySelectorAll('[data-hunger-deadline]')){const ms=Number(h.dataset.hungerDeadline)-Date.now();h.textContent=hungerTime(ms);}
 document.querySelectorAll('[data-chip-ends]').forEach(f=>{if(+f.dataset.chipEnds<=Date.now())f.querySelectorAll('button,input,select').forEach(e=>e.disabled=true);});
}
const grid=cards=>`<div class="chip-event-grid">${cards.map(c=>c.opponent?duel(c):other(c)).join('')}</div>`;
const inProgress=c=>!(c.gw===pub?.next?.gw&&pub?.next?.time>Date.now()&&c.status==='active')&&(c.status==='active'||c.gw===pub?.current);
export function chipLiveCards(active,week=null,{home=false}={}){
 const cards=(pub?.cards??[]).filter(c=>inProgress(c)&&(week==null||c.gw===week));
 if(!cards.length)return '';
 const shown=cards.map(c=>{
  if(c.status!=='active')return c;
  const data=liveSnapshot(active,c.gw);
  return Object.keys(data).length?{...c,outcome:evaluate(c,data),live:true}:c;
 });
 if(!home&&!shown.some(c=>c.live))return '';
 return panel('رقابت‌های در جریان و نتایج چیپ‌ها',`${shown.some(c=>c.live)?'<p class="sub">پیش‌نمایش با امتیاز زنده؛ مدال‌ها تا نتیجه رسمی جابه‌جا نمی‌شوند.</p>':''}${grid(shown)}`);
}
function hungerTime(ms){if(ms<=0)return tr('ددلاین این هفته گذشت.');const hours=Math.floor(ms/3600000),min=Math.floor(ms/60000)%60;return isEN()?`${n(Math.floor(hours/24))}d ${n(hours%24)}h ${n(min)}m`:`${n(Math.floor(hours/24))} روز، ${n(hours%24)} ساعت و ${n(min)} دقیقه`;}
export function chipHome(src){
 if(!CHIP_API)return '';
 const d=deadlineOf(src),g=pub?.next?.time>Date.now()?pub.next.gw:d?.gw,cards=pub?.cards??[];
 const future=cards.filter(c=>c.gw===g&&c.status==='active'), current=cards.filter(c=>!future.includes(c)&&(c.status==='active'||c.gw===pub?.current));
 const timer=`<section class="chip-countdown"><div><p class="eyebrow">ددلاین رسمی فانتزی${d?` · هفته ${n(d.gw)}`:''}</p><h2>تا ددلاین هفته</h2><p>${d?`${time(d.time)} به وقت ایران`:'زمان ددلاین بعدی هنوز در دسترس نیست.'}</p></div>${d?`<div class="chip-clock" id="chip-clock" data-deadline="${d.time}" dir="ltr" aria-label="زمان مانده تا ددلاین">${clockHTML(d.time-Date.now())}</div>`:''}</section>`;
 const note=!pub?(disconnected?'سامانه ثبت هنوز در دسترس نیست.':'در حال دریافت چیپ‌ها…'):disconnected?'آخرین وضعیت دریافت‌شده نمایش داده می‌شود.':!pub.checkedAt?'امتیازهای تازه در دسترس نیست.':'آخرین داده رسمی منتشرشده نمایش داده می‌شود؛ ممکن است با بازی اختلاف زمانی داشته باشد.';
 const next=d?.gw??Math.max(0,...langs.map(l=>src?.[l]?.current??0))+1;
 const deadlines=[...langs.flatMap(l=>src?.[l]?.events??[]),...(d?[{id:d.gw,deadline:new Date(d.time).toISOString()}]:[])].filter(e=>e.deadline);
 const schedule=hungerSchedule(deadlines,next,Date.now());
 const hunger=schedule.length?`<section class="hunger-panel panel"><h2>🔥 هانگرگیم‌ویک‌های بعدی</h2><div class="hunger-grid">${schedule.map(s=>`<div><strong>هفته ${n(s.gw)} ${medal(({10:2,20:1,30:0})[s.gw])}</strong><span${Number.isFinite(s.at)?` data-hunger-deadline="${s.at}"`:''}>${Number.isFinite(s.at)?hungerTime(s.at-Date.now()):'تاریخ رسمی در دسترس نیست'}</span><small>${Number.isFinite(s.at)?`${time(s.at)} · به وقت ایران`:s.weeks===0?'هفتهٔ پیش رو':`${n(s.weeks)} گیم‌ویک بعد از ددلاین بعدی`}</small></div>`).join('')}</div></section>`:'';
 return timer+hunger+panel(`چیپ‌های فعال ${g?`هفته ${n(g)}`:'هفته جدید'}`,`<div class="chip-section-head"><p class="sub">${note}</p><a class="button" href="#request">درخواست چیپ</a><a class="mini" href="#chips/archive">آرشیو چیپ‌ها</a></div>${future.length?grid(future):pub&&!disconnected?'<p>هنوز چیپی برای هفته جدید فعال نشده است.</p>':''}`)+(current.length?`<div data-chip-live>${chipLiveCards({},null,{home:true})}</div>`:'');
}
export function settledChipCards(){return (pub?.cards??[]).filter(c=>c.status==='settled');}
export function activeChipCards(){return pub&&!disconnected&&Date.now()-lastPublic<95_000?pub.cards.filter(c=>c.status==='active'&&inProgress(c)):null;}
export const chipCardGrid=grid;
function draw(){onChange(null,true);}
async function apply(action){
 if(busy)return;busy=true;msg='';draw();
 try{await action();}catch(e){msg=formErrors[e.message]??errors[e.message]??'ارتباط برقرار نشد؛ وضعیت ثبت را دوباره بررسی کن.';if(e.message==='auth'&&token){token='';me=null;admin=false;}}
 finally{busy=false;draw();}
}
export function bindChipForms(){
 const d=document;
 d.addEventListener('change',e=>{
  const el=e.target;if(el.form?.id==='chip-login'&&el.name==='player')player=el.value;
  if(el.id==='chip-player'){target=el.value;choice='';selection='';me=null;return apply(getMe);}
  if(el.form?.id==='chip-apply'&&el.name==='selection')selection=el.value;
  if(el.form?.id==='chip-apply'&&el.name==='type'){choice=el.value;selection='';draw();}
 });
 d.addEventListener('submit',e=>{
  const form=e.target;if(!['chip-login','chip-apply','chip-cancel'].includes(form.id))return;e.preventDefault();const data=new FormData(form);
  if(form.id==='chip-login')return apply(async()=>{player=loginMode?'amirreza':data.get('player');const code=String(data.get('code')??'').trim().replace(/[۰-۹٠-٩]/g,x=>String(x.charCodeAt(0)&15)).toUpperCase();const l=await api('/login',{player,code,admin:loginMode});token=l.token;admin=l.admin;target=l.player;await getMe();});
  if(form.id==='chip-cancel')return apply(async()=>{if(!confirm(tr('این درخواست لغو شود؟')))return;await api('/cancel',{gw:me.next.gw});msg='درخواست لغو شد.';await Promise.all([reload(),getMe()]);});
  const type=data.get('type'),replace=admin&&me?.mine.some(r=>r.gw===me.next?.gw);if(!confirm(tr(duelTypes.includes(type)?'دوئل بعد از ثبت برای بازیکن قابل لغو نیست. ادامه می‌دهی؟':replace?'چیپ فعلی جایگزین شود؟':'درخواست ثبت شود؟')))return;
  apply(async()=>{const saved=await api('/request',{gw:me.next.gw,type,selection:data.get('selection')||null,...(admin?{player:target,replace}:{})});msg=`درخواست ثبت شد.${saved.opponent?` رقیب: ${name(saved.opponent)}`:''}`;await Promise.all([reload(),getMe()]);});
 });
 d.addEventListener('click',e=>{
  if(e.target.id==='chip-mode'&&!busy){loginMode=!loginMode;msg='';draw();}
  if(e.target.id==='chip-logout'&&!busy){token='';me=null;admin=false;choice='';selection='';loginMode=false;msg='';draw();}
  if(e.target.id==='chip-update')apply(getMe);
  const gw=Number(e.target.dataset.adminCancel);
  if(admin&&gw&&!busy&&confirm(tr('با لغو مدیریتی، این چیپ و اثر احتمالی آن از جدول حذف می‌شود. ادامه می‌دهی؟')))apply(async()=>{await api('/cancel',{gw,player:target,override:true});msg='لغو مدیریتی انجام شد.';await Promise.all([reload(),getMe()]);});
 });
}
