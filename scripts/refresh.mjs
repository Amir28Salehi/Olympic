import {readFile,writeFile} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
import {leagues} from '../engine.mjs';
import {fetchLeague,validLeague,canReplace} from '../source.mjs';
const file=new URL('../data/results.json',import.meta.url), statusFile=new URL('../data/feed-status.json',import.meta.url), old=JSON.parse(await readFile(file,'utf8'));
const feeds=await Promise.allSettled(leagues.map(l=>fetchLeague(l,process.env.FPL_RELAY??'',{previous:old[l]})));
const checks={checkedAt:new Date().toISOString(),leagues:{}};let updated=0;
for(const [i,l] of leagues.entries()){
 const r=feeds[i];let state;
 if(r.status!=='fulfilled'){console.warn(`${l}: ${r.reason.message}; kept existing data`);state='failed';}
 else if(!validLeague(r.value,l)||!canReplace(r.value,old[l])){console.warn(`${l}: incomplete or invalid result; kept existing data`);state='kept';}
 else {const {at,...next}=r.value,{at:previousAt,...previous}=old[l]??{};if(isDeepStrictEqual(previous,next)){console.log(`${l}: no new results`);state='unchanged';}else{old[l]=r.value;updated++;console.log(`${l}: saved through GW${r.value.current}`);state='updated';}}
 checks.leagues[l]={state,week:old[l]?.current??null};
}
if(updated)await writeFile(file,JSON.stringify(old)+'\n');
await writeFile(statusFile,JSON.stringify(checks)+'\n');
if(leagues.every(l=>['failed','kept'].includes(checks.leagues[l].state)))process.exitCode=1;
