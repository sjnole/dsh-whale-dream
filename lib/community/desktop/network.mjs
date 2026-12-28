// For the Windows owner of a Whale Planet share. No global dispatcher, app
// environment, certificate store, browser settings or viewer credentials here.
import {execFile} from "node:child_process";
import {Agent} from "node:https";
import {join, isAbsolute} from "node:path";

const hosts = new Set(["whale-planet.jie355895.workers.dev", "whale-planet-jie355895.pages.dev"]);
const fromProcess = name => ({value: process.env[name] || ""});
const setting = (env, name) => env(name.toLowerCase())?.value?.trim() || env(name)?.value?.trim() || "";

export function planetHost(target, scheme) {
  try {
    const url = new URL(target?.url ?? target);
    if (url.protocol === scheme && !url.port && !url.username && !url.password && hosts.has(url.hostname)) return url.hostname;
  } catch {}
  return "";
}

export function localEndpoint(value) {
  // Only local forward proxies such as the system proxy installed by Clash.
  // Do not copy a remote proxy, credentials, or the PAC address to the worker.
  const m = /^(?:http:\/\/)?(localhost|127\.0\.0\.1|\[::1\]):([0-9]{1,5})\/?$/i.exec(String(value || "").trim());
  if (!m || +m[2] < 1 || +m[2] > 65535) return "";
  return "http://" + m[1].toLowerCase() + ":" + Number(m[2]);
}

export function bypass(host, value) {
  return String(value || "").toLowerCase().split(/[,\s;]+/).some(rule => {
    const name = rule.replace(/:443$/, "");
    if (name === "*" || name === host) return true;
    const suffix = name.replace(/^\*?\./, "");
    return suffix !== name && (host === suffix || host.endsWith("." + suffix));
  });
}

export function windowsProxy(host) {
  if (process.platform !== "win32" || !hosts.has(host)) return Promise.resolve("");
  const root = process.env.SystemRoot;
  if (!root || !isAbsolute(root)) return Promise.resolve("");
  const exe = join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  // Get the effective route (including system exclusions), never read a
  // subscription, user profile or browser. Only a constant allowlisted hostname
  // is passed here, never the request path, shareId, headers, or account.
  const script = "$ErrorActionPreference='Stop';$u=[Uri]'https://" + host +
    "/';$p=[Net.WebRequest]::GetSystemWebProxy().GetProxy($u);" +
    "if($p -and $p.IsLoopback -and $p.Scheme -eq 'http' -and !$p.UserInfo){$p.AbsoluteUri}";
  return new Promise(resolve => {
    execFile(exe, ["-NoProfile","-NonInteractive","-NoLogo","-Command",script], {
      env: {SystemRoot:root}, timeout:2200, maxBuffer:1024, windowsHide:true, encoding:"utf8",
    }, (error, value) => resolve(error ? "" : localEndpoint(value)));
  });
}

export function makeLookup(read = windowsProxy, now = Date.now) {
  // Coalesce parallel probes. Re-evaluate when the proxy or port changes
  // without requiring a restart of the owner process.
  const cache = new Map();
  return async host => {
    if (!hosts.has(host)) return "";
    const item = cache.get(host);
    const t = now();
    if (item && item.at <= t && t - item.at < 4000) return item.pending;
    const pending = Promise.resolve().then(() => read(host)).then(localEndpoint).catch(() => "");
    cache.set(host, {at:t, pending});
    return pending;
  };
}
const lookup = makeLookup();

function explicit(env) {
  return setting(env,"HTTPS_PROXY") || setting(env,"ALL_PROXY") || setting(env,"HTTP_PROXY");
}

// Native host still builds its own DSH route dispatcher and retains its
// shutdown/idle handling. Separate it from custom servers and direct traffic.
export function ownerTransport(environment, createNative, get = lookup) {
  const original = createNative(environment);
  const active = new Map();
  let closed = false;
  const retired = new Set();
  function retire(item) {
    if (!item) return;
    const pending = Promise.resolve().then(() => item.client.close()).catch(() => {}).finally(() => retired.delete(pending));
    retired.add(pending);
  }
  return {
    async fetch(input, init) {
      if (closed) throw Error("LiveShare transport closed");
      const host = planetHost(input, "https:");
      if (!host || explicit(environment) || bypass(host,setting(environment,"NO_PROXY"))) return original.fetch(input,init);
      const proxy = localEndpoint(await get(host));
      if (closed) throw Error("LiveShare transport closed");
      let item = active.get(host);
      if (item?.proxy !== proxy) {
        retire(item);
        active.delete(host);
        if (proxy) {
          item = {proxy,client:createNative(name => name.toLowerCase() === "https_proxy" ? {value:proxy} : environment(name))};
          active.set(host,item);
        }
      }
      return (proxy ? item.client : original).fetch(input,init);
    },
    async close() {
      if (closed) return;
      closed = true;
      for (const item of active.values()) retire(item);
      active.clear();
      await Promise.all([original.close(), ...retired]);
    },
  };
}

// ws supplies its own createConnection, so setting HTTPS_PROXY alone does
// not route its Upgrade. Pass a per-connection Agent to ws instead. Node owns
// the CONNECT exchange and the original end-to-end TLS and hostname checks.
export async function gatewayOptions(url, get = lookup, env = fromProcess) {
  const host = planetHost(url, "wss:");
  if (!host || bypass(host,setting(env,"NO_PROXY"))) return {};
  const proxy = localEndpoint(explicit(env) || await get(host));
  if (!proxy) return {};
  return {agent:new Agent({keepAlive:false, proxyEnv:{HTTPS_PROXY:proxy}}), handshakeTimeout:12000};
}
