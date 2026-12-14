import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {roster,podium,weekly,medalTables,form,points} from '../engine.mjs';
import {validLeague,canReplace} from '../source.mjs';
import {predict,formHistory} from '../models.mjs';
const p=x=>podium(x.map(score=>({score}))).map(r=>r.medal);
assert.deepEqual(p([5,5,4,3]),[0,0,1,null]);
assert.deepEqual(p([5,5,5,4]),[0,0,0,null]);
assert.deepEqual(p([5,4,3,3,3,2]),[0,1,2,2,2,null]);
assert.deepEqual(p([5,4,4,3]),[0,1,1,null]);
assert.equal(points([-1,0,1]),-3);
const data=JSON.parse(await readFile(new URL('../data/results.json',import.meta.url))), ledger=JSON.parse(await readFile(new URL('../data/adjustments.json',import.meta.url)));
for (const l of ['classic','draft'])assert(validLeague(data[l],l));
for(let g=1;g<=15;g++)assert.deepEqual(weekly(data,g).complete,{classic:true,draft:true});
const w=weekly(data,10),t=medalTables(data,ledger.entries);assert(w.hunger.length>0);
for(const r of t.combined)for(let i=0;i<3;i++)assert.equal(r.combined[i],r.classic[i]+r.draft[i]+r.shared[i]);
const missing=structuredClone(data);delete missing.classic.scores[roster[0].classic][10];assert.equal(weekly(missing,10).hunger.length,0);
for(const r of form(data))assert(r.index>=0&&r.index<=100);
for(const l of ['classic','draft']){
 const d=data[l], t=d.teams;assert.equal(t.week,15);assert.equal(t.next,16);assert(t.fixtureData);assert.equal(Object.keys(t.squads).length,9);
 for(const p of roster)assert.equal(t.squads[p.id].picks.length,15);
 const forecast=predict(d,l,350);assert.equal(forecast.length,9);assert.deepEqual(forecast,predict(d,l,350));
 for (const r of forecast){assert(r.pct.every(v=>v>=0&&v<=100));assert(Math.abs(r.pct.reduce((a,b)=>a+b,0)-r.any)<1e-8);}
 const partial=structuredClone(d);delete partial.teams.squads[roster[0].id];assert.equal(predict(partial,l,350),null);assert.equal(canReplace(partial,d),false);
}
for(const p of roster){const timeline=formHistory(data,p);assert.equal(timeline.length,15);assert.equal(timeline.at(-1).index,form(data).find(r=>r.p===p).index);}
console.log('OK: podium ties, snapshots, Hunger Games, official squads, deterministic forecasts and full-season form.');
