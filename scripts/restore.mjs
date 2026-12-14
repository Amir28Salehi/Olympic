import {readFile,writeFile} from 'node:fs/promises';
import {leagues} from '../engine.mjs';
import {validLeague,canReplace} from '../source.mjs';
const dest=new URL('../data/results.json',import.meta.url);
try{const [base,previous]=await Promise.all([dest,new URL('../.feed-cache/results.json',import.meta.url)].map(async f=>JSON.parse(await readFile(f,'utf8'))));for(const l of leagues)if(validLeague(previous[l],l)&&canReplace(previous[l],base[l]))base[l]=previous[l];await writeFile(dest,JSON.stringify(base)+'\n');}catch(e){console.log(`No usable prior run cache: ${e.message}`);}
