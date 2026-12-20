import {evaluate} from './chip-service/rules.mjs';

// Historical results already represented in the official ledger. These cards do not
// grant medals again or replace settlement. Old Savior matchups were not recorded.
const history=[
 {gw:3,type:'M',player:'navid',selection:'hossein'},
 {gw:3,type:'D',player:'hossein',opponent:'maziar',verdict:'won'},
 {gw:4,type:'D',player:'navid',opponent:'mehdi',verdict:'draw'},
 {gw:7,type:'X',player:'hossein',opponent:'maziar',verdict:'lost'},
 {gw:10,type:'S',player:'amirali',verdict:'won'},
 {gw:11,type:'S',player:'amirreza',verdict:'won'},
 {gw:12,type:'X',player:'amirreza',opponent:'akbari',verdict:'won'},
 {gw:12,type:'S',player:'akbari',verdict:'won'},
 {gw:12,type:'S',player:'hatef',verdict:'lost'},
 {gw:13,type:'S',player:'navid',verdict:'won'},
 {gw:14,type:'X',player:'navid',opponent:'maziar',verdict:'lost'},
 {gw:15,type:'D',player:'maziar',opponent:'fatemeh',verdict:'won'},
];
export const archiveKey=c=>`archive-${c.gw}-${c.player}-${c.type}`;
export function archivedChipCards(src,published=[]){
 const keys=new Set(published.map(archiveKey));
 const old=history.filter(c=>!keys.has(archiveKey(c))).map(({verdict,...c})=>{
  if(c.type==='S')return {...c,status:'settled',historicalSavior:verdict};
  const out=evaluate(c,src);
  // For historical duels keep the recorded winner; numeric scores come from the weekly feed.
  return {...c,status:'settled',outcome:c.opponent?{...out,verdict:out.ready?out.verdict:verdict}:out.verdict==='mirrored'?out:null,
   historicalScoreNotFinal:!!c.opponent&&!out.ready&&[...out.own,...(out.opp??[])].every(Number.isFinite)};
 });
 return [...published,...old].sort((a,b)=>b.gw-a.gw);
}
