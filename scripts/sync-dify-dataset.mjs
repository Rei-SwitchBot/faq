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
const chunkPrefix=file=>'github-faq/'+file+'::faq-';
const documentName=(file,index)=>chunkPrefix(file)+String(index).padStart(4,'0');
async function walk(d){const out=[];for(const e of await readdir(d,{withFileTypes:true})){const p=resolve(d,e.name);if(e.isDirectory())out.push(...await walk(p));else if(e.isFile()&&valid(relative(root,p)))out.push(norm(relative(root,p)));}return out;}
async function api(path,opt={}){const r=await fetch(base+path,{...opt,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',...opt.headers}});if(!r.ok)throw Error((opt.method||'GET')+' '+path+' failed ('+r.status+'): '+await r.text());return r.status===204?null:r.json();}
async function docs(){const out=[];for(let p=1;;p++){const x=await api('/datasets/'+id+'/documents?page='+p+'&limit=100');out.push(...x.data);if(!x.has_more)return out;}}
function splitFaq(source){
  const lines=source.replace(/\r\n/g,'\n').split('\n');
  const title=lines.find(line=>/^##\s+/.test(line))?.replace(/^##\s+/,'').trim()||'FAQ';
  const starts=[];
  for(let index=0;index<lines.length;index++)if(/^###\s+/.test(lines[index]))starts.push(index);
  if(!starts.length)return [{title,content:source.trim()}];
  return starts.map((start,index)=>{
    const end=starts[index+1]??lines.length;
    const content=lines.slice(start,end).join('\n').trim();
    return {title:content.match(/^###\s+(.+)/m)?.[1]?.trim()||title,content};
  }).filter(chunk=>chunk.content);
}
async function remove(documents,dry){
  for(const doc of documents){
    if(dry)console.log('Would delete '+doc.name);
    else{await api('/datasets/'+id+'/documents/'+doc.id,{method:'DELETE'});console.log('Deleted '+doc.name);}
  }
}
const files=full?(await Promise.all(dirs.map(d=>walk(resolve(root,d))))).flat():[...new Set(changed.map(norm).filter(valid))];
if(!files.length){console.log('No changed FAQ files; nothing to synchronize.');process.exit(0);}
const old=dry?[]:await docs();
for(const file of files.sort()){
  const legacyName='github-faq/'+file;
  const existing=old.filter(doc=>doc.name===legacyName||doc.name.startsWith(chunkPrefix(file)));
  try{
    const source=await readFile(resolve(root,file),'utf8');
    const chunks=splitFaq(source);
    if(dry){console.log('Would replace '+file+' with '+chunks.length+' FAQ chunks.');continue;}
    await remove(existing,false);
    for(const [index,chunk] of chunks.entries()){
      const body={name:documentName(file,index+1),text:'Source: '+file+'\nFAQ title: '+chunk.title+'\nRepository: Rei-SwitchBot/faq\n\n'+chunk.content,indexing_technique:'high_quality',process_rule:{mode:'automatic'}};
      await api('/datasets/'+id+'/document/create-by-text',{method:'POST',body:JSON.stringify(body)});
      console.log('Created '+body.name);
    }
  }catch(e){if(e.code==='ENOENT')await remove(existing,dry);else throw e;}
}
