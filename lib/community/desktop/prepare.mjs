// Build an optional, profile-local LiveShare adapter using the MIT files in
// the user's own DSH installation. Never rewrite app.asar or loader globals.
import {createHash} from "node:crypto";
import {createRequire} from "node:module";
import {readFileSync, writeFileSync, mkdirSync, lstatSync, existsSync} from "node:fs";
import {dirname, join, basename} from "node:path";
import {pathToFileURL} from "node:url";
import assert from "node:assert/strict";

const pkg = "@deepseek-ai/dsh-experimental-liveshare";
const releases = new Map([["0.3.0-rc.4",{
  "lib/index.js": "3eabe3751bdd894f5b6850dd080fa374b2e2f748ccf716c3901a9ecd7b98067d",
  "lib/owner-gateway/cli.js": "bfe81f6d4f21095e423a5017a8d153b08b6a314e08664ba8acb07fa8b3daf939",
  "lib/client.js": "93b7c2953ea4ea4ace27f6d38643c082858e742072313682d356e16827c228d3",
  "cordis.patch.yml": "4a3f3de1f02c86ecde43c29733a4c2d4c065264bf04e1abb6e1d39e8ab6f2b1e",
}],["0.4.0-alpha.1",{
  "lib/index.js": "642cc14c087900cddbdf999031abee8d86882bd9eb460908d98fe41d23cff1b9",
  "lib/owner-gateway/cli.js": "8a05925770a0bdbd29840791b5d65c066b32959b4dc617e58b0a41a278342194",
  "lib/client.js": "38abb8ac648f413c2fc32b7adf1c65e40240e4acf83fb52f653ccbf370ff8c17",
  "cordis.patch.yml": "4a3f3de1f02c86ecde43c29733a4c2d4c065264bf04e1abb6e1d39e8ab6f2b1e",
}],["0.4.0-rc.1",{
  "lib/index.js": "42acd4226a48124f23ad31eaaeddcd1bf878415dc8c8e033f33c72fde487ffb8",
  "lib/owner-gateway/cli.js": "8a05925770a0bdbd29840791b5d65c066b32959b4dc617e58b0a41a278342194",
  "lib/client.js": "38abb8ac648f413c2fc32b7adf1c65e40240e4acf83fb52f653ccbf370ff8c17",
  "cordis.patch.yml": "4a3f3de1f02c86ecde43c29733a4c2d4c065264bf04e1abb6e1d39e8ab6f2b1e",
}]]);
export const hash = bytes => createHash("sha256").update(bytes).digest("hex");
function once(source, before, after) {
  const parts=source.split(before);
  assert.equal(parts.length,2,"unrecognized LiveShare API");
  return parts.join(after);
}

export function verifyNative() {
  assert.equal(process.platform,"win32");
  const [major,minor]=process.versions.node.split(".").map(Number);
  assert.ok(process.versions.electron && (major>24 || (major===24 && minor>=5)), "The gateway needs Node HTTPS proxyEnv support");
  const modules = join(dirname(process.execPath),"resources","app.asar","dsh","node_modules");
  const origin = join(modules,pkg);
  const get = name => readFileSync(join(origin,name));
  const manifest = JSON.parse(get("package.json"));
  assert.equal(manifest.name,pkg);
  assert.equal(manifest.license,"MIT");
  const hashes=releases.get(manifest.version);
  assert(hashes,"This adapter only supports tested DSH releases");
  for (const [file,digest] of Object.entries(hashes)) assert.equal(hash(get(file)),digest,"Unrecognized Native LiveShare " + file);
  return {modules,origin,get,manifest,hashes,version:manifest.version};
}

export function prepare(profileDir) {
  const {modules,origin,get,manifest,hashes,version}=verifyNative();
  const anchor = join(origin,"lib","index.js");
  const requireNative = createRequire(anchor);
  // Keep the same module instances, native assets and scope as the installed
  // host. This also works in the separate Electron-as-Node websocket process.
  const dependency = spec => {
    if (spec.startsWith("node:") || spec.startsWith(".")) return spec;
    const path = spec==="ws" ? join(modules,"ws","wrapper.mjs") : requireNative.resolve(spec);
    assert.ok(path.startsWith(modules + "\\"),"Dependency outside DSH: "+spec);
    return pathToFileURL(path).href;
  };
  function imports(src) {
    return src.replace(/^(import .+? from )"([^"]+)";$/gm, (_,start,spec) => start+JSON.stringify(dependency(spec))+";");
  }
  let host = imports(get("lib/index.js").toString());
  let worker = imports(get("lib/owner-gateway/cli.js").toString());
  host = once(host,'import("undici")','import('+JSON.stringify(dependency("undici"))+')');
  host = once(host,"const require = createRequire(import.meta.url);","const require = createRequire("+JSON.stringify(anchor)+");");
  host = once(host,'function createRelayTransport(environment = processRelayEnvironment) {',
    'function createRelayTransport(environment = processRelayEnvironment) {\n\treturn ownerTransport(environment, nativeRelayTransport);\n}\nfunction nativeRelayTransport(environment) {');
  host = once(host,'const WORKER_TRANSPORT_ENV = [','const WORKER_TRANSPORT_ENV = [\n\t"SystemRoot",');
  host = 'import { ownerTransport } from "./network.mjs";\n' + host;
  worker = once(worker,'function connectShare(shares, state) {\n\tconst gateway = new WebSocket(registrationUrl(state.spec), { headers: {',
    'async function connectShare(shares, state) {\n' +
    '\tconst url = registrationUrl(state.spec);\n' +
    '\tconst routing = await gatewayOptions(url);\n' +
    '\tif (state.stopped || shares.get(state.spec.shareId) !== state) return;\n' +
    '\tconst gateway = new WebSocket(url, { ...routing, headers: {');
  worker = 'import { gatewayOptions } from "../network.mjs";\n' + worker;
  const network=readFileSync(new URL("network.mjs",import.meta.url));
  const entrySource=readFileSync(new URL("entry.mjs",import.meta.url),"utf8")
    .replace("__SUPPORTED_VERSION__",version)
    .replace("__SUPPORTED_HASH__",hashes["lib/index.js"])
    .replace("__WORKER_HASH__",hashes["lib/owner-gateway/cli.js"])
    .replace("__INSTALL_PATH__",()=>JSON.stringify(origin));
  const key=hash([hash(host),hash(worker),hash(network),hash(entrySource)].join("/")).slice(0,20);
  const out=join(profileDir,"whale-share-"+key);
  const entry = pathToFileURL(join(out,"lib","index.js")).href.replaceAll("'","%27");
  // This is the ONLY change to the profile. The native bundle stays selected,
  // and still owns the client id, translations and account/state locations.
  const patch = "- id: liveshare-share-host\n  disabled: true\n" +
    once(once(get("cordis.patch.yml").toString(),"id: liveshare-share-host","id: whale-system-liveshare"),
      "name: '"+pkg+"'","name: '"+entry+"'");
  // A second opt-in can reuse an identical local copy. Never overwrite
  // a different file or follow links out of the desktop profile.
  const reuse=existsSync(out);
  for(const path of [out,join(out,"lib"),join(out,"lib","owner-gateway"),join(out,"locale")]){
    if(!reuse)mkdirSync(path);
    const stat=lstatSync(path);
    assert(stat.isDirectory()&&!stat.isSymbolicLink());
  }
  const write=(name,bytes)=>{
    const path=join(out,name);
    if(!reuse)return writeFileSync(path,bytes,{flag:"wx",mode:0o600});
    const stat=lstatSync(path);
    assert(stat.isFile()&&!stat.isSymbolicLink()&&readFileSync(path).equals(Buffer.from(bytes)),"Local adapter changed");
  };
  write("package.json",JSON.stringify({...manifest, private:true, description:"Local Windows proxy adapter for "+pkg},null,2)+"\n");
  for (const file of ["LICENSE","lib/client.js",...["en","zh","ja","es","fr","de","ru","pt"].map(locale=>"locale/"+locale+".json")]) write(file,get(file));
  const helper = /from "(\.\/retry-backoff-[\w-]+\.js)"/.exec(host)?.[1];
  assert.ok(helper);
  const helperFile = "lib/"+basename(helper);
  write(helperFile,get(helperFile));
  write("lib/host.js",host);
  write("lib/owner-gateway/cli.js",worker);
  write("lib/index.js",entrySource);
  write("lib/network.mjs",network);
  write("cordis.patch.yml",patch);
  return {patch,version,entry};
}
