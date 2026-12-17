import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import worker from '../cloudflare/worker.mjs';
import {roster,config,medalTables} from '../engine.mjs';
import {evaluate} from '../chip-service/rules.mjs';
const sql=new DatabaseSync(':memory:');
class Statement{
 constructor(query,args=[]){this.st=sql.prepare(query);this.query=query;this.args=args;}
 bind(...args){return new Statement(this.query,args);}
 async first(){return this.st.get(...this.args)??null;}
 async run(){return {meta:this.st.run(...this.args)};}
 execute(){return this.query.includes('RETURNING')?{results:this.st.all(...this.args)}:{meta:this.st.run(...this.args)};}
}
const DB={prepare:q=>new Statement(q),batch:async list=>{sql.exec('BEGIN');try{const out=list.map(x=>x.execute());sql.exec('COMMIT');return out;}catch(e){sql.exec('ROLLBACK');throw e;}}};
const codes=Object.fromEntries(roster.map(({id},i)=>[id,String.fromCharCode(65+i).repeat(24)]));
const admin='Z'.repeat(32),env={DB,CHIP_SECRETS:JSON.stringify({codes,admin,sign:'ab'.repeat(32)}),START_GW:'16'};
const snap=JSON.parse(await readFile(new URL('../data/results.json',import.meta.url),'utf8'));
const ms=Date.now(), close=ms+3_600_000;
const events=Array.from({length:38},(_,i)=>({id:i+1,deadline_time:i===0?config.season:new Date(i<15?ms-(15-i)*86400e3:close+(i-15)*86400e3).toISOString()}));
for(const k of ['classic','draft']){
 snap[k].current=16;
 for(const g of [15,16]){let e=snap[k].events.find(e=>e.id===g);if(!e){e={id:g};snap[k].events.push(e);}e.finished=true;}
 for(const v of Object.values(snap[k].scores))v[16]=v[3];
}
const originalFetch=globalThis.fetch,originalNow=Date.now;
globalThis.fetch=async url=>Response.json(url.includes('/api/bootstrap-static')?{events}:snap);
const call=async(path,data,token,extra={})=>{
 const request=new Request(`https://test.example${path}`,{method:data?'POST':'GET',body:data?JSON.stringify(data):undefined,headers:{Origin:'https://amir28salehi.github.io','Content-Type':'application/json',...token?{Authorization:`Bearer ${token}`}:{},...extra}});
 const r=await worker.fetch(request,env);return [r.status,await r.json()];
};
try{
 const login=async(player,code,admin=false)=>{const [s,x]=await call('/login',{player,code,admin});assert.equal(s,200);return x.token;};
 const player=await login('mehdi',codes.mehdi), normal=await login('amirreza',codes.amirreza), manager=await login('amirreza',admin,true);
 assert.equal((await call('/login',{player:'amirreza',code:codes.amirreza,admin:true}))[0],401);
 assert.equal((await call('/me?player=fatemeh',null,normal))[1].player,'amirreza');
 assert.equal((await call('/me?player=fatemeh',null,manager))[1].player,'fatemeh');
 assert.equal((await call('/public'))[1].deadline.gw,16);
 const [reg,saved]=await call('/request',{gw:16,type:'D',player:'fatemeh',replace:true},player);
 assert.equal(reg,200);assert.equal(saved.player,'mehdi');assert.notEqual(saved.opponent,'mehdi');
 assert.deepEqual(await call('/cancel',{gw:16,player:'mehdi',override:true},player),[409,{error:'locked'}]);
 assert.deepEqual(await call('/cancel',{gw:16,player:'mehdi',override:true},normal),[409,{error:'locked'}]);
 const [silver,second]=await call('/request',{gw:16,type:'X',player:'fatemeh'},manager);
 assert.equal(silver,200);assert.equal(second.player,'fatemeh');
 const fatemeh=await login('fatemeh',codes.fatemeh);
 assert.deepEqual(await call('/cancel',{gw:16},fatemeh),[409,{error:'locked'}]);
 assert.equal((await call('/cancel',{gw:16,player:'mehdi',override:true},manager))[0],200);
 assert.equal((await call('/request',{gw:16,type:'D',player:'mehdi'},manager))[1].opponent,saved.opponent);
 assert.equal((await call('/request',{gw:16,type:'A',selection:'draft',player:'fatemeh',replace:true},manager))[0],200);
 const mira=await login('akbari',codes.akbari);
 assert.equal((await call('/request',{gw:16,type:'M',selection:'hossein'},mira))[0],200);
 assert.equal((await call('/cancel',{gw:16},mira))[0],200);
 assert.equal((await call('/request',{gw:16,type:'M',selection:'hossein'},mira))[0],200);
 const upgrade=await login('navid',codes.navid);
 assert.equal((await call('/request',{gw:16,type:'A',selection:'draft'},upgrade))[0],409);
 const hossein=await login('hossein',codes.hossein);
 assert.equal((await call('/request',{gw:16,type:'A',selection:'draft'},hossein))[0],200);
 const pending=(await call('/public'))[1];assert.equal(pending.cards.length,4);assert(pending.cards.every(x=>x.outcome===null));
 assert(!JSON.stringify(pending).includes(codes.mehdi));
 assert.equal((await call('/public',null,null,{Origin:'https://else.example'}))[0],403);
 snap.draft.events.find(x=>x.id===16).finished=false;
 Date.now=()=>close+100;
 assert.deepEqual(await call('/cancel',{gw:16},mira),[409,{error:'closed'}]);
 const live=(await call('/public'))[1];
 assert(live.cards.every(c=>c.status==='active'&&!c.outcome.ready));
 assert(live.cards.find(c=>c.type==='D').outcome.opp.every(Number.isFinite));
 assert(live.cards.find(c=>c.type==='M').outcome.target.position.every(x=>x.rank===1));
 assert(!live.ledger.status.mehdi.used.includes('D'));
 snap.draft.events.find(x=>x.id===16).finished=true;
 Date.now=()=>close+26_000;
 await worker.scheduled({},env);
 const end=(await call('/public'))[1];assert(end.cards.every(x=>x.status==='settled'));
 assert(end.ledger.status.mehdi.used.includes('D'));
 const profile=(await call('/me',null,player))[1];
 assert.equal(profile.next.gw,17);
 assert.equal(profile.history.find(x=>x.type==='D')?.status,'settled');
 assert(!profile.available.includes('D'));
 assert.deepEqual(await call('/request',{gw:17,type:'D'},player),[409,{error:'ineligible'}]);
 assert(!end.ledger.status.hossein.used.includes('A'));assert.equal(end.cards.find(r=>r.player==='hossein').outcome.verdict,'saved');
 assert(end.ledger.mirrors.some(r=>r.player==='akbari'&&r.target==='hossein'&&r.gw===16));
 assert.deepEqual(evaluate({type:'M',player:'akbari',selection:'hossein',gw:16},snap).medals,[0,0]);
 const promote=evaluate({type:'A',player:'navid',selection:'draft',gw:16},snap);assert.deepEqual(promote.entries[0].delta,[0,1,-1]);
 assert.equal((await call('/me',null,hossein))[1].available.includes('A'),true);
 assert.equal((await call('/cancel',{gw:16,player:'mehdi',override:true},manager))[0],200);
 const fixed=(await call('/public'))[1];assert(!fixed.ledger.status.mehdi.used.includes('D'));assert(!fixed.cards.some(r=>r.player==='mehdi'));
 assert.deepEqual((await call('/public'))[1].ledger,fixed.ledger);
 assert.notDeepEqual(medalTables(snap,end.ledger),medalTables(snap,fixed.ledger));
 const secret=env.CHIP_SECRETS;
 const pins=Object.fromEntries(roster.map(({id},i)=>[id,`00${10+i}`]));
 env.CHIP_SECRETS=JSON.stringify({codes:pins,admin:'0019',sign:'cd'.repeat(32)});
 assert.equal((await call('/me',null,player))[0],401);
 assert.equal((await call('/login',{player:'mehdi',code:codes.mehdi}))[0],401);
 assert.equal((await call('/login',{player:'mehdi',code:pins.mehdi}))[0],200);
 assert.equal((await call('/login',{player:'amirreza',code:'0019',admin:true}))[0],200);
 for(let i=0;i<5;i++) assert.equal((await call('/login',{player:'hatef',code:'0000'},null,{'CF-Connecting-IP':`192.0.2.${i}`}))[0],401);
 assert.equal((await call('/login',{player:'hatef',code:pins.hatef},null,{'CF-Connecting-IP':'192.0.2.10'}))[0],429);
 Date.now=()=>close+1800e3+27_000;
 assert.equal((await call('/login',{player:'hatef',code:pins.hatef},null,{'CF-Connecting-IP':'192.0.2.10'}))[0],200);
 env.CHIP_SECRETS=secret;
 console.log('OK: live preview, D1 persistence, history, no reuse, protected PIN login and session rotation');
}finally{globalThis.fetch=originalFetch;Date.now=originalNow;sql.close();}
