import assert from "node:assert/strict";
import test from "node:test";
import {createAttachmentReferences, matchSentReference} from "../../lib/attachment-references.js";

export function exercise(create, size=10000, settles=80) {
  const id = "fixture";
  const upload = seq => ({type:"event",event:{type:"user/message",seq,time:seq,data:{
    id:"message-"+seq,source:{kind:"user"},
    content:[{type:"text",text:"同名图片"},{type:"image",attachment:{attachmentId:"img-"+seq,name:"image.png",bytes:128}}]
  }}});
  const entries = Array.from({length:size},(_,i) => i%100===0 ? upload(i) : {type:"event",event:{type:"assistant/message",seq:i,data:{}}});
  let listener, reads=0, changes=0;
  const snapshot={revision:1,change:{kind:"replace"},get entries(){reads++;return entries}};
  const binding={eventSource:{getSnapshot:()=>snapshot,subscribe:fn=>{listener=fn;return()=>{listener=null}}}};
  const refs=create({get:key=>key==="sessions"?{binding:()=>binding}:undefined});
  refs.subscribe(()=>changes++);
  const original=refs.listSession(id);
  const coldReads=reads;
  const start=performance.now();
  const push=change=>{snapshot.revision++;snapshot.change=change;listener()};
  for(let i=0;i<settles;i++){
    push({kind:"append",entries:[{type:"event",event:{type:"assistant/message", seq:size+i,data:{}}}]});
    push({kind:"settle-assistant",attemptId:String(i),entry:{type:"event",event:{type:"assistant/message"}}});
  }
  const ms=performance.now()-start;
  const result={history:size,settles,rereads:reads-coldReads,notifications:changes,sameList:original===refs.listSession(id),ms:+ms.toFixed(2)};
  const row=upload(size+settles);
  entries.push(row);
  push({kind:"append",entries:[row]});
  assert.equal(refs.listSession(id).length,original.length+1);
  entries.pop();
  push({kind:"replace"});
  assert.equal(refs.listSession(id).length,original.length);
  // A missed revision may contain an upload. A settle event must not hide it.
  snapshot.revision++;entries.push(row);push({kind:"settle-assistant"});
  assert.equal(refs.listSession(id).length,original.length+1);
  refs.dispose();
  assert.equal(listener,null);
  return result;
}

test("assistant updates skip history and preserve upload identity",()=>{
  const result=exercise(createAttachmentReferences);
  assert.equal(result.rereads,0);
  assert.equal(result.notifications,0);
  assert.equal(result.sameList,true);
});
test("links out of order, repeated images and literal labels preserve occurrence identity",()=>{
  const text="⟦图1⟧文本 ⟦图2⟧\n⟦图1⟧\n⟦图2⟧";
  const packet={batch:"00000000-0000-4000-8000-000000000001",items:[{number:1,label:"图1",name:"a"},{number:2,label:"图2",name:"b"}],
    refs:[{at:text.indexOf("⟦图2⟧"),n:2},{at:text.lastIndexOf("⟦图1⟧"),n:1},{at:text.lastIndexOf("⟦图2⟧"),n:2}]};
  const first=matchSentReference(text,0,packet);
  assert.equal(first.start,packet.refs[0].at);
  const second=matchSentReference(text,first.end,packet);
  assert.equal(second.data.name,"a");
  const third=matchSentReference(text,second.end,packet);
  assert.equal(third.data.id,first.data.id);
  assert.equal(matchSentReference(text,0,undefined),undefined);
  assert.equal(matchSentReference("⟦图3⟧",0,{...packet,refs:[{at:0,n:1}]}),undefined);
});
test("legacy UUID chips always shorten, but only a confirmed label and batch can navigate",()=>{
  const batch="12345678-1234-4000-8000-123456789abc";
  const packet={batch,items:[{number:1,label:"图1",name:"image.png"}]};
  for(const text of ["⟦图1·WD-"+batch+"-1⟧","[图1-WD-"+batch+"-1]","[[图 1·WD-"+batch+"-1]]"]){
    const node=matchSentReference(text,0,packet);
    assert.equal(node.data.label,"图1");
    assert.equal(node.end,text.length);
    assert.ok(node.data.mapped);
    assert.equal(matchSentReference(text,0).data.mapped,false);
    assert.equal(matchSentReference(text,0,{...packet,batch:"other"}).data.mapped,false);
  }
});
