import { mountPictureScale } from "./picture-scale.js";

// Keep the selection within one sent message and preserve duplicate file names.
export function picturesInRail(rail) {
  const pictures = [];
  for (const card of rail.children) {
    if (card.hasAttribute("data-wd-sent-path")) continue;
    const kind = card.dataset.wdSentKind;
    if (kind && kind !== "image") continue;
    const thumb = card.querySelector("[data-wd-sent-thumb] img");
    const native = [...card.querySelectorAll("img")].filter(img =>
      !img.closest("[data-wd-sent-thumb]") &&
      (kind === "image" || img.closest("button, [data-variant], [data-align]")));
    const nodes = kind === "image" ? [native[0] || thumb] : native;
    for (const img of nodes) {
      if (!img && !card.dataset.wdSentEntry) continue;
      const name = card.querySelector("[data-wd-sent-card-name]")?.textContent || img?.alt || "";
      const label = card.querySelector("[data-wd-sent-number]")?.textContent || "";
      const button = img?.closest("button");
      const src = element => element?.currentSrc || element?.getAttribute("src") || "";
      const urls = [src(thumb), src(img)].filter((v, i, list) => v && list.indexOf(v) === i);
      pictures.push({card, name, label, button, urls, id:card.dataset.wdSentEntry});
    }
  }
  return pictures;
}

const galleryStyles = `
dialog.wd-picture-view {
  box-sizing:border-box; position:fixed; inset:0; margin:auto; padding:0;
  max-height:none; max-width:none; height:100dvh; width:100vw; border:0;
  background:transparent; color:#eef3ff; font:14px/1.5 system-ui,sans-serif;
  outline:none; user-select:none; color-scheme:dark;
}
dialog.wd-picture-view::backdrop {background:#050914ed}
dialog.wd-picture-view[open] {display:grid; grid-template-rows:auto minmax(0,1fr) auto; padding-top:max(40px,var(--dsh-frame-chrome-top,0px),env(titlebar-area-height,0px)); -webkit-app-region:no-drag}
.wd-picture-view[data-single] :is(.wd-pv-side,.wd-pv-small){display:none!important}
.wd-picture-view button,.wd-picture-view img{ -webkit-app-region:no-drag }
.wd-picture-view .wd-pv-row {display:flex; padding:12px 20px; gap:14px; align-items:center; justify-content:center; min-width:0}
.wd-picture-view .wd-pv-name {min-width:0; margin-right:auto; overflow:hidden; white-space:nowrap; text-overflow:ellipsis}
.wd-picture-view .wd-pv-count {font-variant-numeric:tabular-nums; min-width:6em; text-align:center}
.wd-picture-view .wd-pv-stage {position:relative; min-height:0; overflow:auto; display:flex; align-items:safe center; justify-content:safe center; scroll-behavior:auto; overscroll-behavior:contain; touch-action:pan-y pinch-zoom}
.wd-picture-view .wd-pv-stage img {display:block; max-width:calc(100% - 112px); max-height:100%; object-fit:contain; cursor:default; border-radius:4px; width:auto; height:auto}
.wd-picture-view [hidden] {display:none!important}
.wd-picture-view .wd-pv-button {box-sizing:border-box;display:inline-grid;place-items:center;flex:none;cursor:pointer;padding:0;width:36px;height:36px;border-radius:999px;color:var(--dsw-alias-label-primary,CanvasText);background:var(--dsw-specific-input-major,Canvas);border:0.5px solid var(--dsw-alias-border-l2-darkmode-thin,#8884)}
.wd-picture-view .wd-pv-button svg {width:16px; height:16px; pointer-events:none}
.wd-picture-view .wd-pv-button:hover {background:var(--dsw-alias-interactive-bg-hover,#354562)}
.wd-picture-view .wd-pv-button:focus-visible {outline:2px solid #b0dcff; outline-offset:2px}
.wd-picture-view .wd-pv-side {position:absolute; top:50%; transform:translateY(-50%); z-index:1}
.wd-picture-view .wd-pv-back {left:9px}
.wd-picture-view .wd-pv-next {right:9px}
.wd-picture-view .wd-pv-small {display:none}
@media (max-width:620px) {
  .wd-picture-view .wd-pv-stage img {max-width:100%}
  .wd-picture-view .wd-pv-side {display:none}
  .wd-picture-view .wd-pv-small {display:inline-grid}
  .wd-picture-view .wd-pv-row {padding:10px 12px}
}
`;

export function createMessageGallery(doc, copy, resolveSource, native) {
  let current;
  const close = () => current?.close();
  function open(target) {
    if (current) return false;
    const rail = target?.closest?.("[data-message-attachments]");
    if (!rail || !rail.closest("[data-conversation-session]")) return false;
    const items = picturesInRail(rail);
    if (!items.length) return false;
    const pressed = target.closest("button");
    let index = items.findIndex(p => p.button && p.button === pressed);
    if (index === -1) index = items.findIndex(p => p.card === target || p.card.contains(target));
    if (index === -1) return false;
    const opener = pressed || items[index].button || doc.activeElement;
    if (native?.open({items, initialIndex:index, local:copy, opener, resolveSource, onClose:close})) {
      const watcher = new doc.defaultView.MutationObserver(() => { if (!rail.isConnected) close(); });
      for (let node = rail.parentNode; node; node=node.parentNode) watcher.observe(node,{childList:true});
      current={close(){watcher.disconnect();current=undefined;native.close();}};
      return true;
    }
    const element = (tag, css) => {
      const node = doc.createElement(tag);
      node.className = css;
      return node;
    };
    const dialog = element("dialog", "wd-picture-view");
    if (typeof dialog.showModal !== "function") return false;
    const style = element("style", "wd-pv-css");
    style.textContent = galleryStyles;
    const top = element("div", "wd-pv-row");
    const stage = element("div", "wd-pv-stage");
    const bar = element("div", "wd-pv-row");
    const count = element("span", "wd-pv-count");
    const name = element("span", "wd-pv-name");
    const message = element("span", "wd-pv-notice");
    count.setAttribute("aria-live", "polite");
    message.setAttribute("role", "status");
    dialog.setAttribute("aria-label", copy("本条消息的图片", "Images in this message"));
    const button = (css, title, d, action) => {
      const node = element("button", "wd-pv-button " + css);
      node.type = "button";
      node.title = title;
      node.setAttribute("aria-label", title);
      const icon = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
      icon.setAttribute("viewBox", "0 0 24 24");
      icon.setAttribute("aria-hidden", "true");
      const path = doc.createElementNS(icon.namespaceURI, "path");
      for (const [k,v] of Object.entries({d, stroke:"currentColor", "stroke-width":"2", fill:"none","stroke-linecap":"round","stroke-linejoin":"round"})) path.setAttribute(k,v);
      icon.append(path);
      node.append(icon);
      node.addEventListener("click", action);
      return node;
    };
    const back = css => button(css, copy("上一张", "Previous image"), "m15 5-7 7 7 7", () => turn(-1));
    const next = css => button(css, copy("下一张", "Next image"), "m9 5 7 7-7 7", () => turn(1));
    const exit = button("wd-pv-close", copy("关闭预览", "Close preview"), "M5 5l14 14M5 19 19 5", close);
    const tools = element("span", "wd-pv-tools");
    top.append(name,tools,exit);
    bar.append(back("wd-pv-small"),count,next("wd-pv-small"));
    dialog.toggleAttribute("data-single", items.length===1);
    dialog.append(style,top,stage,bar,back("wd-pv-side wd-pv-back"),next("wd-pv-side wd-pv-next"));
    const scale=mountPictureScale(dialog,stage,tools,copy,items.length>1?112:0);
    const win = doc.defaultView;
    let version = 0, start, active = true, lastImage;
    function releaseImage() {
      if (!lastImage) return;
      lastImage.onerror = lastImage.onload = null;
      lastImage.removeAttribute("src");
      lastImage = undefined;
    }
    async function show() {
      const rev = ++version, item = items[index];
      const valid = () => active && version === rev;
      releaseImage();
      scale.setImage(null);
      stage.scrollTop = stage.scrollLeft = 0;
      count.textContent = (index + 1) + " / " + items.length;
      name.textContent = [item.label,item.name].filter(Boolean).join(" · ") || copy("图片", "Image") + " " + (index + 1);
      message.textContent = copy("正在加载原图…","Loading image…");
      const image = lastImage = element("img", "wd-pv-original");
      image.alt = name.textContent;
      image.draggable = false;
      image.decoding = "async";
      image.hidden = true;
      stage.replaceChildren(message, image);
      image.onload = () => {
        if (!valid()) return;
        message.remove();
        image.hidden = false;
        scale.setImage(image);
      };
      const choices = [...item.urls];
      const attempt = async () => {
        if (!valid()) return;
        if (choices.length) { image.src = choices.shift(); return; }
        if (item.id && !item.tried) {
          item.tried = true;
          const fallback = await Promise.resolve().then(() => resolveSource(item.card,item.id)).catch(() => "");
          if (!valid()) return;
          if (fallback && !item.urls.includes(fallback)) { item.urls.push(fallback); image.src = fallback; return; }
        }
        message.textContent = copy("这张图片暂时无法加载，可以切换到其他图片。","Image unavailable. Try another picture.");
      };
      image.onerror = attempt;
      void attempt();
    }
    function turn(delta) { if (items.length<2) return; index = (index + delta + items.length) % items.length; void show(); }
    function keys(e) {
      if ((e.target?.tagName==="SELECT" && e.key!=="Escape") || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
      if (!["ArrowLeft","ArrowRight","Escape","Home","End"].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") return close();
      if (e.key === "Home" || e.key === "End") { index = e.key === "Home" ? 0 : items.length - 1; void show(); }
      else turn(e.key === "ArrowLeft" ? -1 : 1);
    }
    stage.addEventListener("pointerdown", e => {
      start = e.isPrimary && e.pointerType !== "mouse" && !stage.hasAttribute("data-wd-scaled") ? e : undefined;
    });
    stage.addEventListener("pointercancel", () => {start = undefined;});
    stage.addEventListener("pointerup", e => {
      const first = start; start = undefined;
      if (!first || first.pointerId !== e.pointerId) return;
      const delta = e.clientX - first.clientX;
      if (Math.abs(delta) > 44 && Math.abs(delta) > Math.abs(e.clientY - first.clientY) * 1.4) turn(delta < 0 ? 1 : -1);
    });
    dialog.addEventListener("click", e => {
      if (e.target === stage || e.target === dialog) close();
    });
    const observer = new win.MutationObserver(() => { if (!rail.isConnected) close(); });
    function finish() {
      if (!active) return;
      active = false;
      current = undefined;
      observer.disconnect();
      win.removeEventListener("keydown", keys, true);
      scale.dispose();
      releaseImage();
      if (dialog.open) dialog.close();
      dialog.remove();
      if (opener?.isConnected) opener.focus?.({preventScroll:true});
    }
    dialog.addEventListener("close", finish, {once:true});
    doc.body.append(dialog);
    try { dialog.showModal(); } catch { scale.dispose(); dialog.remove(); return false; }
    current = {close:finish};
    // Watch only the open rail's ancestors and only until the dialog closes.
    for (let node = rail.parentNode; node; node = node.parentNode) observer.observe(node,{childList:true});
    win.addEventListener("keydown", keys, true);
    exit.focus({preventScroll:true});
    void show();
    return true;
  }
  function intercept(event) {
    if (event.defaultPrevented || event.button > 0 || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const target = event.target;
    if (!target?.closest?.("[data-wd-sent-image], [data-message-attachments] button, [data-message-attachments] img")) return;
    if (target.closest("a, [data-wd-sent-path]")) return;
    const button = target.closest("button");
    if (button && !button.querySelector("img") && !button.hasAttribute("data-wd-sent-image")) return;
    if (open(target)) { event.preventDefault(); event.stopImmediatePropagation(); }
  }
  doc.addEventListener("click", intercept, true);
  return { open, dispose() { doc.removeEventListener("click", intercept, true); close(); } };
}
