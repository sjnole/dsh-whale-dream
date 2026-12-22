// Keep the native DSH controls and its single status line. The owner dialog
// passes the host's raw network exception through without a locale lookup.
export const ORIGINAL_RELAY = "https://whale-planet.jie355895.workers.dev";
export const PAGES_RELAY = "https://whale-planet-jie355895.pages.dev";
const known = new Set([ORIGINAL_RELAY,PAGES_RELAY]);
const dialogs = new Map([
  ["分享会话","分享服务地址"],["Share session","Share service address"],
  ["セッションを共有","共有サービスのアドレス"],["Compartir sesión","Dirección del servicio para compartir"],
  ["Partager la session","Adresse du service de partage"],["Sitzung teilen","Adresse des Freigabedienstes"],
  ["Поделиться сеансом","Адрес сервиса общего доступа"],["Compartilhar sessão","Endereço do serviço de compartilhamento"],
]);

export function isShareNetworkFailure(error) {
  if (error?.status >= 400) return false;
  const message = typeof error==="string" ? error : [error?.name,error?.code,error?.message].filter(Boolean).join(" ");
  // A response from the service is not a connection failure.
  if (!message || /(?:^|http(?:\/\d(?:\.\d)?)?\s+|status(?: code)?[: ]+|:\s+)[45]\d\d\b|\b(?:unauthorized|forbidden|certificate|expired|denied|invalid|login|cancelled|canceled|token|quota)\b|权限|未授权|已过期|已取消|证书/i.test(message)) return false;
  return /\b(?:aborterror|timeout|timeouterror|networkerror|network_error|etimedout|ehostunreach|econnreset|econnrefused|eai_again|enotfound|enetunreach|und_err_(?:connect_timeout|headers_timeout|socket)|err_(?:connection_\w+|name_not_resolved|network_changed|internet_disconnected|proxy_connection_failed|tunnel_connection_failed))\b|(?:this )?operation (?:was )?aborted|network (?:request failed|error)|network request timed out|failed to fetch|fetch failed|connect(?:ion)? (?:timed out|timeout|refused|failed)|opening handshake has timed out|socket hang up|连接超时|网络连接失败|无法连接分享服务|relay 连接失败/i.test(message);
}

export function shareNetworkMessage(local, inDialog=false) {
  return inDialog
    ? local("DSH 后台无法连接分享服务。若已开网络代理（梯子），可尝试开启虚拟网卡（TUN），再重开分享窗口。",
      "DSH could not reach the sharing service. If your network proxy is already on, try TUN mode and reopen Share.")
    : local("DSH 后台可能没有走系统代理。可在代理工具中开启「虚拟网卡模式（TUN）」，切回此页会自动复查。",
      "DSH may not use the system proxy. Try TUN mode in your proxy app. We'll check again when you return.");
}

// Only the host knows the state of an existing share's WebSocket. A
// successful HTTP probe is enough to sign in, but not to call a link online.
export function shareView(status, now) {
  const rows = status.phase === "ready" ? (status.rows || []).filter(row => row.expiry > now) : [];
  const offline = rows.length > 0 && rows.every(row => !row.online);
  return {phase: offline ? "links-offline" : status.phase, rows};
}

export function canRecheckShare(phase) {
  return ["config-offline", "page-offline", "host-offline", "links-offline"].includes(phase);
}

// Changing proxy routes doesn't always trigger "online". A window switch
// may deliver both focus and visibilitychange, so consolidate the pair.
export function watchShareResume(doc, recheck) {
  const win = doc.defaultView;
  let timer;
  const cancel = () => clearTimeout(timer);
  function resume() {
    cancel();
    if (!doc.hidden) timer = setTimeout(() => {
      if (!doc.hidden) recheck();
    }, 350);
  }
  win?.addEventListener("focus", resume);
  win?.addEventListener("blur", cancel);
  doc.addEventListener("visibilitychange", resume);
  return () => {
    cancel();
    win?.removeEventListener("focus", resume);
    win?.removeEventListener("blur", cancel);
    doc.removeEventListener("visibilitychange", resume);
  };
}

export function nativeShareMessage(address, raw, local) {
  const target = String(address || "").trim().replace(/\/$/, "");
  if (!known.has(target) || !isShareNetworkFailure(raw)) return "";
  if (/https?:\/\//i.test(raw) && !raw.startsWith(target + ":") && !raw.startsWith(target + "/:")) return "";
  return shareNetworkMessage(local, true);
}

// DSH 0.3.0-rc.2 mounts Modal as a direct portal under body. Monitor only
// these additions and then just the identified Share dialog, never chat text.
export function installShareNetworkHint(doc, local) {
  const Observer=doc?.defaultView?.MutationObserver;
  if (!doc?.body || !Observer) return () => {};
  const active=new Map();
  function attach(layer) {
    if (layer.nodeType!==1 || layer.getAttribute("role")!=="presentation" || active.has(layer)) return;
    const dialog=layer.querySelector(':scope > [role="dialog"][aria-modal="true"]');
    const label=dialogs.get(dialog?.getAttribute("aria-label"));
    if (!label) return;
    const edits=new Map();
    const translate = (zh,en) => label==="分享服务地址" ? zh : label==="Share service address" ? en : local(zh,en);
    function restore(node, edit) {
      if (node.data===edit.hint) node.data=edit.raw;
      edits.delete(node);
    }
    function sync() {
      const input=dialog.querySelector('input[aria-label="'+label+'"]');
      const address=input?.value || "";
      for (const [node, edit] of edits) {
        if (!dialog.contains(node) || node.data!==edit.hint || edit.address!==address) restore(node, edit);
      }
      if (!address) return;
      for (const line of dialog.querySelectorAll('[role="status"],[role="alert"]')) {
        const node=line.firstChild;
        if (line.childNodes.length!==1 || node?.nodeType!==3 || edits.has(node)) continue;
        const raw=node.data;
        const hint=nativeShareMessage(address,raw,translate);
        if (!hint) continue;
        edits.set(node,{raw,hint,address});
        node.data=hint;
      }
    }
    const watcher=new Observer(sync);
    watcher.observe(dialog,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["role","value"]});
    dialog.addEventListener("input",sync,true);
    active.set(layer,()=>{
      watcher.disconnect();
      dialog.removeEventListener("input",sync,true);
      for(const [node,edit] of edits)restore(node,edit);
      active.delete(layer);
    });
    sync();
  }
  const outer = new Observer(records=>{
    for(const change of records){
      for(const layer of change.removedNodes)active.get(layer)?.();
      for(const layer of change.addedNodes)attach(layer);
    }
  });
  outer.observe(doc.body,{childList:true});
  for(const layer of doc.body.children)attach(layer);
  return ()=>{outer.disconnect();for(const dispose of active.values())dispose();};
}
