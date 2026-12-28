import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {addBlock,readBlock,proxyStatus} from "../../lib/community/desktop/profile.mjs";
import {proxyRoute} from "../../lib/community/desktop/route.mjs";
import {localEndpoint,planetHost,ownerTransport,gatewayOptions,makeLookup} from "../../lib/community/desktop/network.mjs";

const patch="- id: liveshare-share-host\n  disabled: true\n- insert:\n    - id: whale-system-liveshare\n      config:\n        option: !!js (process.env.VALUE ?? '').trim()\n";
test("system route marker restores prior profile text exactly, including missing and inline empty lists",()=>{
  for(const orig of [null,"","[]","[]\r\n","[]\n","# Comment\n- id: other\n  disabled: true","- id: other\r\n  disabled: true\r\n"]){
    assert.equal(readBlock(orig),null);
    const generated=addBlock(orig,patch);
    assert.deepEqual(readBlock(generated),{body:patch,remainder:orig});
    assert.throws(()=>addBlock(generated,patch));
  }
  assert.throws(()=>addBlock("- id: liveshare-share-host\n",patch));
  assert.deepEqual(proxyStatus({name:"web"}),{state:"conflict"});
});
test("DSH YAML reformatting preserves appended third-party rows and rejects changes to the owned patch",()=>{
  for (const nl of ["\r\n","\n"]){
    const prior="- id: test"+nl+"  disabled: true"+nl;
    const other="- id: not-ours"+nl+"  disabled: true"+nl;
    const extra="- id: extra"+nl+"  disabled: true"+nl;
    const changed=addBlock(prior,patch).replace("?? ''","??"+nl+"          ''").replace("# END",other+"# END")+extra;
    assert.deepEqual(readBlock(changed),{body:patch,remainder:prior+other+extra});
    for(const tampered of [changed.replace("option","changed"),changed.replace("disabled: true"+nl+"- insert","disabled: false"+nl+"- insert"),
      changed+changed,changed.replace("# END","# REMOVE"),changed.replace("VALUE","OTHER")])assert.throws(()=>readBlock(tampered));
  }
});
test("the desktop endpoint accepts only a local, ticketed, boolean change and never echoes host details",async()=>{
  let current=false, writes=0;
  const route=proxyRoute({},()=>({state:"ok",enabled:current}),async(_p,enabled)=>{
    writes++;current=enabled;return {enabled,state:"ok"};
  });
  const request=(data,headers={})=>route.fetch(new Request("http://localhost"+route.path,{
    method:data===undefined?"GET":"POST",
    headers:{"content-type":"application/json","x-whale-share":"desktop",...headers},body:data===undefined?undefined:JSON.stringify(data)}));
  assert.equal((await request(undefined,{origin:"https://example.org"})).status,403);
  assert.equal((await request(undefined,{"sec-fetch-site":"cross-site"})).status,403);
  assert.equal((await request(undefined,{"x-whale-share":"no"})).status,403);
  const status=await request();
  assert.equal(status.headers.get("cache-control"),"no-store");
  const info=await status.json();
  assert.deepEqual(Object.keys(info).sort(),["enabled","state","ticket"]);
  assert.equal(info.enabled,false);
  const headers={"x-whale-setting":info.ticket};
  assert.equal((await request({enabled:true})).status,403);
  assert.equal((await request({enabled:true},{...headers,"content-type":"text/plain"})).status,415);
  for(const invalid of [{enabled:1},null,{enabled:false,url:"http://example.test"},{enabled:"on"},{}]){
    assert.equal((await request(invalid,headers)).status,400);
  }
  assert.equal((await request({enabled:true,data:"x".repeat(100)},headers)).status,413);
  assert.equal(writes,0);
  const active=await (await request({enabled:true},headers)).json();
  assert.equal(active.enabled,true);
  assert.notEqual(active.ticket,info.ticket);
  assert.equal((await request({enabled:false},headers)).status,403);
  assert.equal(writes,1);
  const next=await request({enabled:false},{"x-whale-setting":active.ticket});
  assert.equal((await next.json()).enabled,false);
  assert.equal(writes,2);
});
test("a failed save never reports success or exposes local files",async()=>{
  const route=proxyRoute({},()=>({enabled:false,state:"ok"}),async()=>{throw Error("test-local-path")});
  const request=init=>route.fetch(new Request("http://localhost"+route.path,init));
  const headers={"x-whale-share":"desktop"};
  const info=await (await request({headers})).json();
  const response=await request({headers:{...headers,"x-whale-setting":info.ticket,"content-type":"application/json"},body:'{"enabled":true}',method:"POST"});
  assert.equal(response.status,409);
  assert.doesNotMatch(await response.text(),/test-local-path/);
});

const host="whale-planet.jie355895.workers.dev";
const origin="https://"+host, gateway="wss://"+host+"/gateway";
const proxy="http://127.0.0.1:8080";
test("only a local HTTP proxy for a supported Planet host may affect sharing",async()=>{
  assert.equal(localEndpoint("127.0.0.1:8080"),proxy);
  assert.equal(localEndpoint("http://[::1]:1234/"),"http://[::1]:1234");
  for (const endpoint of ["https://localhost:7345","http://user:p@localhost:8080","http://example.org:80","127.0.0.1:88/api","localhost:0","localhost:65600"])assert.equal(localEndpoint(endpoint),"");
  for (const url of ["http://"+host,origin+".invalid",origin+":444",origin+"@example.invalid","https://api.deepseek.com"])assert.equal(planetHost(url,"https:"),"");
  const forbidden=()=>assert.fail("unexpected system route");
  const env=name=>name==="NO_PROXY"?{value:".workers.dev"}:undefined;
  assert.deepEqual(await gatewayOptions(gateway,forbidden,env),{});
  assert.deepEqual(await gatewayOptions("wss://example.org",forbidden),{});
  const custom=ownerTransport(env,()=>({fetch:()=>true,close() {}}),forbidden);
  assert(await custom.fetch(origin));assert(await custom.fetch("https://api.deepseek.com"));
  await custom.close();
});
test("concurrent lookups coalesce and a changed proxy or disabled proxy replaces only the matching dispatcher",async()=>{
  let now=10,endpoint=proxy,calls=0;
  const lookup=makeLookup(async()=>{calls++;return endpoint;},()=>now);
  const closed=[];
  const client=ownerTransport(()=>undefined,env=>{
    const server=env("HTTPS_PROXY")?.value??"native";
    return {fetch:()=>server,close(){closed.push(server);}};
  },lookup);
  assert.deepEqual(await Promise.all([client.fetch(origin),client.fetch(origin+"/login")]),[proxy,proxy]);
  assert.equal(await client.fetch("https://another.invalid"),"native");
  assert.equal(calls,1);
  now+=4200;endpoint="http://localhost:9091";
  assert.equal(await client.fetch(origin),endpoint);
  now+=4200;endpoint="";
  assert.equal(await client.fetch(origin),"native");
  await client.close();
  assert.equal(calls,3);
  assert.deepEqual(closed.sort(),[proxy,"http://localhost:9091","native"].sort());
});
test("a remote LiveShare frame starts neither desktop settings nor startup media",()=>{
  const client=readFileSync(new URL("../../lib/client.js",import.meta.url),"utf8");
  let registered;
  const window={__DSH_LIVESHARE_VIEWER__:{},__ModuleLoader__:{load:r=>{registered=r;}}};
  const context={window,document:{},globalThis:window,URL,TextEncoder,TextDecoder,AbortController,console};
  vm.runInNewContext(client,context,{timeout:4000});
  assert.equal(registered.id,"dsh-whale-dream");
  const skin=registered.factory(()=>assert.fail("desktop dependencies must stay unloaded in viewer"));
  assert.equal(skin.name,"dsh-whale-dream");
  assert.equal(skin.apply(),undefined);
  assert(!window.__WHALE_DREAM_STARTUP__);
});
