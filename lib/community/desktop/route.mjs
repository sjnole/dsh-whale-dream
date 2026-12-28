import {randomUUID} from "node:crypto";
import {proxyStatus,setProxy} from "./profile.mjs";

// Exact Connection routes are owner-only in DSH. Never register this on the
// unauthenticated theme HTTP service or on a remotely accessible web profile.
export function proxyRoute(profile,read=proxyStatus,change=setProxy){
  let ticket=randomUUID(),pending=false;
  const result=(body,status=200)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
  return {
    path:"/api/whale-dream.share-proxy",methods:["GET","POST"],requestBody:"buffered",
    async fetch(request){
      const h=request.headers;
      const origin=h.get("origin");
      // Desktop forwards the owner's credential but strips the browser Origin.
      if((origin!==null&&origin!=="dsh-app://app")||h.get("sec-fetch-site")==="cross-site"||
        h.get("x-whale-share")!=="desktop"||new URL(request.url).search)return result({},403);
      if(request.method==="GET")return result({...read(profile),ticket});
      if(request.method!=="POST")return result({},405);
      if(h.get("content-type")?.split(";")[0]?.trim().toLowerCase()!=="application/json")return result({},415);
      if(h.get("x-whale-setting")!==ticket)return result({},403);
      const text=await request.text();
      if(text.length>80)return result({},413);
      let data;
      try{data=JSON.parse(text);}catch{return result({},400);}
      if(typeof data?.enabled!=="boolean"||Object.keys(data).length!==1)return result({},400);
      if(pending||request.signal.aborted||h.get("x-whale-setting")!==ticket)return result({},409);
      pending=true;
      ticket=randomUUID();
      try{return result({...await change(profile,data.enabled),ticket});}
      catch{return result({...read(profile),ticket},409);}
      finally{pending=false;}
    }
  };
}
export function registerShareProxy(ctx){
  if(process.platform!=="win32"||!process.versions.electron)return;
  ctx.inject(["connection"],scope=>{
    const profile=scope.get("profileContext");
    if(profile?.name!=="desktop"||typeof scope.connection.fetch?.register!=="function")return;
    scope.connection.fetch.register(proxyRoute(profile));
  });
}
