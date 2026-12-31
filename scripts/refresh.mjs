import {readFile,writeFile} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
import {leagues} from '../engine.mjs';
import {fetchLeague,validLeague,canReplace} from '../source.mjs';
import {closeExpiredWeeks} from '../week-close.mjs';
const file=new URL('../data/results.json',import.meta.url), statusFile=new URL('../data/feed-status.json',import.meta.url), old=JSON.parse(await readFile(file,'utf8'));
const feeds=await Promise.allSettled(leagues.map(l=>fetchLeague(l,process.env.FPL_RELAY??'',{previous:old[l]})));
const checks={checkedAt:new Date().toISOString(),leagues:{}}, staged=structuredClone(old), fresh={}, states={};let updated=0;
for(const [i,l] of leagues.entries()){
 const r=feeds[i];
 if(r.status!=='fulfilled'){console.warn(`${l}: ${r.reason.message}; kept existing data`);states[l]='failed';}
 else if(!validLeague(r.value,l)||!canReplace(r.value,old[l])){console.warn(`${l}: incomplete or invalid result; kept existing data`);states[l]='kept';}
 else {const {freshComputed,...snapshot}=r.value;staged[l]=snapshot;fresh[l]=freshComputed;}
}
closeExpiredWeeks(staged,fresh,Date.now(),old);
for(const l of leagues){
 let state=states[l];
 if(!state){
  const {at,...next}=staged[l],{at:previousAt,...previous}=old[l]??{};
  if(isDeepStrictEqual(previous,next)){console.log(`${l}: no new results`);state='unchanged';}
  else {old[l]=staged[l];updated++;console.log(`${l}: saved through GW${old[l].current}`);state='updated';}
 }else if(!isDeepStrictEqual(staged[l],old[l])){old[l]=staged[l];updated++;}
 checks.leagues[l]={state,week:old[l]?.current??null};
}
if(updated)await writeFile(file,JSON.stringify(old)+'\n');
await writeFile(statusFile,JSON.stringify(checks)+'\n');
if(leagues.every(l=>['failed','kept'].includes(checks.leagues[l].state)))process.exitCode=1;
