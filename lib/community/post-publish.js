// Prefer one PostgreSQL transaction. Only use the legacy REST path when
// PostgREST explicitly reports that the migration has not been applied.
export function createPostWriter({ api, deleteStorage, isMissingPostFrame, currentThemeFrame, profileIdOf, prepareImages, boardIdBySlug, cloudDeletePost }) {
  const missing = e => e?.status === 404 && e?.code === "PGRST202";
  const uncertain = e => e?.code === "timeout" || e?.code === "network_error" || e?.status >= 500;
  const first = rows => Array.isArray(rows) ? rows[0] : rows;
  const mediaFor = id => "/rest/v1/community_post_media?post_id=eq." + encodeURIComponent(id);
  const insertMedia = async (id, rows) => {
    if (!rows.length) return;
    await api("/rest/v1/community_post_media", {
      method: "POST", prefer: "return=minimal",
      body: rows.map((entry, i) => ({ ...entry, post_id: id, sort_order: i })),
    });
  };
  const readMedia = id => api(mediaFor(id) + "&select=storage_path,sort_order,mime_type,size_bytes,width,height,thumb_path,thumb_width,thumb_height&order=sort_order.asc");
  const same = (a, b) => a.length === b.length && a.every((e, i) => e.storage_path === b[i]?.storage_path);
  const unknown = () => Object.assign(new Error("保存结果暂时无法确认，请先刷新星球，确认后再重试。"), { preserveMedia: true });

  async function legacyCreate(profile, request) {
    const create = fields => api("/rest/v1/community_posts", {
      method: "POST", prefer: "return=representation",
      body: { board_id: request.p_board_id, author_id: profileIdOf(profile), title: request.p_title, body: request.p_body, ...fields },
    });
    const frame = request.p_author_frame_id;
    let rows, snapshotSaved = true;
    try {
      rows = await create(frame ? { author_frame_id: frame } : {});
    } catch (e) {
      if (!frame || !isMissingPostFrame(e)) throw e;
      snapshotSaved = false;
      rows = await create({});
    }
    const id = first(rows)?.id;
    if (!id) throw unknown();
    try {
      await insertMedia(id, request.p_media);
    } catch (error) {
      if (uncertain(error)) {
        let actual;
        try { actual = await readMedia(id); } catch { throw unknown(); }
        if (same(actual, request.p_media)) return { id, snapshotSaved };
      }
      // Only compensate the post created by this attempt.
      try { await cloudDeletePost(id); } catch { throw unknown(); }
      throw Object.assign(error, { rolledBack: true });
    }
    return { id, snapshotSaved };
  }

  async function cloudCreatePost(profile, payload) {
    const boardId = await boardIdBySlug(payload.boardId);
    if (!boardId) throw new Error("星域当前不可用。");
    const frameId = currentThemeFrame() || null;
    const entries = await prepareImages(payload.images, payload.onProgress);
    const request = {
      p_post_id: null, p_board_id: boardId, p_title: payload.title, p_body: payload.body, p_author_frame_id: frameId,
      p_media: entries.map(e => ({ storage_path: e.path, mime_type: e.mime, size_bytes: e.size })),
    };
    let result;
    try {
      try {
        result = await api("/rest/v1/rpc/community_save_post", { method: "POST", body: request });
      } catch (error) {
        if (!missing(error)) throw error;
        result = await legacyCreate(profile, request);
      }
      if (!result?.id) throw unknown();
    } catch (error) {
      // A lost acknowledgement may already be committed. Do not delete a
      // published image or attempt a second write via a different endpoint.
      if (error.preserveMedia || (uncertain(error) && !error.rolledBack)) throw unknown();
      await deleteStorage(entries.filter(e => e.uploaded).map(e => e.path));
      throw error;
    }
    return { id: result.id, snapshotSaved: result.snapshotSaved !== false };
  }
  return { cloudCreatePost };
}
