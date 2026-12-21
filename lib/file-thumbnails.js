// Never build a public file URL from a local path. Read only resources from the
// owning DSH session, then keep a small raster preview, not the original bytes.
const mime = {
  png:"image/png", jpg:"image/jpeg", jpeg:"image/jpeg", webp:"image/webp", bmp:"image/bmp",
  svg:"image/svg+xml", gif:"image/gif", ico:"image/x-icon", avif:"image/avif", tif:"image/tiff",
  tiff:"image/tiff", heic:"image/heic", heif:"image/heif",
};
const readLimit = 32 * 1024 * 1024;
const cacheLimit = 4 * 1024 * 1024;
const side = 160;
export async function readOutputImage(remote, session, path, size, signal) {
  const type = mime[path?.split(".").pop()?.toLowerCase()];
  if (!session || !type || typeof type !== "string" || !path || size > readLimit ||
      !remote?.workspaceFiles?.readBytes || signal.aborted) return null;
  const result = await remote.workspaceFiles.readBytes(session, path.replaceAll("\\", "/"), {}, signal);
  const file = result?.ok ? result.value : null;
  if (signal.aborted || !file?.data?.byteLength || file.data.byteLength > readLimit ||
      file.eof === false || file.offset > 0) return null;
  return new Blob([file.data], {type});
}

async function raster(blob, signal) {
  // SVG is only loaded in the browser's image context, never as a DOM subtree.
  const image = new Image();
  image.decoding = "async";
  const url = URL.createObjectURL(blob);
  const cancel = () => image.removeAttribute("src");
  signal.addEventListener("abort", cancel, {once:true});
  try {
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight || signal.aborted) return null;
    const factor = Math.min(side / image.naturalWidth, side / image.naturalHeight, 1);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * factor));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * factor));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise(done => canvas.toBlob(done, "image/png"));
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
    URL.revokeObjectURL(url);
  }
}

export function createFilePreviewPool(remote, attachments, render = raster) {
  const queue = [], active = new Set(), cache = new Map();
  let cachedSize = 0, disposed = false;
  function keep(key, blob) {
    if (disposed || !blob || blob.size > cacheLimit) return;
    if (cache.has(key)) {cachedSize -= cache.get(key).size; cache.delete(key);}
    cache.set(key, blob); cachedSize += blob.size;
    while (cache.size > 72 || cachedSize > cacheLimit) {
      const oldest = cache.keys().next().value;
      cachedSize -= cache.get(oldest).size; cache.delete(oldest);
    }
  }
  async function load({file, path, life, set, owned}) {
    const {signal} = life;
    const key = JSON.stringify([file.sessionId, file.id, path, file.time, file.size]);
    if (file.original?.attachment) {
      const original = file.original.attachment;
      const src = attachments?.peekThumbnail?.(file.sessionId, original) ||
        await attachments?.thumbnailUrl?.(file.sessionId, original);
      if (signal.aborted) return;
      if (src) { set(src); return; }
    }
    let small = cache.get(key);
    if (!small) {
      const blob = await readOutputImage(remote, file.sessionId, path, file.size, signal);
      if (!blob || signal.aborted) return;
      small = await render(blob, signal);
    }
    if (!small || signal.aborted || disposed) return;
    keep(key, small);
    owned.url = URL.createObjectURL(small);
    set(owned.url);
  }
  function pump() {
    while (!disposed && active.size < 2 && queue.length) {
      const job = queue.shift();
      if (job.life.signal.aborted) continue;
      active.add(job);
      load(job).catch(() => {}).finally(() => { active.delete(job); pump(); });
    }
  }
  return {
    observe(node, file, path, set) {
      const life = new AbortController(), owned = {};
      const job = {file, path, set, life, owned};
      let observer, started = false;
      const begin = () => {
        if (started || disposed || life.signal.aborted) return;
        started = true; observer?.disconnect(); queue.push(job); pump();
      };
      if (typeof IntersectionObserver === "function") {
        observer = new IntersectionObserver(rows => {
          if (rows.some(row => row.isIntersecting)) begin();
        }, {root:node.closest(".wd-session-files-rows"), rootMargin:"120px"});
        observer.observe(node);
      } else begin();
      return () => {
        observer?.disconnect(); life.abort();
        const index = queue.indexOf(job);
        if (index !== -1) queue.splice(index, 1);
        if (owned.url) URL.revokeObjectURL(owned.url);
      };
    },
    dispose() {
      disposed = true;
      for (const item of active) item.life.abort();
      cache.clear(); queue.length = 0; cachedSize = 0;
    },
  };
}
