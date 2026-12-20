import {copy} from './locale-copy.mjs?v=live-standings-1';
let selected='fa';
try{if(localStorage.getItem('olympic-language')==='en')selected='en';}catch{}
export const language=()=>selected==='en'?'en-GB':'fa-IR';
export const isEN=()=>selected==='en';
export function switchLanguage(){selected=isEN()?'fa':'en';try{localStorage.setItem('olympic-language',selected);}catch{}}
const digits='۰۱۲۳۴۵۶۷۸۹';
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const exact=new Map(copy.trim().split('\n').filter(l=>l.includes('|')).map(l=>l.split('|')));
const regex=new RegExp(`(?<![\\p{Script=Arabic}‌])(?:${[...exact.keys()].sort((a,b)=>b.length-a.length).map(escape).join('|')})(?![\\p{Script=Arabic}‌])`,'gu');
export function tr(x){if(!isEN()||!x)return x;return String(x).replace(regex,x=>exact.get(x)).replace(/[۰-۹]/g,x=>String(digits.indexOf(x))).replace(/[٪،؛؟٫]/g,x=>({'٪':'%','،':',','؛':';','؟':'?','٫':'.'}[x])).replace(/(\d+(?:\.\d+)?) points\b/g,'$1 pts');}
export function translateDOM(root){
 if(!root||!isEN())return;
 const iter=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let n;
 while((n=iter.nextNode()))if(!n.parentElement.closest('script,style')&&!root.contains(n.parentElement.closest('[lang="en"]')??document.documentElement)){const t=tr(n.data);if(t!==n.data)n.data=t;}
 for(const el of [root,...root.querySelectorAll('[aria-label],[title],[placeholder]')])for(const key of ['aria-label','title','placeholder'])if(el.hasAttribute(key))el.setAttribute(key,tr(el.getAttribute(key)));
}
