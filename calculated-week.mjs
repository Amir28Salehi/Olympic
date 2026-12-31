import {leagues,roster} from './engine.mjs';
import {liveLeague} from './live-client.mjs?v=computed-1';
export const weekFinished=(src,week)=>leagues.every(l=>src[l]?.events?.some(e=>e.id===week&&e.finished));
export function calculatedLeague(src,feed,league,now){
 const official=src[league], workerWeek=feed?.leagues?.[league]?.week;
 const worker=weekFinished(src,workerWeek)?null:liveLeague(feed,official,league,now,{pending:true});
 const saved=official?.teams?.computed;
 const pending=saved?.ended&&saved.week===official.current&&!weekFinished(src,saved.week)&&Object.keys(saved.teams??{}).length===roster.length;
 if(pending&&(!worker||worker.week===saved.week&&(!worker.matchday?.every(f=>f.finished)||Object.keys(worker.teams).length<roster.length||Date.parse(worker.at)<Date.parse(saved.at))))return {...saved,matchday:official.teams.matchday};
 return worker;
}
