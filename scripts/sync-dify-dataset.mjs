#!/usr/bin/env node
import {readFile,readdir} from 'node:fs/promises';
import {resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const dirs=['en-us','ja','en-us-second-reply','ja-second-reply'];
const base=(process.env.DIFY_API_BASE||'https://dify.switchbot.work/v1').replace(/\/$/,'');
const key=process.env.DIFY_API_KEY,id=process.env.DIFY_DATASET_ID;
const a=process.argv.slice(2),dry=a.includes('--dry-run'),full=a.includes('--full');
const changed=[];for(let i=0;i<a.length;i++)if(a[i]==='--changed-file'&&a[i+1])changed.push(a[++i]);
if(!dry&&(!key||!id))throw Error('DIFY_API_KEY and DIFY_DATASET_ID must be set.');
const norm=p=>p.replaceAll('\\','/').replace(/^\.\//,'');
const valid=p=>dirs.some(d=>norm(p).startsWith(d+'/'))&&norm(p).endsWith('.md');
async function walk(d){const out=[];for(const e of await readdir(d,{withFileTypes:true})){const p=resolve(d,e.name);if(e.isDirectory())out.push(...await walk(p));else if(e.isFile()&&valid(relative(root,p)))out.push(norm(relative(root,p)));}return out;}
async function api(path,opt={}){const r=await fetch(base+path,{...opt,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',...opt.headers}});if(!r.ok)throw Error((opt.method||'GET')+' '+path+' failed ('+r.status+'): '+await r.text());return r.status===204?null:r.json();}
async function docs(){const out=[];for(let p=1;;p++){const x=await api('/datasets/'+id+'/documents?page='+p+'&limit=100');out.push(...x.data);if(!x.has_more)return out;}}
const files=full?(await Promise.all(dirs.map(d=>walk(resolve(root,d))))).flat():[...new Set(changed.map(norm).filter(valid))];
if(!files.length){console.log('No changed FAQ files; nothing to synchronize.');process.exit(0);}
const old=dry?new Map():new Map((await docs()).map(x=>[x.name,x]));
for(const file of files.sort()){const name='github-faq/'+file,prev=old.get(name);try{const source=await readFile(resolve(root,file),'utf8');const body={name,text:'Source: '+file+'\nRepository: Rei-SwitchBot/faq\n\n'+source,indexing_technique:'high_quality',process_rule:{mode:'automatic'}};if(dry)console.log((prev?'Would update ':'Would create ')+file);else if(prev){await api('/datasets/'+id+'/documents/'+prev.id+'/update-by-text',{method:'POST',body:JSON.stringify(body)});console.log('Updated '+file);}else{await api('/datasets/'+id+'/document/create-by-text',{method:'POST',body:JSON.stringify(body)});console.log('Created '+file);}}catch(e){if(e.code==='ENOENT'&&prev){if(dry)console.log('Would delete '+file);else{await api('/datasets/'+id+'/documents/'+prev.id,{method:'DELETE'});console.log('Deleted '+file);}}else throw e;}}
