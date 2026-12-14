import {readFile,writeFile} from 'node:fs/promises';
import {leagues} from '../engine.mjs';
import {fetchLeague,validLeague,canReplace} from '../source.mjs';
const file=new URL('../data/results.json',import.meta.url), old=JSON.parse(await readFile(file,'utf8'));
let updated=0;
const feeds=await Promise.allSettled(leagues.map(l=>fetchLeague(l,process.env.FPL_RELAY??'')));
for(const [i,l] of leagues.entries()){
 const r=feeds[i];
 if(r.status!=='fulfilled'){console.warn(`${l}: ${r.reason.message}; kept existing data`);continue;}
 if(!validLeague(r.value,l)||!canReplace(r.value,old[l])){console.warn(`${l}: incomplete or invalid result; kept existing data`);continue;}
 const {at,...next}=r.value,{at:previousAt,...previous}=old[l]??{};
 if(JSON.stringify(previous)===JSON.stringify(next)){console.log(`${l}: no new results`);continue;}
 old[l]=r.value;updated++;console.log(`${l}: saved through GW${r.value.current}`);
}
if(updated)await writeFile(file,JSON.stringify(old)+'\n');
if(feeds.every(r=>r.status==='rejected'))process.exitCode=1;
