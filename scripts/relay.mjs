// Optional Cloudflare Worker. Restricts requests to these 2 leagues and their public entry histories.
const classic=new Set(['514930','118140','33439','3081596','79457','1523696','1554568','1252363','1252935']);
const draft=new Set(['86071','167935','199960','191186','85862','187738','207192','118788','114560']);
export default {async fetch(request,env){
 const origin=request.headers.get('Origin'), allowed=env.ALLOWED_ORIGIN;
 if(request.method!=='GET'||(origin&&origin!==allowed))return new Response('Forbidden',{status:403});
 const headers={'Content-Type':'application/json','Vary':'Origin','Cache-Control':'public, max-age=40',...(origin&&allowed?{'Access-Control-Allow-Origin':allowed}:{})};
 let u;try{u=new URL(new URL(request.url).searchParams.get('url'));}catch{return new Response('Invalid URL',{status:400,headers});}
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash)return new Response('Forbidden',{status:403,headers});
 const match=u.pathname.match(/^\/api\/entry\/(\d+)\/history(\/?)$/);
 const picks=u.pathname.match(/^\/api\/entry\/(\d+)\/event\/([1-9]|[12]\d|3[0-8])(\/picks\/)?$/);
 const c=u.hostname==='fantasy.premierleague.com'&&((['/api/bootstrap-static/','/api/fixtures/'].includes(u.pathname)&&!u.search)||(u.pathname==='/api/leagues-classic/96643/standings/'&&u.search==='?page_standings=1')||(!u.search&&((match?.[2]==='/'&&classic.has(match[1]))||(picks?.[3]==='/picks/'&&classic.has(picks[1])))));
 const d=u.hostname==='draft.premierleague.com'&&!u.search&&(['/api/bootstrap-static','/api/league/16941/details'].includes(u.pathname)||(match?.[2]===''&&draft.has(match[1]))||(picks&&!picks[3]&&draft.has(picks[1])));
 if(!c&&!d)return new Response('Forbidden',{status:403,headers});
 try{const r=await fetch(u,{redirect:'error',headers:{Accept:'application/json'},cf:{cacheTtl:40,cacheEverything:true}});if(!r.ok)return new Response('Upstream unavailable',{status:r.status,headers:{...headers,'Cache-Control':'no-store'}});return new Response(r.body,{headers});}catch{return new Response('Upstream unavailable',{status:502,headers:{...headers,'Cache-Control':'no-store'}});}
}};
