import { mountPictureScale } from "../picture-scale.js";

// All entry points use a position in an ordered list. Two equal files are still two photos.
export function createPostMedia({ React, Icon, local, isProtectedMedia = () => false, openPrivateImage, Viewer }) {
  const { createElement: h, useState, useRef, useLayoutEffect } = React;
  const label = (i, n) => local("查看第 " + (i + 1) + " 张，共 " + n + " 张", "View image " + (i + 1) + " of " + n);

  // Keep one authenticated download per visible image. Release it on the last
  // unmount, including quick tab switches, sign-out and discarded drafts.
  const downloads = new Map(), queue = [];
  let active = 0;
  function pump() {
    while (active < 3 && queue.length) {
      const task = queue.shift();
      if (!task.clients.size) continue;
      active++;
      const timer = setTimeout(() => task.controller.abort(), 18000);
      openPrivateImage(task.src, task.controller.signal)
        .then(blob => {
          if (!task.clients.size) return;
          task.url = URL.createObjectURL(blob);
          for (const cb of task.clients) cb(task.url);
        }).catch(() => {
          if (downloads.get(task.src)===task) downloads.delete(task.src);
          for (const cb of task.clients) cb(null);
        }).finally(() => { clearTimeout(timer); active--; pump(); });
    }
  }
  function acquire(src, cb, priority) {
    let task = downloads.get(src);
    if (!task) {
      task = {src, controller:new AbortController(), clients:new Set()};
      downloads.set(src,task);
      if (priority) queue.unshift(task); else queue.push(task);
    }
    task.clients.add(cb);
    if (task.url) cb(task.url);
    pump();
    return () => {
      task.clients.delete(cb);
      if (task.clients.size) return;
      if (downloads.get(src)===task) downloads.delete(src);
      task.controller.abort();
      if (task.url) URL.revokeObjectURL(task.url);
    };
  }
  function usePhoto(src, host, eager, attempt=0) {
    const [current, setCurrent] = useState(null);
    useLayoutEffect(() => {
      if (!isProtectedMedia(src)) return;
      let release, watch, gone = false;
      const load = () => {
        if (release || gone) return;
        watch?.disconnect();
        release = acquire(src, url => { if (!gone) setCurrent({src,url,attempt}); }, eager);
      };
      if (!eager && host.current && typeof IntersectionObserver !== "undefined") {
        watch = new IntersectionObserver(items => {if (items.some(row => row.isIntersecting)) load();}, {rootMargin:"160px"});
        watch.observe(host.current);
      } else load();
      return () => { gone = true; watch?.disconnect(); release?.(); };
    },[src,eager,attempt]);
    if (!isProtectedMedia(src)) return src;
    return current?.src === src && current.attempt === attempt ? current.url : "";
  }

  function Photo({ src, eager = false }) {
    const [error, setError] = useState(null);
    const img = useRef(null);
    const url = usePhoto(src, img, eager);
    if (error === src || url === null) return <span className="wd-photo-missing"><Icon name="image" size={18} />{local("加载失败", "Unavailable")}</span>;
    return <img ref={img} src={url || undefined} alt="" loading={eager ? "eager" : "lazy"} decoding="async"
      onLoad={e => {
        const el = e.currentTarget;
        const aspect = el.naturalWidth / Math.max(1, el.naturalHeight);
        el.parentElement.style.setProperty("--wd-ratio", String(aspect));
        el.parentElement.toggleAttribute("data-panorama",aspect>2.5);
        el.parentElement.dataset.shape = aspect < .85 ? "portrait" : aspect > 1.24 ? "landscape" : "square";
      }} onError={() => { if (url) setError(src); }} />;
  }

  function MediaGrid({ images = [], onOpen, compact = false }) {
    if (!images.length) return null;
    const visible = compact ? images.slice(0, 3) : images;
    const columns = visible.length === 4 ? 2 : Math.min(3, visible.length);
    const layout = compact ? "wd-sky-cover wd-mosaic" : "wd-cm-media is-full count-" + columns + (columns === 1 ? " is-single" : "");
    return (
      <div className={layout} data-count={visible.length} role="group" aria-label={local(images.length + " 张配图", images.length + " images")}>
        {visible.map((src, i) => (
          <button key={src + ":" + i} className={compact ? "wd-mosaic-cell" : "wd-cm-media-item"} type="button"
            data-photo={i + 1} aria-label={label(i, images.length)} onClick={() => onOpen({ images, index: i })}>
            <Photo src={src} />
            {compact && i === visible.length - 1 && images.length > 3 && <span className="wd-mosaic-count">+{images.length - 3}</span>}
          </button>
        ))}
      </div>
    );
  }

  function Article({ post, onOpen }) {
    const title = useRef(null);
    const photos = useRef(null);
    const long = post.body.length > 360 || post.body.split("\n", 9).length > 8;
    function jump(ref) {
      ref.current?.focus({ preventScroll: true });
      ref.current?.scrollIntoView({ block: "start", behavior: "instant" });
    }
    return (
      <div className="wd-article">
        <h1 className="wd-cm-detail-title" ref={title} tabIndex={-1}>{post.title}</h1>
        {long && <div className="wd-article-index">
          <span>{local("正文 " + Array.from(post.body).length + " 字", Array.from(post.body).length + " characters")}</span>
          {!!post.images.length && <button type="button" onClick={() => jump(photos)}>
            <Icon name="image" size={15} />{local("跳到配图 · " + post.images.length, "Images · " + post.images.length)}
          </button>}
        </div>}
        <div className="wd-cm-detail-body">{post.body}</div>
        {!!post.images.length && <div className="wd-article-photos" ref={photos} tabIndex={-1}>
          {long && <div className="wd-article-index"><span>{local("配图 · " + post.images.length, "Images · " + post.images.length)}</span>
            <button type="button" onClick={() => jump(title)}>{local("返回正文", "Back to text")}</button>
          </div>}
          <MediaGrid images={post.images} onOpen={onOpen} />
        </div>}
      </div>
    );
  }

  function Lightbox({ selection, onClose }) {
    const { images, index: start } = selection;
    const total = images.length;
    const [index, setIndex] = useState(start);
    const scaleHost = useRef(null);
    const stage = useRef(null);
    const picture = useRef(null);
    const [retry, setRetry] = useState(0);
    const [failed, setFailed] = useState(false);
    const displayed = usePhoto(images[index], picture, true, retry);
    const box = useRef(null);
    const rail = useRef(null);
    const touch = useRef(null);
    const close = useRef(onClose);
    useLayoutEffect(() => {
      const zoom = mountPictureScale(box.current, stage.current, scaleHost.current, local);
      zoom.setImage(picture.current);
      return () => zoom.dispose();
    },[index, retry, failed, displayed]);
    close.current = onClose;
    function go(step, absolute = false) {
      setFailed(false);
      setRetry(n => n + 1);
      setIndex(i => ((absolute ? 0 : i) + step + total) % total);
    }
    useLayoutEffect(() => {
      const restore = document.activeElement;
      const root = box.current;
      const shell = root.parentElement;
      const siblings = Array.from(shell.children).filter(el => el !== root && !el.inert && !el.classList.contains("wd-cm-toast"));
      siblings.forEach(el => { el.inert = true; });
      root.querySelector(".wd-cm-lightbox-close")?.focus({ preventScroll: true });
      function handle(event) {
        if ((event.target?.tagName==="SELECT" && event.key!=="Escape" && event.key!=="Tab") || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === "Escape") close.current();
        else if (event.key === "Tab") {
          const choices = Array.from(root.querySelectorAll("button:not(:disabled),select:not(:disabled)"));
          const edge = choices.indexOf(document.activeElement);
          if (event.shiftKey ? edge <= 0 : edge === choices.length - 1 || edge === -1) {
            choices[event.shiftKey ? choices.length - 1 : 0]?.focus({ preventScroll: true });
          } else return;
        } else if (total < 2) return;
        else if (event.key === "ArrowLeft") go(-1);
        else if (event.key === "ArrowRight") go(1);
        else if (event.key === "Home") go(0, true);
        else if (event.key === "End") go(total - 1, true);
        else return;
        event.preventDefault();
        event.stopPropagation();
      }
      window.addEventListener("keydown", handle, true);
      return () => {
        window.removeEventListener("keydown", handle, true);
        siblings.forEach(el => { el.inert = false; });
        if (restore?.isConnected) restore.focus({ preventScroll: true });
      };
    }, [total]);
    useLayoutEffect(() => {
      const host = rail.current;
      const item = host?.children[index];
      if (item) host.scrollLeft = item.offsetLeft - (host.clientWidth - item.offsetWidth) / 2;
    }, [index]);
    return (
      <div ref={box} className="wd-cm-lightbox wd-viewer" role="dialog" aria-modal="true" aria-label={local("图片预览", "Image preview")}
        onClick={e => { if (e.currentTarget === e.target) onClose(); }}>
        <div className="wd-viewer-head">
          <span aria-live="polite" aria-atomic="true">{index + 1} / {total}</span>
          <span className="wd-viewer-scale" ref={scaleHost} />
          <button type="button" className="wd-cm-lightbox-close" onClick={onClose} aria-label={local("关闭", "Close")}><Icon name="close" size={19} /></button>
        </div>
        <div ref={stage} key={index} className="wd-viewer-stage"
          onClick={e => { if (e.target === e.currentTarget) onClose(); }}
          onTouchStart={e => { touch.current = !stage.current.hasAttribute("data-wd-scaled") && e.touches.length === 1 ? e.touches[0] : null; }}
          onTouchCancel={() => { touch.current = null; }}
          onTouchEnd={e => {
            const a = touch.current, b = e.changedTouches[0];
            touch.current = null;
            if (!a || !b || stage.current.hasAttribute("data-wd-scaled") || total < 2) return;
            const dx = b.clientX - a.clientX;
            if (Math.abs(dx) > Math.max(40, 1.3 * Math.abs(b.clientY - a.clientY))) {
              if (e.cancelable) e.preventDefault();
              go(dx < 0 ? 1 : -1);
            }
          }}>
          {failed || displayed === null ? <button type="button" className="wd-viewer-retry" onClick={() => go(index, true)}>
            {local("图片加载失败，重试", "Image unavailable. Retry")}
          </button> : <img ref={picture} key={retry} src={displayed || undefined} alt={label(index, total)} draggable={false}
            onError={() => { if (displayed) setFailed(true); }} decoding="async" />}
        </div>
        {total > 1 && <div className="wd-viewer-foot">
          <button type="button" className="wd-viewer-prev" aria-label={local("上一张", "Previous image")} onClick={() => go(-1)}><Icon name="arrowLeft" size={20} /></button>
          <div className="wd-viewer-rail" ref={rail}>
            {images.map((src, i) => <button key={i} type="button" aria-label={label(i, total)} aria-pressed={index === i}
              onClick={() => go(i, true)}><Photo src={src} /></button>)}
          </div>
          <button type="button" className="wd-viewer-next" aria-label={local("下一张", "Next image")} onClick={() => go(1)}><Icon name="chevronRight" size={20} /></button>
        </div>}
      </div>
    );
  }
  function SharedViewer({selection,onClose}) {
    const items=React.useMemo(()=>selection.images.map((url,i)=>({urls:[url],label:local("配图 ","Image ")+(i+1)})),[selection.images]);
    return <Viewer items={items} initialIndex={selection.index} local={local} onClose={onClose} useSource={usePhoto} Photo={Photo}/>;
  }
  return { Article, MediaGrid, Lightbox:Viewer ? SharedViewer : Lightbox, Photo };
}
