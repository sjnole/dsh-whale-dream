import test from "node:test";
import assert from "node:assert/strict";
import {createDraftStore,draftKey,normalizedDraft} from "../../lib/community/post-draft.js";

const a=draftKey({uid:"planet-a",authUid:"u-a"}),b=draftKey({uid:"planet-b",authUid:"u-b"});
const first={title:"初稿鲸🐋",body:"一\n\n二",boardId:"tools",images:[new Blob(["picture"],{type:"image/webp"})]};
const second={...first,title:"下一个版本",body:"正文".repeat(2500)};
test("drafts survive a fresh store, remain local to the profile and serialize writes in order",async()=>{
  const records=new Map(),written=[];
  const io=async (key,action,draft)=>{
    if(action==="get")return records.get(key);
    if(draft?.title===first.title)await new Promise(done=>setTimeout(done,8));
    written.push(draft?.title||"clear");
    if(draft) records.set(key,structuredClone(draft));else records.delete(key);
  };
  const store=createDraftStore(io);
  const slow=store.save(a,first),fast=store.save(a,second);
  assert.deepEqual(await store.read(b),{local:true,draft:null});
  assert.ok((await Promise.all([slow,fast])).every(Boolean));
  assert.deepEqual(written,[first.title,second.title]);
  const restored=(await createDraftStore(io).read(a)).draft;
  assert.equal(restored.body,second.body);assert.equal(restored.boardId,first.boardId);
  assert.equal(await restored.images[0].text(),"picture");
  await store.save(b,second);void store.save(a,first);void store.clear(a);
  assert.equal((await store.read(a)).draft,null);
  assert.equal((await store.read(b)).draft.title,second.title);
});
test("storage unavailable keeps an in-memory draft without writing a different user's data",async()=>{
  const blocked=createDraftStore(async()=>{throw Error("quota");});
  assert.equal(await blocked.save(a,first),false);
  assert.equal((await blocked.read(a)).draft.title,first.title);
  assert.deepEqual(await blocked.read(b),{draft:null,local:false});
  await blocked.clear(a);assert.equal((await blocked.read(a)).draft,null);
  assert.equal(await blocked.save("",second),false);
  assert.equal(draftKey({uid:"x"}),"");
});
test("draft retains at most nine valid photos, and never credentials or object URLs",()=>{
  const draft=normalizedDraft({...first,secret:"private",images:["blob:old",new Blob(["x"],{type:"text/html"}),...Array(11).fill(first.images[0])]});
  assert.equal(draft.images.length,9);
  assert.ok(draft.images.every(x=>x instanceof Blob));
  assert.ok(!Object.hasOwn(draft,"secret"));
  assert.equal(normalizedDraft({body:"",title:"",images:[]}),null);
});
