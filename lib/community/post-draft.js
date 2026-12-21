// One local, unpublished draft per signed-in profile. Blobs are stored as
// structured clones. Object URLs only exist while a composer is mounted.
const DATABASE = "dsh-whale-dream-planet";
const STORE = "post-drafts";
let connection;
function open() {
  if (!connection) {
    connection = new Promise((resolve, reject) => {
      const task = globalThis.indexedDB.open(DATABASE, 1);
      let expired = false;
      const fail = () => { expired = true; reject(new Error("local_draft_unavailable")); };
      const timeout = setTimeout(fail, 4000);
      task.onblocked = task.onerror = () => { clearTimeout(timeout); fail(); };
      task.onupgradeneeded = () => {
        if (!task.result.objectStoreNames.contains(STORE)) task.result.createObjectStore(STORE);
      };
      task.onsuccess = () => {
        clearTimeout(timeout);
        const db = task.result;
        if (expired) { db.close(); return; }
        db.onversionchange = () => { db.close(); connection = null; };
        db.onclose = () => { connection = null; };
        resolve(db);
      };
    }).catch(err => { connection = null; throw err; });
  }
  return connection;
}

async function transaction(key, action, value) {
  const db = await open();
  return new Promise((resolve,reject) => {
    const tx = db.transaction(STORE,action === "get" ? "readonly" : "readwrite");
    const table = tx.objectStore(STORE);
    const request = action === "get" ? table.get(key) : value ? table.put(value,key) : table.delete(key);
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = tx.onerror = () => reject(tx.error || new Error("draft_write_failed"));
  });
}

export function draftKey(person) {
  return person?.uid && person?.authUid ? JSON.stringify([person.authUid,person.uid]) : "";
}
export function normalizedDraft(input) {
  if (!input || typeof input.title !== "string" || typeof input.body !== "string") return null;
  const images = Array.isArray(input.images) ? input.images.filter(blob =>
    blob instanceof Blob && blob.size > 0 && blob.size <= 5242880 && /^image\/(webp|png|jpeg)$/.test(blob.type)).slice(0,9) : [];
  if (!images.length && !input.body && !input.title) return null;
  return {title:input.title, body:input.body, boardId:typeof input.boardId === "string" ? input.boardId : "", images};
}

export function createDraftStore(io = transaction) {
  const pending = new Map(), memory = new Map();
  async function read(key) {
    if (!key) return {draft:null,local:false};
    await pending.get(key);
    if (memory.has(key)) return {draft:memory.get(key),local:false};
    try { return {draft:normalizedDraft(await io(key,"get")),local:true}; }
    catch { return {draft:null,local:false}; }
  }
  function save(key, input) {
    if (!key) return Promise.resolve(false);
    const draft = normalizedDraft(input);
    // A close followed immediately by a new post, or a successful submission
    // while an autosave is pending, must always see the last operation.
    const commit = async () => {
      try { await io(key,"save",draft); memory.delete(key); return true; }
      catch {
        memory.set(key,draft);
        if (memory.size > 3) memory.delete(memory.keys().next().value);
        return false;
      }
    };
    const op = pending.has(key) ? pending.get(key).then(commit) : commit();
    pending.set(key,op);
    op.finally(()=>{ if (pending.get(key) === op) pending.delete(key); });
    return op;
  }
  return {read,save,clear:key=>save(key,null)};
}

export const planetDrafts = createDraftStore();
