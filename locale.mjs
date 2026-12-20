export const language=()=> 'fa-IR';
export const tr=x=>typeof x==='string'?x.replace(/(?:ه[\u0654\u0655]|ۀ|ۀ)/gu,'ه'):x;
export function translateDOM(root){
 if(!root)return;
 const iter=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let n;
 while((n=iter.nextNode()))if(!n.parentElement.closest('script,style')){const t=tr(n.data);if(t!==n.data)n.data=t;}
 for(const el of [root,...root.querySelectorAll('[aria-label],[title],[placeholder]')])for(const key of ['aria-label','title','placeholder'])if(el.hasAttribute(key))el.setAttribute(key,tr(el.getAttribute(key)));
}
