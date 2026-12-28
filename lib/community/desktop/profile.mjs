// Only the local desktop owner can request a change. No user-supplied paths,
// URLs, YAML, credentials or command fragments are accepted by the route.
import {readFileSync, writeFileSync, renameSync, lstatSync, unlinkSync} from "node:fs";
import {join, dirname, resolve, isAbsolute, basename} from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";
import {randomUUID} from "node:crypto";
import assert from "node:assert/strict";
import {prepare, hash, verifyNative} from "./prepare.mjs";

const native="@deepseek-ai/dsh-experimental-liveshare";
const begin="# BEGIN Whale Planet system proxy";
const end="# END Whale Planet system proxy";
const conflict=/liveshare-share-host|whale-system-liveshare|dsh-experimental-liveshare|^\.\.\./m;
const eolOf=s=>s.includes("\r\n")?"\r\n":"\n";

// The DSH YAML editor may fold a long !!js scalar across lines or insert
// another plugin before our trailing comment. Match the original digest
// exactly and return any additional rows byte-for-byte to their owner.
function ownedPrefix(section,digest){
  const cuts=[section.length];
  for(const m of section.matchAll(/(?<=\n)(?=- |# |\r?\n)/g)){
    if(m.index>0)cuts.push(m.index);
    if(cuts.length>12)break;
  }
  for(const cut of cuts){
    const candidate=section.slice(0,cut).replaceAll("\r\n","\n");
    const unfolded=candidate.replace(/^( +[\w]+: !!js [^\n]*)(?:\n {10}[^ \n][^\n]*)+/gm,
      scalar=>scalar.replaceAll("\n          "," "));
    for(const body of [candidate,unfolded]){
      if(hash(body)===digest)return {body,extra:section.slice(cut)};
    }
  }
  throw Error("Local adapter block changed");
}
const fileText=path=>{
  const stat=lstatSync(path,{throwIfNoEntry:false});
  if(!stat)return null;
  assert(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=2097152);
  const bytes=readFileSync(path), text=bytes.toString("utf8");
  assert(Buffer.from(text).equals(bytes));
  return text;
};

export function addBlock(previous,patch){
  const raw=previous??"";
  assert(!raw.includes(begin)&&!raw.includes(end)&&!conflict.test(raw));
  const eol=eolOf(raw), body=patch.replaceAll("\r\n","\n").trimEnd()+"\n";
  const empty=/^\[\](?:\r?\n)?$/.test(raw);
  assert(empty||raw.trim()!=="[]");
  const flag=previous===null?"absent":empty?(raw.endsWith("\n")?"empty":"empty-inline"):
    !raw||raw.endsWith("\n")?"normal":"append";
  const prefix=empty?"":raw+(flag==="append"?eol:"");
  return prefix+begin+" "+hash(body)+" "+flag+eol+body.replaceAll("\n",eol)+end+eol;
}

// This is also the format used by the original standalone installer. Leave
// other profile patches, even ones added after activation, in their own order.
export function readBlock(raw){
  if(raw==null||(!raw.includes(begin)&&!raw.includes(end)))return null;
  assert(raw.split(begin).length===2&&raw.split(end).length===2);
  const start=raw.indexOf(begin),finish=raw.indexOf(end),nl=raw.indexOf("\n",start);
  assert((!start||raw[start-1]==="\n")&&nl>start&&finish>nl&&raw[finish-1]==="\n");
  const header=raw.slice(start+begin.length,nl).trim();
  const valid=/^([0-9a-f]{64}) (normal|empty|empty-inline|append|absent)$/.exec(header);
  assert(valid);
  const {body,extra}=ownedPrefix(raw.slice(nl+1,finish),valid[1]);
  const flag=valid[2],eol=eolOf(raw),tail=raw.slice(finish+end.length);
  assert(!tail||/^\r?\n/.test(tail));
  const after=extra+tail.replace(/^\r?\n/,"");
  let before=raw.slice(0,start);
  if(!before&&!after){
    if(flag==="absent")return {body,remainder:null};
    if(flag==="empty")before="[]"+eol;
    if(flag==="empty-inline")before="[]";
  }
  if(flag==="append"&&!after)before=before.replace(/\r?\n$/,"");
  return {body,remainder:before+after};
}

function snapshot(profile){
  assert(profile.name==="desktop"&&isAbsolute(profile.home));
  const dir=join(profile.home,"profiles","desktop");
  const file=join(dir,"cordis.patch.yml");
  assert(resolve(profile.dir)===dir&&resolve(profile.patchPath)===file);
  for(const path of [dir,dirname(dir)]){
    const stat=lstatSync(path);
    assert(stat.isDirectory()&&!stat.isSymbolicLink());
  }
  const original=fileText(file);
  const block=readBlock(original);
  const others=block?block.remainder:original;
  const layers=new Set([join(profile.home,"cordis.patch.yml"),...(profile.overlayPaths||[])]);
  assert(!conflict.test(others||"")&&Array.from(layers).every(path=>
    resolve(path)===file||!conflict.test(fileText(path)||"")));
  return {dir,file,original,block};
}

function supported(profile,dir,block){
  if(!Array.from(profile.startedBundles||[]).includes(native))return "disabled";
  try{
    const current=verifyNative();
    if(block){
      const match=/^\s+name: '(file:[^'\n]+)'$/m.exec(block.body);
      const file=fileURLToPath(match[1]),root=dirname(dirname(file));
      assert(dirname(root)===dir&&/^whale-share-(?:\d{13}|[a-f0-9]{20})$/.test(basename(root)));
      assert(file===join(root,"lib","index.js"));
      for(const path of [root,join(root,"lib")])assert(lstatSync(path).isDirectory());
      assert(fileText(join(root,"cordis.patch.yml"))?.replaceAll("\r\n","\n").trimEnd()===block.body.trimEnd());
      assert(fileText(join(root,"lib","network.mjs"))===readFileSync(new URL("network.mjs",import.meta.url),"utf8"));
      assert(fileText(file));
      const installed=JSON.parse(fileText(join(root,"package.json")));
      assert(installed.name===native&&installed.private===true);
      if(installed.version!==current.version)return "upgrade";
    }
    return "ok";
  }catch{return "unsupported";}
}
export function proxyStatus(profile){
  try{
    const {dir,block}=snapshot(profile);
    return {enabled:Boolean(block),state:supported(profile,dir,block)};
  }catch{return {state:"conflict"};}
}

async function parser(){
  const modules=join(dirname(process.execPath),"resources","app.asar","dsh","node_modules");
  const {loadOptionalPatches,composeEntries}=await import(pathToFileURL(join(modules,"@deepseek-ai/dsh-app-boot/lib/index.js")).href);
  const rows=path=>loadOptionalPatches("whale-share",path)||[];
  const live=rows(join(modules,native,"cordis.patch.yml"));
  return (file,want)=>{
    const active=composeEntries([live,rows(file)]).filter(e=>!e.disabled&&
      ["liveshare-share-host","whale-system-liveshare"].includes(e.id));
    assert.equal(active.length,1,"Expected one LiveShare host");
    assert.equal(active[0].id,want?"whale-system-liveshare":"liveshare-share-host");
  };
}

export async function setProxy(profile,enabled){
  assert.equal(typeof enabled,"boolean");
  const check=await parser();
  const {dir,file,original,block}=snapshot(profile);
  const state=supported(profile,dir,block);
  if(enabled===Boolean(block)&&!(enabled&&state==="upgrade"))return proxyStatus(profile);
  if(enabled)assert(state==="ok"||state==="upgrade");
  check(file,Boolean(block));
  const next=enabled?addBlock(block?block.remainder:original,prepare(dir).patch):block.remainder;
  const tag=file+".whale-share-"+randomUUID();
  const pending=tag+".tmp",backup=tag+".bak";
  writeFileSync(pending,next??"[]\n",{mode:0o600,flag:"wx"});
  try{
    check(pending,enabled);
    if(original!==null)writeFileSync(backup,original,{mode:0o600,flag:"wx"});
    assert.equal(fileText(file),original,"Profile changed since inspection");
    if(next===null)unlinkSync(file);
    else renameSync(pending,file);
  }finally{
    try{unlinkSync(pending);}catch(error){if(error.code!=="ENOENT")throw error;}
  }
  assert.equal(fileText(file),next);
  return proxyStatus(profile);
}
