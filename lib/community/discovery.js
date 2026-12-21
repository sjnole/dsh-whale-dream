// The first page is shared by all boards. Older picks and high-like posts
// are extra rows, never a cursor. Keep the original timestamptz precision.
export const RECENT_COUNT = 100;
export const PAGE_COUNT = 40;
const published = "&status=eq.published";
const newest = "&order=created_at.desc,id.desc";
export const recentFilter = published + newest + "&limit=" + RECENT_COUNT;

export function cursorAfter(rows, limit) {
  if (rows.length < limit) return null;
  const last = rows.at(-1);
  return last?.created_at && last.id ? {time:last.created_at,id:last.id} : null;
}

function inBoard(id) {
  return published + (id ? "&board_id=eq." + encodeURIComponent(id) : "");
}

export function olderFilter(cursor, boardId) {
  const time = encodeURIComponent(cursor.time);
  return inBoard(boardId) + "&or=(created_at.lt." + time + ",and(created_at.eq." + time +
    ",id.lt." + encodeURIComponent(cursor.id) + "))" + newest + "&limit=" + PAGE_COUNT;
}

export function missingRows(lists, existing = []) {
  const seen = new Set(existing.map(row => row.id));
  const rows = [];
  for (const list of lists) {
    for (const row of list || []) {
      if (row?.id && !seen.has(row.id)) {seen.add(row.id);rows.push(row);}
    }
  }
  return rows;
}

export async function scopeHighlights(load, boardId) {
  const base = inBoard(boardId);
  return missingRows(await Promise.all([
    load(base + (boardId ? "&board_pinned" : "&pinned") + "=eq.true" + newest + "&limit=100"),
    load(base + "&like_count=gt.0&order=like_count.desc,comment_count.desc,created_at.desc,id.desc&limit=3")
  ]));
}

export async function savedWindow(load, bookmarks, start, known) {
  const ids = new Set(known.map(row => row.id));
  const page = bookmarks.slice(start, start + RECENT_COUNT).map(row=>row.post_id)
    .filter(id=>id && !ids.has(id));
  return page.length ? load(published + "&id=in.(" + page.map(encodeURIComponent).join(",") + ")") : [];
}
