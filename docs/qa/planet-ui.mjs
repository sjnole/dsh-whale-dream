import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {setImmediate as nextTick} from "node:timers/promises";
import {readOutputImage,createFilePreviewPool} from "../../lib/file-thumbnails.js";
import {commentThreads,topThree,applyCommentLike} from "../../lib/community/discussion-state.js";
import {cursorAfter,olderFilter,missingRows,scopeHighlights,savedWindow} from "../../lib/community/discovery.js";

const response = (fields={}) => ({ok:true,value:{data:new Uint8Array([1,2,3]),offset:0,eof:true,...fields}});
const host = readBytes => ({workspaceFiles:{readBytes}});

test("file preview requests stay in the owning DSH workspace and reject incomplete images", async()=>{
  const life = new AbortController(), signal=life.signal;
  let calls=0;
  const remote=host(async(...args)=>{
    calls++;assert.deepEqual(args,["owner","dir/output.SVG",{},signal]);return response();
  });
  assert.equal((await readOutputImage(remote,"owner","dir\\output.SVG",3,signal)).type,"image/svg+xml");
  for(const [session,path,size] of [["","a.png",0],["owner","a.pdf",30],["owner","a.png",32*1024*1024+1]]){
    assert.equal(await readOutputImage(remote,session,path,size,signal),null);
  }
  for(const fields of [{offset:1},{eof:false},{data:new Uint8Array(0)}]){
    assert.equal(await readOutputImage(host(()=>response(fields)),"owner","a.png",3,signal),null);
  }
  life.abort();
  assert.equal(await readOutputImage(remote,"owner","a.png",0,signal),null);
  assert.equal(calls,1);
});

test("preview queue limits reads to two, discards stale work and caches per session", async()=>{
  const waits=[],urls=[],reads=[],cleanups=[];
  const remote=host((sid,path,_,signal)=>new Promise(ok=>{
    reads.push([sid,path]);waits.push(()=>ok(response()));
    signal.addEventListener("abort",()=>ok(response()),{once:true});
  }));
  const pool=createFilePreviewPool(remote,{},blob=>blob);
  function observe(id,sessionId="a"){
    const cancel=pool.observe(null,{id,sessionId,size:3,time:1},id+".png",url=>urls.push(url));
    cleanups.push(cancel);
    return cancel;
  }
  try {
    const first=observe("A"); observe("B"); observe("C"); const fourth=observe("D");
    assert.equal(reads.length,2);
    fourth();first();await nextTick();
    assert.equal(reads.length,3);
    assert.equal(urls.length,0);
    for(const done of waits) done();
    await nextTick();
    assert.equal(urls.length,2);
    observe("B");await nextTick();
    assert.equal(urls.length,3);assert.equal(reads.length,3);
    assert.equal(new Set(urls).size,3);
    observe("B","b");
    assert.deepEqual(reads.at(-1),["b","B.png"]);
    pool.dispose();await nextTick();assert.equal(urls.length,3);
  } finally { for(const close of cleanups)close();pool.dispose(); }
});

test("received photo prefers the native attachment thumbnail without reading files",async()=>{
  let calls=0,url;
  const pool=createFilePreviewPool(host(()=>{calls++;return response();}),{peekThumbnail:()=>"blob:host"});
  const stop=pool.observe(null,{id:"file",sessionId:"a",original:{attachment:{id:"image"}}},"a.png",s=>url=s);
  await nextTick();stop();pool.dispose();
  assert.equal(url,"blob:host");assert.equal(calls,0);
});

test("comments rank by likes then creation then id and retain direct reply targets",()=>{
  const rows=[["e",12,null,1],["b",10,"a"],["a",10],["d",4,"c"],["c",9,"b"]]
    .map(([id,likeCount,parentId,deletedAt])=>({id,likeCount,createdAt:5,parentId,deletedAt,liked:false}));
  assert.deepEqual(topThree(rows).map(c=>c.id),["a","b","c"]);
  const threads=commentThreads(rows.slice(1));
  assert.equal(threads.length,1);assert.equal(threads[0].root.id,"a");
  assert.equal(threads[0].replies.find(r=>r.id==="d").parentId,"c");
  assert.equal(commentThreads(rows.slice(-1))[0].root.id,"c");
  const post={comments:rows,topComments:topThree(rows)};
  const next=applyCommentLike(post,rows[1]);
  assert.equal(next.topComments[0].id,"b");assert.equal(next.comments[1].likeCount,11);
  assert.equal(rows[1].likeCount,10);
  assert.deepEqual(applyCommentLike(next,rows[1]),next);
  assert.deepEqual(applyCommentLike(next,next.comments[1]),post);
});

test("history cursor preserves equal-time ordering, board scope and each pick scope",async()=>{
  const stamp="2026-12-16T23:59:58.999983+08:00";
  const row={id:"foo",created_at:stamp};
  assert.equal(cursorAfter([row],40),null);
  const older=new URLSearchParams(olderFilter(cursorAfter([row],1),"b2"));
  assert.equal(older.get("board_id"),"eq.b2");
  assert.equal(older.get("or"),"(created_at.lt."+stamp+",and(created_at.eq."+stamp+",id.lt.foo))");
  assert.equal(older.get("order"),"created_at.desc,id.desc");
  for(const boardId of [null,"b2"]){
    const queries=[];
    const rows=await scopeHighlights(async q=>{queries.push(new URLSearchParams(q));return [row];},boardId);
    assert.deepEqual(rows,[row]);assert.equal(queries.length,2);
    for(const q of queries)assert.equal(q.get("board_id"),boardId?"eq.b2":null);
    assert.equal(queries[0].get(boardId?"board_pinned":"pinned"),"eq.true");
    assert.equal(queries[1].get("limit"),"3");
    assert.match(queries[1].get("order"),/^like_count.desc/);
  }
  assert.equal(missingRows([[row],[row]],[row]).length,0);
  const bookmarks=Array.from({length:103},(_,i)=>({post_id:"item"+i}));
  const ids=await savedWindow(q=>new URLSearchParams(q).get("id"),bookmarks,100,[{id:"item101"}]);
  assert.equal(ids,"in.(item100,item102)");
});

test("shipped client includes scoped carousel, DSH controls and comment RPCs with obsolete UI removed",async()=>{
  const base=new URL("../../",import.meta.url);
  const [source,pkg]=await Promise.all(["lib/client.js","package.json"].map(name=>readFile(new URL(name,base),"utf8")));
  assert.ok(source.startsWith("/* Whale Dream community integration "+JSON.parse(pkg).version+" "));
  for(const name of ["wd-pick-dots","community_comment_page","community_planet_inbox","wd-plan-name","wd-pv-native-tools","wd-session-files-thumb","ImageLightbox","FileTypeIcon"]){
    assert.ok(source.includes(name),"missing "+name);
  }
  for (const name of ["community_board_members","wd-sky-pager","wd-sent-pager","wd-pv-size"]){
    assert.ok(!source.includes(name),"unexpected obsolete element "+name);
  }
});

test("1.20 release keeps the original all-boards planet, theme GIFs, draft storage and native width axis",async()=>{
  const base=new URL("../../",import.meta.url);
  const [client,dark,light,world]=await Promise.all(["lib/client.js","lib/assets/planet-logo-dark.gif","lib/assets/planet-logo-light.gif","lib/assets/community-mark.webp"].map(name=>readFile(new URL(name,base))));
  const source=client.toString();
  for(const logo of [dark,light]){
    assert.equal(logo.subarray(0,3).toString(),"GIF");
    assert.ok(source.includes("data:image/gif;base64,"+logo.toString("base64")),"original GIF embedded for Desktop");
  }
  assert.ok(!source.includes("/assets/planet-logo-"));
  assert.ok(!dark.equals(light));assert.equal(world.subarray(8,12).toString(),"WEBP");
  for(const term of ["wd-sky-all-icon","wd-cm-mark-img","wd-profile-landscape","community-mark.webp","post-drafts","author_frame_id","actor_frame_id","--wd-wide-gain","--dsh-chat-content-width-resolved"]){
    assert.ok(source.includes(term),"missing "+term);
  }
  assert.equal(source.includes("cloudUpdatePost"),false);
});