import test from "node:test";
import assert from "node:assert/strict";
import {createPostWriter} from "../../lib/community/post-publish.js";
const one="posts/user/original.webp",two="posts/user/upload.webp";
const profile={uid:"actor"};
const payload={boardId:"dev",title:"编辑验证",body:"全文内容",images:[one,two]};
function setup({legacy=false,metadataFailure=false,rpcFailure}={}){
  const calls=[],removed=[];
  const original=[{storage_path:one,mime_type:"image/webp",size_bytes:999,sort_order:0}];
  let rows=original.slice(),deletes=0,fail=metadataFailure;
  const writer=createPostWriter({
    api:async (url,options={})=>{
      calls.push([url,options.method||"GET"]);
      if(url.includes("/rpc/")){
        if(rpcFailure)throw rpcFailure;
        if(legacy)throw Object.assign(new Error("missing"),{status:404,code:"PGRST202"});
        assert.equal(options.body.p_post_id,null);assert.equal(options.body.p_media.length,payload.images.length);
        return {id:"abc",removed:["posts/user/unused.webp",one]};
      }
      if(url.includes("/community_posts")){
        if(options.method==="POST"||options.method==="PATCH")return [{id:"abc"}];
        return [{id:"abc",author_id:"actor",title:"编辑验证",body:"全文内容"}];
      }
      if(url.includes("/community_post_media")){
        if(options.method==="DELETE"){rows=[];return;}
        if(options.method==="POST"){
          if(fail){fail=false;throw Object.assign(new Error("metadata failure"),{status:409})}
          rows=options.body;return;
        }
        return rows.slice();
      }
      throw Error(url);
    },
    profileIdOf:p=>p.uid, currentThemeFrame:()=>null, isMissingPostFrame:()=>false,
    cloudDeletePost:async id=>{assert.equal(id,"abc");deletes++},
    deleteStorage:async paths=>removed.push(...paths), boardIdBySlug:async ()=>"board",
    prepareImages:async images=>images.map(path=>({path,uploaded:path===two,mime:"image/webp",size:200})),
  });
  return {writer,calls,removed,get rows(){return rows},get deletes(){return deletes}};
}
test("One transaction is preferred and still-used media are never deleted",async()=>{
  const s=setup();const result=await s.writer.cloudCreatePost(profile,payload);
  assert.equal(result.id,"abc");assert.equal(s.calls.length,1);assert.deepEqual(s.removed,[]);
});
test("A failed legacy media insert compensates only its newly-created post and new uploads",async()=>{
  const s=setup({legacy:true,metadataFailure:true});
  await assert.rejects(s.writer.cloudCreatePost(profile,payload),/metadata failure/);
  assert.equal(s.deletes,1);assert.deepEqual(s.removed,[two]);
});
test("Publication writer exposes creation only, including on older servers",async()=>{
  for(const legacy of [true,false]){
    const s=setup({legacy});assert.deepEqual(Object.keys(s.writer),["cloudCreatePost"]);
    await s.writer.cloudCreatePost(profile,payload);
    assert.ok(!s.calls.some(([,method])=>method==="PATCH"||method==="DELETE"));
  }
});
test("Permission error never retries via REST and ambiguous acknowledgements preserve media",async()=>{
  for(const [status,code] of [[403,"42501"],[0,"network_error"],[504,"gateway"]]){
    const s=setup({rpcFailure:Object.assign(new Error("rpc"),{status,code})});
    await assert.rejects(s.writer.cloudCreatePost(profile,payload));
    assert.equal(s.calls.length,1);assert.deepEqual(s.removed,status===403?[two]:[]);
  }
});
