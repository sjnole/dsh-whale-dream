// The original bundle owns enablement. If DSH updates, use its own host
// rather than trying to run a stale native host against different APIs.
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {dirname,join} from "node:path";
import {pathToFileURL} from "node:url";
const native = "@deepseek-ai/dsh-experimental-liveshare";
const home=join(dirname(process.execPath),"resources","app.asar","dsh","node_modules",native);
function compatible(){
  try {
    return home===__INSTALL_PATH__ &&
      JSON.parse(readFileSync(join(home,"package.json"),"utf8")).version==="__SUPPORTED_VERSION__" &&
      createHash("sha256").update(readFileSync(join(home,"lib","owner-gateway","cli.js"))).digest("hex")==="__WORKER_HASH__" &&
      createHash("sha256").update(readFileSync(join(home,"lib","index.js"))).digest("hex")==="__SUPPORTED_HASH__";
  } catch {return false;}
}
const original=()=>import(pathToFileURL(join(home,"lib","index.js")).href);
const impl=compatible()?await import("./host.js").catch(original):await original();
export const {name,inject,LiveshareShares}=impl;
export async function apply(ctx,config){
  const bundles=ctx.get("profileContext")?.startedBundles;
  if (bundles && !Array.from(bundles).includes(native)) return;
  if (!bundles || !Array.from(bundles).includes("dsh-whale-dream")) return (await original()).apply(ctx,config);
  return impl.apply(ctx,config);
}
