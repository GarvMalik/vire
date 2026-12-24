import {writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {createRequire} from 'node:module'
import {LIGHT,DARK} from './lib.mjs'
const S=process.env.S
export const SETS=['first','food','home','clothes','nature','travel','hobbies','people','places']
export const PICS={},OF={}
for(const f of SETS)if(existsSync(new URL(f+'.mjs',import.meta.url))){const m=(await import('./'+f+'.mjs')).PICS;for(const[k,v]of Object.entries(m)){if(PICS[k])console.log('twice',k);PICS[k]=v;OF[k]=f}}
const fill=(s,t)=>s.replace(/(fill|stroke)="([a-zA-Z]+)"/g,(m,a,c)=>{if(t[c])return `${a}="${t[c]}"`;if(c!=='none')console.log('no colour',c);return m}).replace(/(\.\d)00\b/g,'$1')
let u=0
// räntä would become ranta, which is a beach.
const ascii=n=>n==='räntä'?'rantasade':n.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ /g,'-')
export const svg=(n,t,uniq=true)=>{const q=uniq?`u${u++}`:ascii(n);let i=0;const m={};return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">${fill(PICS[n],t)}</svg>`.replace(/(id="|url\(#)(k\d+)/g,(_,a,b)=>a+q+'-'+(m[b]??=++i))}
const cmd=process.argv[2]
if(cmd==='sheet'){const {chromium}=createRequire(S+'/v3/package.json')('@playwright/test');const only=process.argv[3]?.split(','),h=+(process.argv[4]??130),cols=+(process.argv[5]??9),out=process.argv[6]??only?.join('-')??'all';const b=await chromium.launch();for(const[k,t,bg,ink]of[['light',LIGHT,'#f7f4ec','#1c2126'],['dark',DARK,'#171c22','#e9e5da']]){const pg=await b.newPage({viewport:{width:1360,height:100}});const ns=Object.keys(PICS).filter(n=>!only||only[0]==='all'||only.includes(OF[n]));await pg.setContent(`<body style="margin:0;background:${bg};color:${ink};font:14px Georgia"><div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:16px 6px;padding:16px">${ns.map(n=>`<div style="text-align:center">${svg(n,t).replace('<svg',`<svg height=${h}`)}<div style="margin-top:3px">${n}</div></div>`).join('')}</div>`);await pg.screenshot({path:`${out}-${k}.png`,fullPage:true})}await b.close();console.log(Object.keys(PICS).length,'pictures')}
if(cmd==='save'){const d=process.argv[3];mkdirSync(d,{recursive:true});const V=Object.fromEntries(Object.keys(LIGHT).map(k=>[k,`var(--pic-${k.replace(/S$/,'-shade').replace(/T$/,'-tint')})`]));for(const n of Object.keys(PICS))writeFileSync(`${d}/${ascii(n)}.svg`,svg(n,V,false)+'\n')}
if(cmd==='list'){const{readFileSync}=await import('node:fs');const en={};for(const L of readFileSync(new URL('en.txt',import.meta.url),'utf8').trim().split('\n')){const[k,v]=L.split('|');en[k]=v.split(';')}
const n={},rows=[];for(const w of Object.keys(PICS)){const f=OF[w];n[f]??=0;rows.push({name:ascii(w),word:w,set:f,description:en[f][n[f]++]})}
for(const f of SETS)if(en[f].length!==n[f])console.log('MISMATCH',f,en[f].length,n[f]);const d=new Set(rows.map(r=>r.name));console.log(rows.length,d.size);writeFileSync(process.argv[3],JSON.stringify(rows,null,1)+'\n')}
