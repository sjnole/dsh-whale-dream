// DSH 0.3.0-rc.2. Only the owner Remote writes a saved relay address.
// No clipboard reads, share creation or changes to existing links.
import {ORIGINAL_RELAY,PAGES_RELAY,canRecheckShare,isShareNetworkFailure} from "./share-network.js";
const DAY = 86400000;
export const MAX_SHARE_AGE = 7 * DAY;
// Only an activated Planet endpoint, verified by the service row and its
// discovery response, may supersede the old built-in deployment. Never infer
// ownership from a shared Cloudflare suffix or replace a custom relay.
const CONFIG = "/rest/v1/community_liveshare_service?select=relay_origin&enabled=eq.true&limit=1";

export function relayOrigin(raw) {
  if (typeof raw !== "string" || raw.length > 253 || !/^https:\/\/([a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}\/?$/.test(raw)) return "";
  const url = new URL(raw);
  if (/\.(?:invalid|localhost|local|internal|test|example)$/.test(url.hostname)) return "";
  return url.origin;
}

function nativeAddress(state) {
  if (!state || typeof state !== "object") throw Error("native");
  return String(state.effective || state.override || state.configured || "").trim();
}

async function native(result) {
  const reply = await result;
  if (!reply?.ok || !reply.value) throw Error("native");
  return reply.value;
}

export function ownShares(rows, origin, now) {
  const result = [];
  if (!Array.isArray(rows) || !origin) return result;
  for (const row of rows) {
    let url;
    try { url = new URL(row.link); } catch { continue; }
    const created = Date.parse(row.createdAt);
    const expiry = Math.min(created + MAX_SHARE_AGE, row.expiresAt ? Date.parse(row.expiresAt) : Infinity);
    // A local host can have older shares from another relay. Never display those here.
    if (!Number.isFinite(expiry) || expiry <= now || !row.shareId ||
        url.origin !== origin || url.pathname !== "/" || url.username || url.password || url.hash ||
        url.searchParams.size !== 1 || url.searchParams.get("shareId") !== row.shareId) continue;
    result.push({
      shareId: row.shareId, sessionIds: Array.isArray(row.sessionIds) ? row.sessionIds : [row.sessionId],
      title: row.sessionTitle || row.sessionId, link: url.href, created, expiry, online: row.online === true,
      write: row.sessionMode === "write", fork: row.allowsFork === true,
    });
  }
  return result.sort((a, b) => b.created - a.created);
}

export function createLiveShareBridge({ctx, api, cloudUrl, authId, fetcher = fetch}) {
  let host, registration, person, pending, activeProbe;
  let stopped = false, generation = 0, checked = 0;
  let state = {phase: "signed-out"};
  const listeners = new Set();
  const current = n => !stopped && n === generation && person && authId() === person.authUid;
  function emit(phase, origin = "") {
    state = {phase, origin, uid: person?.uid};
    for (const listener of listeners) listener(state);
  }
  // The renderer and the native host have different network stacks. Only
  // DSH's own probe can tell whether the Share dialog can contact the relay.
  async function testHost(remote, n, origin) {
    if (typeof remote.testRelay !== "function") return "unsupported";
    let timer, result;
    try {
      result = await Promise.race([
        native(remote.testRelay()),
        new Promise(resolve => { timer = setTimeout(() => resolve(null), 7500); }),
      ]);
    } catch (error) {
      if (!isShareNetworkFailure(error)) throw error;
      result = {error};
    } finally {
      clearTimeout(timer);
    }
    if (!current(n)) return "signed-out";
    // Re-read the effective address even on failure. The owner may have
    // changed it during the probe.
    const active = nativeAddress(await native(remote.relay()));
    if (!active) return "manual";
    if (relayOrigin(active) !== origin) return "custom";
    if (result?.ok === true || result?.httpReachable === true) return "ready";
    return !result?.error || isShareNetworkFailure(result.error) ? "host-offline" : "unavailable";
  }
  function reset() {
    generation++;
    activeProbe?.abort();
    pending = null;
    checked = 0;
  }
  async function discover(n) {
    if (!host) return emit("disabled");
    const remote = host;
    let stage = "native";
    try {
      const saved = nativeAddress(await native(remote.relay()));
      if (!current(n)) return;
      stage = "config";
      const config = await api(CONFIG);
      if (!current(n)) return;
      const origin = relayOrigin(config?.[0]?.relay_origin);
      const previous = relayOrigin(saved);
      const transition = previous === ORIGINAL_RELAY && origin === PAGES_RELAY;
      if (saved && (!origin || previous !== origin) && !transition) return emit("custom");
      if (!origin) return emit("waiting");
      stage = "page";
      const probe = new AbortController();
      activeProbe = probe;
      const timer = setTimeout(() => probe.abort(), 5000);
      try {
        // Do not forward the user's Planet access token to a discovery URL.
        const reply = await fetcher(origin + "/__planet/service", {
          signal: probe.signal, mode: "cors", credentials: "omit", redirect: "error",
          referrerPolicy: "no-referrer", cache: "no-store",
        });
        if (!reply.ok) throw Error("unavailable");
        const check = await reply.json();
        if (check?.service !== "whale-planet-liveshare" || check.protocol !== 1 ||
            check.membership !== cloudUrl || check.origin !== origin || check.ready !== true ||
            (transition && check.replaces !== ORIGINAL_RELAY)) {
          throw Error("unavailable");
        }
      } finally {
        clearTimeout(timer);
        if (activeProbe === probe) activeProbe = null;
      }
      if (!current(n)) return;
      stage = "native";
      // The user may have filled the dialog while the network check was pending.
      const before = nativeAddress(await native(remote.relay()));
      if (!current(n)) return;
      const updating = transition && relayOrigin(before) === ORIGINAL_RELAY;
      if (before && relayOrigin(before) !== origin && !updating) return emit("custom");
      if (updating) {
        // A working host can keep using its original URL and identity.
        const originalState = await testHost(remote, n, previous);
        if (!current(n)) return;
        if (originalState === "ready") return emit("ready", previous);
        if (originalState !== "host-offline") return emit(originalState);
      }
      if (!before || updating) {
        if (!before && saved) return emit("manual");
        const updated = await native(remote.setRelay({relayUrl: origin}));
        if (!current(n)) return;
        if (relayOrigin(nativeAddress(updated)) !== origin) return emit("native");
        const confirmed = nativeAddress(await native(remote.relay()));
        if (!current(n)) return;
        if (relayOrigin(confirmed) !== origin) return emit(confirmed ? "custom" : "native");
      }
      const status = await testHost(remote, n, origin);
      if (!current(n)) return;
      if (updating && status === "host-offline") {
        // testHost has just re-read the effective relay. Do not roll back
        // if it was cleared or changed by the user in the meantime.
        const rollback = await native(remote.setRelay({relayUrl: previous}));
        if (current(n) && relayOrigin(nativeAddress(rollback)) !== previous) return emit("native");
      }
      if (current(n)) emit(status, status === "ready" ? origin : "");
    } catch (error) {
      if (!current(n)) return;
      if (stage === "native") return emit("native");
      if (stage === "config" && error?.status === 404) return emit("waiting");
      // The native relay test hasn't run yet. A failure here says nothing
      // about how the desktop process connects to the relay.
      emit(isShareNetworkFailure(error) ? stage + "-offline" : "unavailable");
    }
  }
  function refresh(force = true) {
    if (!current(generation) || !host) return Promise.resolve();
    if (pending) return pending;
    // Opening the tab just after sign-in can observe an almost-new failure.
    // Reuse it briefly, but don't keep an old network error for a full minute.
    const maxAge = canRecheckShare(state.phase) ? 4000 : 60000;
    if (!force && checked && Date.now() - checked < maxAge) return Promise.resolve();
    const n = generation;
    emit("checking");
    pending = discover(n).finally(() => {
      if (n === generation) { pending = null; checked = Date.now(); }
    });
    return pending;
  }
  function identify(next) {
    if (stopped) return;
    if (!next?.uid || !next.authUid || next.status !== "active" || authId() !== next.authUid) {
      reset();
      person = undefined;
      return emit("signed-out");
    }
    if (next.uid !== person?.uid || next.authUid !== person?.authUid) reset();
    person = {uid: next.uid, authUid: next.authUid};
    if (!host) return emit("disabled");
    void refresh(false);
  }
  async function list(uid) {
    const n = generation, remote = host, origin = state.origin;
    const valid = () => current(n) && state.phase === "ready" && person.uid === uid && state.origin === origin;
    if (!remote || !valid()) return {phase:"unavailable", rows:[]};
    try {
      const id = await native(remote.identity({relay: origin}));
      if (!valid()) return {phase:"unavailable", rows:[]};
      if (relayOrigin(id.relay) !== origin || (id.subjectId && id.subjectId !== uid)) return {phase:"other", rows:[]};
      if (id.state === "relay-unsupported") return {phase:"identity-missing", rows:[]};
      if (id.state === "expired" || id.state === "unverified") return {phase:"authorize", rows:[]};
      if (id.state !== "verified" || id.subjectId !== uid) return {phase:"native", rows:[]};
      const data = await native(remote.list());
      if (!valid()) return {phase:"unavailable", rows:[]};
      return {phase:"ready", rows:ownShares(data.shares, origin, Date.now())};
    } catch {
      return {phase:"native", rows:[]};
    }
  }
  function attach(remote) {
    if (stopped || !remote || typeof remote.relay !== "function" || remote === host) return;
    host = remote;
    reset();
    if (person) void refresh();
  }
  // Optional injection handles either plugin loading first, including a later enable.
  try {
    registration = ctx.inject?.(["remote.liveshareShares"], scope => {
      const remote = scope.remote.liveshareShares;
      attach(remote);
      return () => {
        if (stopped || host !== remote) return;
        host = undefined;
        reset();
        emit("disabled");
      };
    });
  } catch { /* Missing optional service must not prevent Planet from opening. */ }
  try { if (!host) attach(ctx.get?.("remote.liveshareShares")); } catch {}
  const onReconnect = () => { if (person && state.phase !== "ready") void refresh(); };
  globalThis.addEventListener?.("online", onReconnect);
  return {
    identify, refresh, list,
    watch(fn) { listeners.add(fn); fn(state); return () => listeners.delete(fn); },
    dispose() {
      stopped = true;
      reset();
      listeners.clear();
      globalThis.removeEventListener?.("online", onReconnect);
      try {
        if (typeof registration === "function") registration();
        else registration?.dispose?.();
      } catch {}
      person = host = undefined;
    },
  };
}
