import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { markPlayback } from "../../lib/community/mark-playback.js";
import { conversationStyles } from "../../lib/conversation-layout.js";
const base=new URL("../../",import.meta.url);
test("each brand plays its own palette, has a still for reduced motion and one GIF stream",async()=>{
  const sources=await Promise.all(["dark","light"].map(async tone=>"data:image/gif;base64,"+(await readFile(new URL("lib/assets/planet-logo-"+tone+".gif",base))).toString("base64")));
  const [dark,light]=sources.map(x=>markPlayback(x));
  assert.notEqual(dark,light);
  for(const original of sources) {
    for(const still of [false,true]) {
      const data=Buffer.from(markPlayback(original,still).split(",")[1],"base64");
      assert.equal(data.subarray(0,6).toString(),"GIF89a");
      assert.equal(data.indexOf("GIF89a",6),-1);
      assert.equal(data[data.length-1],0x3b);
      assert.equal(data.toString("latin1").split("\x21\xf9\x04\x09").length-1,still?1:102);
    }
  }
  assert.equal(markPlayback("not a gif"),"not a gif");
});
test("all shipped profile themes include the scene, subject and reply frame",async()=>{
  const path=new URL("lib/profile/assets/",base);
  const ids=(await readdir(path,{withFileTypes:true})).filter(f=>f.isDirectory());
  assert.ok(ids.length>=38);
  await Promise.all(ids.map(async id=>{
    const files=await readdir(new URL(id.name+"/",path));
    for(const name of ["environment.jpg","subject-still.png","frame-still.png"])assert.ok(files.includes(name),id.name+" missing "+name);
  }));
});
test("native Markdown tables use the active text and canvas without changing column strategy",async()=>{
  const legacy=await readFile(new URL("lib/client-base.js",base),"utf8");
  assert.doesNotMatch(legacy,/\[data-chat-node-key\] table \{ background-color:var\(--wd-palette-code\)/);
  const part=conversationStyles.slice(conversationStyles.indexOf("[data-chat-node-key]"));
  assert.match(part,/table:has\(> thead\)/);
  assert.match(part,/--wd-table-hairline/);
  assert.match(part,/padding: 10px var\(--wd-table-pad\)/);
  assert.match(part,/div:not\(\.md-table-wide\)[^{]+\{\s*min-width: min\(100px, 28%\)/);
  assert.doesNotMatch(part,/(?:^|\s)(?:width|max-width|overflow-x|text-align):/);
});
