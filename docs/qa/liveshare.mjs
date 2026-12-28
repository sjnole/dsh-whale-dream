import test from "node:test";
import assert from "node:assert/strict";
import {createLiveShareBridge,relayOrigin,ownShares,MAX_SHARE_AGE} from "../../lib/community/liveshare.js";
import {canRecheckShare, shareView, watchShareResume, shareNetworkMessage} from "../../lib/community/share-network.js";
const origin="https://relay.example.org";
const cloudUrl="https://auth.example.org";
const person={uid:"user",authUid:"login",status:"active"};
const ok=value=>({ok:true,value});
const row={shareId:"local-a",link:origin+"/?shareId=local-a",sessionId:"a",sessionTitle:"Agent",createdAt:new Date().toISOString(),allowsFork:true,sessionMode:"write",online:true};
function setup(options={}) {
  let state, saved=options.saved, user=person.authUid;
  const calls=[];
  const host={
    async relay(){calls.push("get");return ok({effective:saved})},
    async setRelay({relayUrl}){calls.push("set");assert.equal(relayUrl,origin);if(!options.ignore)saved=relayUrl;return ok({override:relayUrl})},
    testRelay: options.legacy ? undefined : async () => {
      calls.push("testRelay");
      if (options.probeChange !== undefined) saved=options.probeChange;
      if (options.probeError) throw options.probeError;
      if (options.reject) return {ok:false};
      if (options.signoutDuringProbe) bridge.identify(null);
      return ok(options.probe || {ok:true,httpReachable:true,blocking:false});
    },
    async identity({relay}){calls.push("identity");return ok({state:options.state||"verified",subjectId:options.other?"else":person.uid,relay})},
    async list(){calls.push("list");return ok({shares:[row]})},
  };
  const bridge=createLiveShareBridge({
    ctx:{get:key=>!options.disabled&&key==="remote.liveshareShares"?host:undefined},cloudUrl,
    authId:()=>user,
    async api(path){
      calls.push("config");assert.ok(path.startsWith("/rest/v1/community_liveshare_service?"));
      if (options.configError) throw options.configError;
      return options.empty?[]:[{relay_origin:options.url||origin}];
    },
    async fetcher(url,init){
      assert.equal(url,origin+"/__planet/service");
      assert.equal(init.credentials,"omit");assert.equal(init.headers,undefined);assert.equal(init.redirect,"error");
      calls.push("check");
      if (options.pageError) throw options.pageError;
      if (options.pageStatus) return {ok:false,status:options.pageStatus};
      if(options.change)saved=options.change;
      if(options.logout)bridge.identify(null);
      return {ok:true,json:async()=>({service:"whale-planet-liveshare",protocol:1,origin,membership:cloudUrl,ready:!options.offline})};
    }
  });
  bridge.watch(value=>state=value);
  return {bridge,calls,get phase(){return state.phase},logout:()=>{user=null}};
}
test("Planet configures an empty native LiveShare address after sign-in and reads it back, with no share creation",async()=>{
  const s=setup(); assert.deepEqual(s.calls,[]);
  s.bridge.identify(person);await s.bridge.refresh();assert.equal(s.phase,"ready");
  assert.deepEqual(s.calls,["get","config","check","get","set","get","testRelay","get"]);
  s.bridge.identify(person);assert.equal(s.calls.length,8);
  const {rows}=await s.bridge.list(person.uid);
  assert.equal(rows.length,1);assert.equal(rows[0].link,row.link);assert.equal(rows[0].fork,true);
  s.logout();assert.equal((await s.bridge.list(person.uid)).rows.length,0);
  s.bridge.dispose();
});
test("Custom servers, manual changes, no host, failed checks and logout never trigger a relay write",async()=>{
  for(const [opts,phase] of [[{saved:"https://custom.example.org"},"custom"],[{change:"https://manual.example.org"},"custom"],[{saved:origin},"ready"],[{empty:true},"waiting"],[{url:"http://bad.insecure"},"waiting"],[{disabled:true},"disabled"],[{offline:true},"unavailable"],[{logout:true},"signed-out"]]){
    const s=setup(opts);s.bridge.identify(person);await s.bridge.refresh();assert.equal(s.phase,phase);
    assert.ok(!s.calls.includes("set"));s.bridge.dispose();
  }
  for(const url of ["http://example.org","https://foo.example.org/p","https://127.0.0.1","https://example.org?unsafe","https://bad.test","https://bad.example.org:1234","https://me@domain.org"])
    assert.equal(relayOrigin(url),"");
});
test("Unconfirmed writes, inactive membership and other Planet subjects hide all links",async()=>{
  const s=setup({ignore:true});s.bridge.identify(person);await s.bridge.refresh();assert.equal(s.phase,"native");s.bridge.dispose();
  const k=setup({other:true});k.bridge.identify({...person,status:"muted"});await k.bridge.refresh();
  assert.equal(k.phase,"signed-out");assert.deepEqual(k.calls,[]);
  k.bridge.identify(person);await k.bridge.refresh();assert.equal((await k.bridge.list(person.uid)).phase,"other");
  assert.ok(!k.calls.includes("list"));k.bridge.dispose();
});
test("A renderer success alone cannot mark a blocked, changed or abandoned DSH relay ready",async()=>{
  for(const [opts,phase] of [
    [{probe:{ok:false,httpReachable:false,error:"This operation was aborted"}},"host-offline"],
    [{probeChange:"https://custom.example.org"},"custom"],[{probeChange:""},"manual"],
    [{legacy:true},"unsupported"],[{reject:true},"native"],[{signoutDuringProbe:true},"signed-out"],
  ]){
    const s=setup({saved:origin,...opts});
    s.bridge.identify(person);await s.bridge.refresh();assert.equal(s.phase,phase);
    assert.deepEqual((await s.bridge.list(person.uid)).rows,[]);
    assert.ok(!s.calls.includes("identity")&&!s.calls.includes("set")&&!s.calls.includes("list"));
    s.bridge.dispose();
  }
});
test("A failed setting lookup or page check does not blame the DSH connection",async()=>{
  const interrupted = new DOMException("This operation was aborted","AbortError");
  for(const [opts,phase] of [
    [{configError:{code:"network_error",status:0}},"config-offline"],
    [{configError:{message:"fetch failed",status:401}},"unavailable"],
    [{configError:{status:404}},"waiting"],
    [{pageError:interrupted},"page-offline"],
    [{pageError:TypeError("Failed to fetch")},"page-offline"],
    [{pageStatus:503},"unavailable"], [{pageStatus:404},"unavailable"],
    [{probeError:interrupted},"host-offline"],
    [{probeError:interrupted,probeChange:"https://custom.example.org"},"custom"],
    [{probeError:Error("IPC not available")},"native"],
    [{probe:{ok:false,error:"HTTP 403: network error"}},"unavailable"],
  ]) {
    const s=setup({saved:origin,...opts});
    try {
      s.bridge.identify(person);await s.bridge.refresh();
      assert.equal(s.phase,phase);
      assert.equal(s.calls.includes("testRelay"),Boolean(opts.probeError||opts.probe));
      assert.ok(!s.calls.includes("set")&&!s.calls.includes("identity")&&!s.calls.includes("list"));
      assert.deepEqual((await s.bridge.list(person.uid)).rows,[]);
    } finally { s.bridge.dispose(); }
  }
});

test("Opening the hub reuses a fresh failure briefly, while a healthy check keeps its full cache",async t=>{
  t.mock.timers.enable({apis:["Date"],now:100000});
  const probe={ok:false,httpReachable:false,error:"This operation was aborted"};
  const s=setup({probe,saved:origin});
  const count=()=>s.calls.filter(x=>x==="testRelay").length;
  try {
    s.bridge.identify(person);await s.bridge.refresh();
    assert.equal(s.phase,"host-offline");
    probe.ok=true;
    t.mock.timers.tick(3999);
    await s.bridge.refresh(false);
    assert.equal(count(),1);
    t.mock.timers.tick(1);
    await s.bridge.refresh(false);
    assert.equal(s.phase,"ready");
    assert.equal(count(),2);
    t.mock.timers.tick(59999);await s.bridge.refresh(false);
    assert.equal(count(),2);
    t.mock.timers.tick(1);await s.bridge.refresh(false);
    assert.equal(count(),3);
    assert.ok(!s.calls.includes("set"));
  } finally {s.bridge.dispose();}
});

test("A window switch after changing proxy routes rechecks once and bypasses cached errors",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const probe={ok:false,httpReachable:false,error:"This operation was aborted"};
  const s=setup({probe,saved:origin});
  const doc=Object.assign(new EventTarget(),{defaultView:new EventTarget(),hidden:false});
  let refreshed;
  const stop=watchShareResume(doc,()=>{ refreshed=s.bridge.refresh(); });
  try {
    s.bridge.identify(person);await s.bridge.refresh();
    assert.equal(s.phase,"host-offline");
    probe.ok=true;probe.httpReachable=true;
    await s.bridge.refresh(false);
    assert.equal(s.phase,"host-offline");
    doc.defaultView.dispatchEvent(new Event("focus"));
    doc.dispatchEvent(new Event("visibilitychange"));
    t.mock.timers.tick(349);
    assert.equal(refreshed,undefined);
    t.mock.timers.tick(1);
    await refreshed;
    assert.equal(s.phase,"ready");
    assert.equal(s.calls.filter(x=>x==="testRelay").length,2);
    assert.ok(!s.calls.includes("set")&&!s.calls.includes("list"));
  } finally {stop();s.bridge.dispose();}
});

test("No delayed refresh after blur, a hidden tab, or leaving the share hub",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const doc=Object.assign(new EventTarget(),{defaultView:new EventTarget(),hidden:false});
  let calls=0;
  const stop=watchShareResume(doc,()=>calls++);
  const focus=()=>doc.defaultView.dispatchEvent(new Event("focus"));
  focus();doc.defaultView.dispatchEvent(new Event("blur"));t.mock.timers.tick(500);
  focus();doc.hidden=true;doc.dispatchEvent(new Event("visibilitychange"));focus();t.mock.timers.tick(500);
  doc.hidden=false;focus();stop();focus();doc.dispatchEvent(new Event("visibilitychange"));t.mock.timers.tick(500);
  assert.equal(calls,0);
});

test("Only offline, unexpired shares get offline guidance, and only for verified owners",()=>{
  const online={expiry:200,online:true}, offline={expiry:300,online:false};
  const view=(rows,phase="ready")=>shareView({phase,rows},100);
  assert.deepEqual(view([]),{phase:"ready",rows:[]});
  assert.equal(view([online,offline]).phase,"ready");
  assert.deepEqual(view([{...online,expiry:100},offline]),{phase:"links-offline",rows:[offline]});
  assert.deepEqual(view([{...offline,expiry:99}]),{phase:"ready",rows:[]});
  for(const phase of ["authorize","other","signed-out","custom","unavailable","native"]) {
    assert.deepEqual(view([offline],phase),{phase,rows:[]});
    assert.equal(canRecheckShare(phase),false);
  }
  for(const phase of ["config-offline","page-offline","host-offline","links-offline"]) assert.equal(canRecheckShare(phase),true);
});

test("Refreshing after a native timeout recovers while retaining the relay",async()=>{
  const probe={ok:false,httpReachable:false};
  const s=setup({probe,saved:origin});
  s.bridge.identify(person);await s.bridge.refresh();assert.equal(s.phase,"host-offline");
  probe.ok=true;probe.httpReachable=true;
  await s.bridge.refresh();assert.equal(s.phase,"ready");assert.ok(!s.calls.includes("set"));s.bridge.dispose();
});
test("a relay without verified identity support is never advertised as ready to authorize",async()=>{
  for(const [state,phase] of [["relay-unsupported","identity-missing"],["unverified","authorize"],["expired","authorize"],["unknown","native"]]){
    const s=setup({state});
    s.bridge.identify(person);await s.bridge.refresh();
    assert.equal((await s.bridge.list(person.uid)).phase,phase);
    assert.ok(!s.calls.includes("list"));s.bridge.dispose();
  }
});

test("only a verified service move after a failed native check can change a former Planet URL",async()=>{
  const old="https://whale-planet.jie355895.workers.dev";
  const next="https://whale-planet-jie355895.pages.dev";
  const custom="https://my-relay.example.org";
  for(const [previous,replaces,oldUp,newUp,writes,expected] of [
    [custom,old,false,true,[],"custom"], [old,null,false,true,[],"unavailable"],
    [old,old,true,true,[],"ready"], [old,old,false,true,[next],"ready"],
    [old,old,false,false,[next,old],"host-offline"],
  ]){
    let saved=previous,phase;
    const changed=[];
    const remote={
      async relay(){return ok({effective:saved})},
      async setRelay({relayUrl}){changed.push(relayUrl);saved=relayUrl;return this.relay()},
      async testRelay(){return ok({ok:saved===old?oldUp:newUp})},
    };
    const b=createLiveShareBridge({ctx:{get:()=>remote},authId:()=>person.authUid,cloudUrl,
      async api(){return [{relay_origin:next}]},
      async fetcher(){return {ok:true,json:async()=>({service:"whale-planet-liveshare",origin:next,membership:cloudUrl,protocol:1,ready:true,replaces})}},
    });
    b.watch(s=>phase=s.phase);b.identify(person);await b.refresh();assert.deepEqual(changed,writes);assert.equal(phase,expected);b.dispose();
  }
});
test("Only this relay's Agent links within the earlier of author expiry and seven days are listed",()=>{
  const old=new Date(Date.now()-MAX_SHARE_AGE-1000).toISOString();
  const cases=[row,{...row,createdAt:old},{...row,expiresAt:old},{...row,link:origin+"/posts/local-a"},{...row,link:row.link+"&next=anything"},{...row,link:"https://else.example.org/?shareId=local-a"},{...row,shareId:"wrong"},{...row,createdAt:""},{...row,link:"bad"}];
  const rows=ownShares(cases,origin,Date.now());assert.equal(rows.length,1);assert.equal(rows[0].expiry,Date.parse(row.createdAt)+MAX_SHARE_AGE);
});

test("network guidance is scoped to the Planet share dialog and leaves authorization errors intact",async()=>{
  const {nativeShareMessage,isShareNetworkFailure,ORIGINAL_RELAY}=await import("../../lib/community/share-network.js");
  const zh=(a,b)=>a, en=(a,b)=>b;
  const timeout=ORIGINAL_RELAY+": This operation was aborted";
  for(const reason of [timeout, "ETIMEDOUT: connect ETIMEDOUT 192.0.2.1:443", "ENOTFOUND: no address","UND_ERR_CONNECT_TIMEOUT", "fetch failed", "network_error","Opening handshake has timed out"]) {
    assert.ok(isShareNetworkFailure(reason),reason);
    assert.match(nativeShareMessage(ORIGINAL_RELAY,reason,zh),/DSH 后台.*系统代理.*分流规则/);
  }
  for(const reason of ["Expired token", "403: network error", "证书无效", "401 Unauthorized", "登录已过期", "权限不足", "已取消", "owner-offline", "Invalid credentials", "https://other.invalid: This operation was aborted"]) {
    assert.equal(nativeShareMessage(ORIGINAL_RELAY,reason,zh),"",reason);
  }
  assert.ok(nativeShareMessage(ORIGINAL_RELAY,timeout,en).includes("system proxy"));
  assert.match(shareNetworkMessage(zh),/系统代理.*自动复查/);
  assert.match(shareNetworkMessage(en),/system proxy.*return/);
  for (const local of [zh,en]) for (const dialog of [false,true]) {
    assert.doesNotMatch(shareNetworkMessage(local,dialog),/虚拟网卡|\bTUN\b/i);
  }
  assert.equal(nativeShareMessage("https://relay.example.org",timeout,zh),"");
  assert.equal(nativeShareMessage(ORIGINAL_RELAY+"/else",timeout,zh),"");
});
