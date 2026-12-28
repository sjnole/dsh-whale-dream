import planetStyles from "./planet.css";
import orbitStyles from "./orbit.css";
import polishedStyles from "./planet-details.css";
import {recentFilter, RECENT_COUNT, PAGE_COUNT, cursorAfter, olderFilter, missingRows, scopeHighlights, savedWindow} from "./discovery.js";
import {createDiscussion} from "./discussion.jsx";
import {commentThreads,topThree,applyCommentLike} from "./discussion-state.js";
import {planetDrafts, draftKey} from "./post-draft.js";
import { createPostWriter } from "./post-publish.js";
import { createPostMedia } from "./post-media.jsx";
import { createOrbit } from "./orbit.jsx";
import {installShareNetworkHint} from "./share-network.js";
import { createLiveShareBridge } from "./liveshare.js";
import { createShareHub } from "./share-hub.jsx";
import { readAvatarPath, readFrameId, withPostFrame } from "./profile-identity.js";

// Ship the original, transparent GIFs inside the bundle. Some desktop builds
// only serve a subset of image formats from the plugin asset protocol.
import { markPlayback } from "./mark-playback.js";
import darkMark from "../assets/planet-logo-dark.gif";
import lightMark from "../assets/planet-logo-light.gif";
/*
 * 星球 · 客户端运行时（云端内测）
 *
 * 星球：Supabase Auth 邮箱登录 + 云端数据。
 * 客户端只使用 publishable / anon key，绝不打包 service_role。
 * 数据库结构见 ./supabase/0001_community.sql。
 */

const CLOUD_URL = "https://sjjhuwdwoclgalyvnlcu.supabase.co";
const CLOUD_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNqamh1d2R3b2NsZ2FseXZubGN1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU3NTI1NDMsImV4cCI6MjExMTMyODU0M30.DHyrVQJqgUF088KdtU1xllkGKtauFIj4TU0x_XJU2F0";
const AUTH_KEY = "dsh-whale-dream:community:auth:v1";
const IDENTITY_KEY = "dsh-whale-dream:community:identity:v1";
const PENDING_KEY = "dsh-whale-dream:community:pending:v1";
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const MAX_IMAGES = 9;
const PAGE_SIZE = 5;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_TITLE = 80;
const MAX_BODY = 5000;

const BOARDS = [
  { id: "whale-talk", name: "鲸梦交流", glyph: "鲸", desc: "产品使用、体验、建议与反馈", color: "#7fb6ff" },
  { id: "plugins", name: "插件分享", glyph: "插", desc: "插件推荐、发布、更新与体验", color: "#a78bfa" },
  { id: "themes", name: "主题创作", glyph: "创", desc: "头像框、动态背景、主题作品", color: "#f472b6" },
  { id: "desktop", name: "桌面美化", glyph: "桌", desc: "桌面布局、视觉方案、个性化设置", color: "#38bdf8" },
  { id: "dev", name: "开发交流", glyph: "开", desc: "插件开发、代码、接口和技术经验", color: "#34d399" },
  { id: "tools", name: "效率工具", glyph: "效", desc: "Skills、自动化、工作流和效率方法", color: "#fbbf24" },
  { id: "resources", name: "资源分享", glyph: "资", desc: "模板、素材、设计资源和教程", color: "#fb7185" },
  { id: "lounge", name: "闲聊广场", glyph: "聊", desc: "日常交流、轻量话题和兴趣互动", color: "#94a3b8" },
];

const ANNOUNCEMENTS = [
  "星球云端开放注册：邮箱验证码注册，内容已同步到云端。",
  "八个官方星域已开放，帖子、评论、点赞与收藏会实时保存。",
  "遇到问题请发到「鲸梦交流」；举报入口在帖子详情页。",
];

const RULES = [
  "尊重他人，禁止人身攻击与骚扰。",
  "不发布违法、侵权或危险文件。",
  "广告与推广请发到对应星域。",
  "转载注明来源，尊重创作者。",
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const AVATAR_COLORS = ["#7fb6ff", "#a78bfa", "#f472b6", "#38bdf8", "#34d399", "#fbbf24", "#fb7185", "#94a3b8"];
const PUBLIC_MEDIA_MARKER = "/storage/v1/object/public/community-media/";

function makeId(prefix) {
  try {
    return prefix + "-" + crypto.randomUUID();
  } catch (error) {
    return prefix + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
}

function colorFor(name) {
  const text = String(name || "鲸");
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.codePointAt(index)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

function makePerson(uid, nickname, avatarPath, frameId) {
  return { uid, nickname, color: colorFor(nickname), avatarPath: readAvatarPath(avatarPath), frameId:readFrameId(frameId) };
}

function currentThemeFrame() {
  const theme = window.__WD_PROFILE__;
  const profile = theme?.store?.getSnapshot()?.value;
  if (profile?.enabled === false) return "";
  return readFrameId(theme?.readOceanAppearanceId?.()) || readFrameId(profile?.themeId);
}

function profileAsset(themeId, file) {
  return window.__WD_PROFILE__?.assetUrl?.(themeId, file) || `/plugins/dsh-whale-dream/assets/profile/${themeId}/${file}`;
}

function avatarText(name) {
  return Array.from(String(name || "?").trim()).slice(0, 1).join("").toUpperCase() || "?";
}

function formatWhen(timestamp, now) {
  const diff = Math.max(0, now - timestamp);
  if (diff < 60 * 1000) return "刚刚";
  if (diff < HOUR) return Math.floor(diff / 60000) + " 分钟前";
  if (diff < DAY) return Math.floor(diff / HOUR) + " 小时前";
  if (diff < 7 * DAY) return Math.floor(diff / DAY) + " 天前";
  const date = new Date(timestamp);
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
}

function formatDate(timestamp) {
  const date = new Date(timestamp);
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
}

function boardOf(id) {
  return BOARDS.find(board => board.id === id) || BOARDS[0];
}

function postScore(post) {
  const visibleComments = post.commentCount || 0;
  return post.likeCount * 3 + post.saveCount * 4 + visibleComments * 2 + (post.featured ? 24 : 0);
}

function sortFeed(posts, tab, now, pinKey = "pinned") {
  const list = posts.slice();
  if (tab === "latest") return list.sort((a, b) => b.createdAt - a.createdAt);
  if (tab === "hot") return list.sort((a, b) => postScore(b) - postScore(a) || b.createdAt - a.createdAt);
  const boost = post => Math.max(0, 72 - (now - post.createdAt) / HOUR) * 0.8;
  return list.sort((a, b) => Number(Boolean(b[pinKey])) - Number(Boolean(a[pinKey])) ||
    postScore(b) + boost(b) - (postScore(a) + boost(a)));
}

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      try {
        const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight, 1));
        const width = Math.max(1, Math.round(image.naturalWidth * scale));
        const height = Math.max(1, Math.round(image.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0, width, height);
        canvas.toBlob(blob => {
          if (!blob?.size || blob.size > MAX_IMAGE_BYTES) reject(new Error("image"));
          else resolve(blob);
          canvas.width = canvas.height = 0;
        }, "image/webp", 0.82);
      } catch (error) {
        reject(error);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("image"));
    };
    image.src = url;
  });
}

/* ---------------------------------------------------------------------------
 * 云端会话与错误
 * ------------------------------------------------------------------------- */

class CloudError extends Error {
  constructor(message, status, code) {
    super(message || "cloud_error");
    this.name = "CloudError";
    this.status = status || 0;
    this.code = code || "";
  }
}

let authSession = null;
let refreshPromise = null;
let authEpoch = 0;
const shareBridges = new Set();
function updateShareIdentity(person) {
  for (const bridge of shareBridges) bridge.identify(person);
}
let boardCache = { rows: [], at: 0 };

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    /* 浏览器存储不可用时保持内存会话 */
  }
}

function removeJson(key) {
  try {
    localStorage.removeItem(key);
  } catch (error) {
    /* ignore */
  }
}

function normalizeAuth(payload) {
  if (!payload || !payload.access_token) return null;
  return {
    access_token: payload.access_token,
    refresh_token: payload.refresh_token || "",
    expires_at: payload.expires_at ? payload.expires_at * 1000 : Date.now() + (payload.expires_in || 3600) * 1000,
    user: payload.user || authSession?.user || null,
  };
}

function setAuth(session) {
  if (authSession?.user?.id !== session?.user?.id) updateShareIdentity(null);
  authSession = session;
  if (session) writeJson(AUTH_KEY, session);
  else removeJson(AUTH_KEY);
}

function clearAuth() {
  authSession = null;
  authEpoch += 1;
  updateShareIdentity(null);
  removeJson(AUTH_KEY);
  removeJson(IDENTITY_KEY);
}

// 退出登录时立即清空侧边栏「画框」使用的星球身份，避免旧缓存留在其他页签。
function clearCommunityIdentity() {
  try {
    window.__WD_COMMUNITY_IDENTITY__ = { nickname: "", avatarUrl: "" };
  } catch (error) {
    /* 非浏览器环境忽略 */
  }
  removeJson(IDENTITY_KEY);
  try {
    window.dispatchEvent(new Event("wd-community-identity-change"));
  } catch (error) {
    /* 非浏览器环境忽略 */
  }
}

function readAuth() {
  return readJson(AUTH_KEY);
}

function cloudError(status, data) {
  const code = (data && (data.error_code || data.code)) || "";
  const message = (data && (data.msg || data.message || data.error_description || data.error)) || "HTTP " + status;
  return new CloudError(String(message), status, String(code));
}

async function request(url, options = {}, timeout = 15000) {
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeout) : null;
  try {
    return await fetch(url, controller ? { ...options, signal: controller.signal } : options);
  } catch (error) {
    if (error && error.name === "AbortError") throw new CloudError("timeout", 0, "timeout");
    throw new CloudError("network_error", 0, "network_error");
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function probeService() {
  try {
    const response = await request(CLOUD_URL + "/auth/v1/health", { headers: { apikey: CLOUD_KEY } }, 6000);
    return response.ok;
  } catch (error) {
    return false;
  }
}

async function authCall(path, body, token) {
  const headers = { apikey: CLOUD_KEY, "Content-Type": "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  const response = await request(CLOUD_URL + path, {
    method: "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (error) {
    data = { message: text };
  }
  if (!response.ok) throw cloudError(response.status, data);
  return data;
}

async function refreshAuth() {
  if (!authSession || !authSession.refresh_token) return null;
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const epoch = authEpoch;
      try {
        const data = await authCall("/auth/v1/token?grant_type=refresh_token", { refresh_token: authSession.refresh_token });
        const next = normalizeAuth(data);
        // 退出登录期间完成的刷新结果不能再写回，否则会重新恢复已退出的会话。
        if (next && epoch === authEpoch) setAuth(next);
        return epoch === authEpoch ? next : null;
      } catch (error) {
        clearAuth();
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

async function ensureFreshAuth() {
  if (!authSession) authSession = readAuth();
  if (!authSession) return null;
  if (authSession.expires_at - 60000 < Date.now() && authSession.refresh_token) {
    await refreshAuth();
  }
  return authSession;
}

async function api(path, options = {}, retried = false) {
  await ensureFreshAuth();
  const headers = { apikey: CLOUD_KEY, Accept: "application/json" };
  if (authSession && authSession.access_token) headers.Authorization = "Bearer " + authSession.access_token;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.prefer) headers.Prefer = options.prefer;
  if (options.headers) Object.assign(headers, options.headers);
  const response = await request(CLOUD_URL + path, {
    method: options.method || "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  if (response.status === 401 && !retried && authSession && authSession.refresh_token) {
    const next = await refreshAuth();
    if (next) return api(path, options, true);
  }
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (error) {
    data = text;
  }
  if (!response.ok) throw cloudError(response.status, data);
  return data;
}

async function apiCount(path, retried = false) {
  await ensureFreshAuth();
  const headers = { apikey: CLOUD_KEY, Accept: "application/json", Prefer: "count=exact", Range: "0-0" };
  if (authSession && authSession.access_token) headers.Authorization = "Bearer " + authSession.access_token;
  const response = await request(CLOUD_URL + path, { headers });
  if (response.status === 401 && !retried && authSession && authSession.refresh_token) {
    const next = await refreshAuth();
    if (next) return apiCount(path, true);
  }
  if (!response.ok) {
    const text = await response.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch (error) {
      data = { message: text };
    }
    throw cloudError(response.status, data);
  }
  const range = response.headers.get("content-range") || "";
  const total = Number(range.split("/")[1]);
  return Number.isFinite(total) ? total : 0;
}

async function restoreAuth() {
  authSession = readAuth();
  if (!authSession || !authSession.access_token) return null;
  if (!authSession.user || !authSession.user.id) {
    try {
      const user = await api("/auth/v1/user");
      if (user && user.id) {
        authSession = { ...authSession, user };
        writeJson(AUTH_KEY, authSession);
      }
    } catch (error) {
      if (error.status === 401) {
        const next = await refreshAuth();
        if (!next) return null;
      }
    }
  }
  const fresh = await ensureFreshAuth();
  return fresh && fresh.access_token ? fresh : null;
}

async function signUp(email, password, nickname) {
  const data = await authCall("/auth/v1/signup", {
    email,
    password,
    data: { nickname },
  });
  const session = normalizeAuth(data && data.session);
  if (session) setAuth(session);
  return { session, user: (data && data.user) || null, needsConfirm: !session };
}

async function signIn(email, password) {
  const data = await authCall("/auth/v1/token?grant_type=password", { email, password });
  const session = normalizeAuth(data);
  if (!session) throw new CloudError("invalid_session", 0, "invalid_session");
  setAuth(session);
  return session;
}

// 修改密码前先用当前密码重新登录验证，再调用 Supabase 的更新用户接口。
async function changePassword(currentPassword, nextPassword) {
  const auth = await restoreAuth();
  const email = auth?.user?.email || "";
  if (!email) throw new CloudError("not_authenticated", 401, "not_authenticated");
  const verified = await authCall("/auth/v1/token?grant_type=password", { email, password: currentPassword });
  const fresh = normalizeAuth(verified);
  if (!fresh) throw new CloudError("invalid_credentials", 400, "invalid_credentials");
  const response = await request(CLOUD_URL + "/auth/v1/user", {
    method: "PUT",
    headers: {
      apikey: CLOUD_KEY,
      Authorization: "Bearer " + fresh.access_token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ password: nextPassword }),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (error) {
    data = { message: text };
  }
  if (!response.ok) throw cloudError(response.status, data);
  setAuth(fresh);
  return true;
}

// 发送密码重置验证码：Supabase 的“重置密码”邮件模板需要包含 {{ .Token }}。
async function requestPasswordReset(email) {
  const response = await request(CLOUD_URL + "/auth/v1/recover", {
    method: "POST",
    headers: { apikey: CLOUD_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  if (!response.ok) {
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch (error) {
      data = { message: text };
    }
    throw cloudError(response.status, data);
  }
  return true;
}

// 用恢复会话设置新密码；不保留恢复会话。
async function updatePasswordWithSession(session, nextPassword) {
  const response = await request(CLOUD_URL + "/auth/v1/user", {
    method: "PUT",
    headers: {
      apikey: CLOUD_KEY,
      Authorization: "Bearer " + session.access_token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ password: nextPassword }),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (error) {
    data = { message: text };
  }
  if (!response.ok) throw cloudError(response.status, data);
  clearAuth();
  clearCommunityIdentity();
  return true;
}

// 用邮件验证码换取恢复会话，再设置新密码。
async function resetPasswordWithCode(email, token, nextPassword) {
  const verified = await authCall("/auth/v1/verify", { type: "recovery", email, token });
  const session = normalizeAuth(verified);
  if (!session) throw new CloudError("invalid_code", 400, "invalid_code");
  return updatePasswordWithSession(session, nextPassword);
}

// 免费版 Supabase 邮件只有重置链接：从链接里取出 token 换取恢复会话。
async function resetPasswordWithLink(tokenHash, nextPassword) {
  let verified;
  try {
    verified = await authCall("/auth/v1/verify", { type: "recovery", token_hash: tokenHash });
  } catch (error) {
    if (error && (error.code === "network_error" || error.code === "timeout")) throw error;
    throw new CloudError("invalid_code", 400, "invalid_code");
  }
  const session = normalizeAuth(verified);
  if (!session) throw new CloudError("invalid_code", 400, "invalid_code");
  return updatePasswordWithSession(session, nextPassword);
}

// 恢复凭证既可能是邮件验证码（Supabase 支持 6–10 位），也可能是邮件里的重置链接。
function parseRecoveryProof(value) {
  const text = String(value || "").replace(/&amp;/g, "&").trim();
  if (/^\d{6,10}$/.test(text)) return { kind: "code", value: text };
  const match = text.match(/[?&#](?:token_hash|token)=([^&#\s"'>]+)/i);
  const raw = match ? match[1] : (/^[A-Za-z0-9_-]{16,}$/.test(text) ? text : "");
  if (!raw) return null;
  let token = raw;
  try {
    token = decodeURIComponent(raw);
  } catch (error) {
    /* 已经是明文 token */
  }
  return token ? { kind: "link", value: token } : null;
}

async function signOut() {
  const token = authSession && authSession.access_token;
  if (token) {
    try {
      await request(CLOUD_URL + "/auth/v1/logout", {
        method: "POST",
        headers: { apikey: CLOUD_KEY, Authorization: "Bearer " + token },
      }, 6000);
    } catch (error) {
      /* 网络不可用时仅清除本地会话 */
    }
  }
  clearAuth();
  clearCommunityIdentity();
}

async function resendConfirmation(email) {
  await authCall("/auth/v1/resend", { type: "signup", email });
}

async function fetchProfile() {
  const auth = await ensureFreshAuth();
  if (!auth || !auth.user || !auth.user.id) return null;
  const rows = await api("/rest/v1/community_profiles?select=id,auth_user_id,nickname,bio,avatar_path,role,status,created_at&auth_user_id=eq." + encodeURIComponent(auth.user.id) + "&limit=1");
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

// 邮箱验证通过后直接建立星球档案，不再需要邀请码。
async function registerProfile(nickname) {
  const result = await api("/rest/v1/rpc/community_register_profile", {
    method: "POST",
    body: { p_nickname: nickname },
  });
  const row = Array.isArray(result) ? result[0] : result;
  if (!row || !row.id) throw new CloudError("profile_not_saved", 0, "profile_not_saved");
  return row;
}

// 用注册邮件里的验证码完成邮箱确认，并取得登录会话。
async function verifySignup(email, token) {
  const data = await authCall("/auth/v1/verify", { type: "signup", email, token });
  const session = normalizeAuth(data);
  if (!session) throw new CloudError("invalid_code", 400, "invalid_code");
  setAuth(session);
  return session;
}

function readPending() {
  return readJson(PENDING_KEY);
}

function savePending(value) {
  writeJson(PENDING_KEY, value);
}

function clearPending() {
  removeJson(PENDING_KEY);
}

function profileToSession(profile) {
  const auth = authSession || readAuth();
  return {
    ...makePerson(profile.id, profile.nickname, profile.avatar_path),
    bio: profile.bio || "",
    authUid: (auth && auth.user && auth.user.id) || profile.auth_user_id,
    email: (auth && auth.user && auth.user.email) || "",
    joinedAt: profile.created_at ? Date.parse(profile.created_at) : Date.now(),
    role: profile.role || "member",
    status: profile.status || "active",
  };
}

let identityRefreshPromise = null;
// DSH 启动时后台校验登录并预热侧边栏「画框」身份，避免等切到星球时才切换。
async function refreshCommunityIdentityInBackground() {
  if (identityRefreshPromise) return identityRefreshPromise;
  identityRefreshPromise = (async () => {
    try {
      const stored = readAuth();
      if (!stored) {
        clearCommunityIdentity();
        return;
      }
      const epoch = authEpoch;
      const auth = await restoreAuth();
      if (!auth) {
        // 网络不可用时保留已有缓存；只有登录已失效（凭证被清除）才回退原生。
        if (!readAuth()) clearCommunityIdentity();
        return;
      }
      const profile = await fetchProfile();
      if (!profile) {
        clearCommunityIdentity();
        return;
      }
      const person = profileToSession(profile);
      const nickname = (person.nickname || "").trim();
      if (!nickname) {
        clearCommunityIdentity();
        return;
      }
      // 请求期间若已退出登录，丢弃旧结果，避免把已清除的身份写回去。
      if (epoch !== authEpoch || !readAuth()) return;
      updateShareIdentity(person);
      const identity = {
        nickname,
        avatarUrl: person.avatarPath ? publicMediaUrl(person.avatarPath) : "",
      };
      try {
        window.__WD_COMMUNITY_IDENTITY__ = identity;
        writeJson(IDENTITY_KEY, identity);
        window.dispatchEvent(new Event("wd-community-identity-change"));
      } catch (error) {
        /* 非浏览器环境忽略 */
      }
    } catch (error) {
      if (error && error.status === 401) {
        clearAuth();
        clearCommunityIdentity();
      }
    } finally {
      identityRefreshPromise = null;
    }
  })();
  return identityRefreshPromise;
}

function isDuplicateEmail(error) {
  const token = (String((error && error.code) || "") + " " + String((error && error.message) || "")).toLowerCase();
  return token.includes("user_already_exists") || token.includes("already registered") || token.includes("email_exists");
}

function friendlyError(error) {
  const message = String((error && error.message) || "");
  const code = String((error && error.code) || "");
  const token = (code + " " + message).toLowerCase();
  if (token.includes("network_error") || token.includes("failed to fetch")) return "网络连接失败，请检查网络后重试。";
  if (token.includes("timeout")) return "连接星球服务超时，可能是网络限制。请检查网络或开启代理后重试。";
  if (token.includes("invalid_nickname")) return "昵称需要 2-16 个字符。";
  if (token.includes("email_not_confirmed")) return "邮箱还没有确认，请先输入邮件验证码。";
  if (token.includes("invalid_credentials") || token.includes("invalid login")) return "邮箱或密码不正确。";
  if (token.includes("user_already_exists") || token.includes("already registered") || token.includes("email_exists")) return "该邮箱已注册，请直接登录。";
  if (token.includes("signup_disabled")) return "注册暂未开放。";
  if (token.includes("email_address_invalid")) return "邮箱地址无效。";
  if (token.includes("weak_password")) return "密码强度不足，请至少使用 8 位字符。";
  if (token.includes("same_password")) return "新密码不能与当前密码相同。";
  if (token.includes("otp_expired") || token.includes("invalid_otp") || token.includes("invalid_code") || token.includes("invalid_token") || token.includes("token_expired") || token.includes("link_expired") || token.includes("bad_code_verifier") || token.includes("flow_state")) return "验证码或重置链接不正确、已失效，请重新发送邮件。";
  if (token.includes("over_email_send_rate_limit") || token.includes("over_request_rate_limit") || token.includes("email_rate_limit_exceeded") || token.includes("rate limit") || token.includes("too many")) return "邮件发送过于频繁，请稍后再试；若已收到邮件，可直接使用其中的验证码或链接。";
  if (token.includes("profile_required")) return "请先完成星球身份绑定。";
  if (token.includes("not_authenticated") || token.includes("jwt")) return "登录已过期，请重新登录。";
  if (token.includes("delete_unavailable")) return "该内容已不可用，或当前账号无权删除。";
  if (token.includes("row-level security") || (error && error.status === 403)) return "当前账号没有执行该操作的权限。";
  return message && !message.startsWith("HTTP ") ? message : "操作失败，请稍后再试。";
}

/* ---------------------------------------------------------------------------
 * 云端读取
 * ------------------------------------------------------------------------- */

const PRIVATE_MEDIA = "/storage/v1/object/authenticated/community-board-media/";
const protectedPath = path => /^posts\/[^/]+\/protected\/[^/]+$/.test(path);
const mediaBucket = path => protectedPath(path) ? "community-board-media" : "community-media";
const isProtectedMedia = url => typeof url === "string" && url.startsWith(CLOUD_URL + PRIVATE_MEDIA);
function publicMediaUrl(path) {
  const marker = protectedPath(path) ? PRIVATE_MEDIA : PUBLIC_MEDIA_MARKER;
  return CLOUD_URL + marker + String(path).split("/").map(encodeURIComponent).join("/");
}

function mediaPathFromUrl(url) {
  const text = String(url || "");
  const marker = isProtectedMedia(text) ? PRIVATE_MEDIA : PUBLIC_MEDIA_MARKER;
  const index = text.indexOf(marker);
  if (index < 0) return "";
  try { return decodeURIComponent(text.slice(index + marker.length)); } catch { return ""; }
}

async function openPrivateImage(src, signal) {
  if (!isProtectedMedia(src) || !protectedPath(mediaPathFromUrl(src))) throw new Error("invalid image");
  await ensureFreshAuth();
  const owner = authSession?.user?.id;
  if (!owner || signal.aborted) throw new Error("signed out");
  const requestImage = () => fetch(src, {signal, cache:"no-store", redirect:"error",
    headers: {apikey:CLOUD_KEY, Authorization:"Bearer " + authSession.access_token}});
  let response = await requestImage();
  if (response.status === 401 && authSession?.refresh_token && await refreshAuth() && owner === authSession?.user?.id) response = await requestImage();
  if (!response.ok) throw new Error("private image unavailable");
  const blob = await response.blob();
  if (owner !== authSession?.user?.id || blob.size > 5242880 || !/^image\/(?:jpeg|webp|png|gif|avif)$/i.test(blob.type)) throw new Error("invalid media");
  return blob;
}

function profileIdOf(profile) {
  return (profile && (profile.id || profile.uid)) || "";
}

async function loadBoards(force) {
  if (!force && boardCache.rows.length && Date.now() - boardCache.at < 10 * 60 * 1000) return boardCache.rows;
  const rows = await api("/rest/v1/community_boards?select=id,slug,name,description,color,sort_order&status=eq.open&order=sort_order.asc");
  boardCache = { rows: Array.isArray(rows) ? rows : [], at: Date.now() };
  return boardCache.rows;
}

async function boardIdBySlug(slug) {
  const rows = await loadBoards(false);
  const found = rows.find(board => board.slug === slug);
  return found ? found.id : "";
}

const postQuery = "/rest/v1/community_posts?select=id,board_id,author_id,title,body,pinned,board_pinned,featured,like_count,comment_count,bookmark_count,created_at,edited_at";
const postFilters = recentFilter;

function isMissingPostFrame(error) {
  return ["42703", "PGRST204"].includes(error?.code) && String(error.message).includes("author_frame_id");
}

async function loadPosts(filters = postFilters) {
  try {
    return await api(postQuery + ",author_frame_id" + filters);
  } catch (error) {
    if (!isMissingPostFrame(error)) throw error;
    return api(postQuery + filters);
  }
}

async function readPlanetStats() {
  const stats = await api("/rest/v1/rpc/community_planet_stats", {method:"POST", body:{}});
  const boardMembers = {}, boardCounts = {};
  for (const board of BOARDS) {
    const info = stats?.boards?.[board.id];
    boardMembers[board.id] = Number(info?.people) || 0;
    boardCounts[board.id] = Number(info?.posts) || 0;
  }
  return {memberCount:Number(stats?.members)||0, boardMembers, boardCounts, postTotal:Number(stats?.posts)||0};
}

function asComment(row) {
  return {
    id:row.id, postId:row.post_id, author:makePerson(row.author_id, row.nickname || "鲸梦用户", row.avatar_path, row.author_frame_id),
    body:row.body, createdAt:Date.parse(row.created_at), parentId:row.parent_comment_id || null,
    parentName:row.parent_nickname || "", likeCount:Number(row.like_count)||0, liked:!!row.liked,
  };
}
async function commentPage(ids, detail=false, offset=0, focus=null) {
  if (!ids.length) return [];
  const rows = await api("/rest/v1/rpc/community_comment_page", {method:"POST",
    body:{p_post_ids:ids,p_detail:detail,p_offset:offset,p_focus:focus}});
  return rows || [];
}
async function loadHighlights(ids) {
  const previews = new Map(), pages = [];
  for (let i = 0; i < ids.length; i+=100) pages.push(commentPage(ids.slice(i,i+100)));
  for (const row of (await Promise.all(pages)).flat()) {
    if (!previews.has(row.post_id)) previews.set(row.post_id,[]);
    previews.get(row.post_id).push(asComment(row));
  }
  return previews;
}

async function loadCommunity(profile, focusId = null) {
  const [boards, posts, bookmarks, totals, totalComments, myCommentCount] = await Promise.all([
    loadBoards(true),
    loadPosts(),
    api("/rest/v1/community_bookmarks?select=post_id,created_at&order=created_at.desc&limit=1000"),
    readPlanetStats(),
    apiCount("/rest/v1/community_comments?select=id&status=eq.published"),
    apiCount("/rest/v1/community_comments?select=id&status=eq.published&author_id=eq." + encodeURIComponent(profileIdOf(profile))),
  ]);

  const recent = Array.isArray(posts) ? posts : [];
  const first = totals.postTotal > recent.length ? cursorAfter(recent, RECENT_COUNT) : null;
  const directory = {boards, bookmarks:bookmarks || [], first};
  const pages = {all:first, saved:directory.bookmarks.length>RECENT_COUNT ? RECENT_COUNT : null};
  const extras = await Promise.all([
    first ? scopeHighlights(loadPosts) : [],
    focusId && !recent.some(p=>p.id===focusId) ? loadPosts("&status=eq.published&id=eq."+encodeURIComponent(focusId)) : [],
    savedWindow(loadPosts,directory.bookmarks,0,recent),
  ]);
  const mapped = await hydratePosts(missingRows([recent,...extras]), directory);
  return {
    posts: mapped, ...totals, directory, pages,
    totalComments: totalComments || 0,
    myCommentCount: myCommentCount || 0,
  };
}

async function hydratePosts(postRows, {boards, bookmarks}) {
  if (!postRows.length) return [];
  const mediaQueries = [], personQueries = [], likeQueries = [];
  const authors = [...new Set(postRows.map(row=>row.author_id).filter(Boolean))];
  for (let i = 0; i < postRows.length; i += 100) {
    const ids = postRows.slice(i, i + 100).map(row => encodeURIComponent(row.id)).join(",");
    mediaQueries.push(api("/rest/v1/community_post_media?select=post_id,storage_path,sort_order&post_id=in.(" + ids + ")&order=sort_order.asc&limit=900"));
    likeQueries.push(api("/rest/v1/community_reactions?select=target_id&reaction_type=eq.like&target_type=eq.post&target_id=in.("+ids+")"));
    if (i < authors.length) personQueries.push(api("/rest/v1/community_profiles?select=id,nickname,avatar_path&id=in.(" + authors.slice(i,i+100).map(encodeURIComponent).join(",") + ")"));
  }
  const [media, profiles, reactions, highlights] = await Promise.all([
    Promise.all(mediaQueries).then(rows=>rows.flat()), Promise.all(personQueries).then(rows=>rows.flat()),
    Promise.all(likeQueries).then(rows=>rows.flat()), loadHighlights(postRows.filter(row=>row.comment_count>0).map(row=>row.id)).catch(()=>new Map()),
  ]);

  const slugByBoard = new Map();
  (boards || []).forEach(board => slugByBoard.set(board.id, board.slug));

  const personById = new Map();
  (profiles || []).forEach(item => personById.set(item.id, makePerson(item.id, item.nickname, item.avatar_path)));
  const personOf = id => personById.get(id) || makePerson("unknown", "鲸梦用户");

  const mediaByPost = new Map();
  (media || []).forEach(row => {
    const list = mediaByPost.get(row.post_id) || [];
    list.push(row);
    mediaByPost.set(row.post_id, list);
  });

  const likedIds = new Set((reactions || []).map(row => row.target_id));
  const savedIds = new Map((bookmarks || []).map(row => [row.post_id, Date.parse(row.created_at) || 0]));

  const mapped = postRows.map(row => ({
    id: row.id,
    boardId: slugByBoard.get(row.board_id) || "whale-talk",
    author: withPostFrame(personOf(row.author_id), row.author_frame_id),
    title: row.title,
    body: row.body,
    images: (mediaByPost.get(row.id) || [])
      .slice()
      .sort((a, b) => a.sort_order - b.sort_order)
      .map(item => publicMediaUrl(item.storage_path)),
    createdAt: Date.parse(row.created_at),
    editedAt: row.edited_at ? Date.parse(row.edited_at) : 0,
    liked: likedIds.has(row.id),
    saved: savedIds.has(row.id),
    savedAt: savedIds.get(row.id) || 0,
    likeCount: Math.max(Number(row.like_count) || 0, Number(likedIds.has(row.id))),
    saveCount: Math.max(Number(row.bookmark_count) || 0, Number(savedIds.has(row.id))),
    commentCount: row.comment_count || 0,
    topComments: highlights.get(row.id) || [],
    comments: [],
    commentOffset:0,
    commentsLoaded: false,
    commentsLoading: false,
    pinned: Boolean(row.pinned),
    boardPinned: Boolean(row.board_pinned),
    featured: Boolean(row.featured),
    revisions: [],
  }));

  return mapped;
}

async function loadPostComments(postId, offset = 0, focus = null) {
  const rows = await commentPage([postId],true,offset,focus);
  return {comments:rows.map(asComment),commentOffset:Number(rows[0]?.page_start) || 0};
}

/* ---------------------------------------------------------------------------
 * 云端写入
 * ------------------------------------------------------------------------- */

function dataUrlToBlob(dataUrl) {
  const text = String(dataUrl || "");
  const comma = text.indexOf(",");
  if (comma < 0) throw new CloudError("invalid_image", 0, "invalid_image");
  const head = text.slice(0, comma);
  const body = text.slice(comma + 1);
  const mimeMatch = /data:([^;]+)/.exec(head);
  const mime = (mimeMatch && mimeMatch[1]) || "image/webp";
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: mime });
}

async function uploadImage(dataUrl, folder = "posts") {
  await ensureFreshAuth();
  if (!authSession || !authSession.user || !authSession.user.id) {
    throw new CloudError("not_authenticated", 401, "not_authenticated");
  }
  const blob = dataUrl instanceof Blob ? dataUrl : dataUrlToBlob(dataUrl);
  const extension = (blob.type.split("/")[1] || "webp").replace(/[^a-z0-9]/gi, "") || "webp";
  const prefix = folder + "/" + authSession.user.id + (folder === "posts" ? "/protected/" : "/");
  const path = prefix + makeId("image") + "." + extension;
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const response = await request(CLOUD_URL + "/storage/v1/object/" + mediaBucket(path) + "/" + encoded, {
    method: "POST",
    headers: {
      apikey: CLOUD_KEY,
      Authorization: "Bearer " + authSession.access_token,
      "Content-Type": blob.type || "image/webp",
      "x-upsert": folder === "posts" ? "false" : "true",
    },
    body: blob,
  }, 20000);
  if (!response.ok) {
    const text = await response.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch (error) {
      data = { message: text };
    }
    throw cloudError(response.status, data);
  }
  return { path, mime: blob.type || "image/webp", size: blob.size };
}

async function updateCloudProfile(session, draft) {
  const nickname = draft.nickname.trim();
  const nickLength = Array.from(nickname).length;
  if (nickLength < 2 || nickLength > 16) throw new CloudError("invalid_nickname", 0, "invalid_nickname");
  const auth = await ensureFreshAuth();
  if (auth?.user?.id !== session.authUid) throw new CloudError("not_authenticated", 401, "not_authenticated");
  const avatarPath = draft.preview ? (await uploadImage(draft.preview, "avatars")).path : draft.avatarPath;
  const rows = await api("/rest/v1/community_profiles?id=eq." + encodeURIComponent(session.uid) + "&auth_user_id=eq." + encodeURIComponent(session.authUid), {
    method: "PATCH",
    prefer: "return=representation",
    body: { nickname, avatar_path: readAvatarPath(avatarPath) || null },
  });
  if (!rows?.[0]?.id) throw new CloudError("profile_not_saved", 0, "profile_not_saved");
  return profileToSession(rows[0]);
}

async function prepareImages(images = [], onProgress) {
  if (images.length > MAX_IMAGES) throw new CloudError("最多上传 9 张图片。", 0, "media_count");
  const entries = [];
  const isNew = src => src instanceof Blob || /^data:/i.test(src);
  const total = images.filter(isNew).length;
  let sent = 0;
  try {
    for (const src of images) {
      if (isNew(src)) {
        onProgress?.(++sent, total);
        entries.push({ ...await uploadImage(src), uploaded: true });
      } else {
        const path = mediaPathFromUrl(src);
        if (!path) throw new CloudError("有图片无法识别，请重新添加。", 0, "invalid_image");
        entries.push({ path, mime: null, size: null });
      }
    }
    return entries;
  } catch (failure) {
    await deleteStorage(entries.filter(item => item.uploaded).map(item => item.path));
    throw failure;
  }
}

// 设置页「个人资料」使用：不依赖星球视图是否打开。
async function loadCommunityProfileForSettings() {
  try {
    if (!readAuth()) return null;
    const auth = await restoreAuth();
    if (!auth) return null;
    const profile = await fetchProfile();
    return profile ? profileToSession(profile) : null;
  } catch {
    return null;
  }
}

async function saveCommunityProfileForSettings(draft) {
  if (!readAuth()) throw new CloudError("not_authenticated", 401, "not_authenticated");
  const auth = await restoreAuth();
  if (!auth) throw new CloudError("not_authenticated", 401, "not_authenticated");
  const profile = await fetchProfile();
  if (!profile) throw new CloudError("not_authenticated", 401, "not_authenticated");
  const updated = await updateCloudProfile(profileToSession(profile), draft);
  // 先清掉本地待同步标记，再广播身份，避免广播触发重复的本地补推。
  try {
    const store = window.__WD_PROFILE__?.store;
    if (store?.readProfile && store?.commit) {
      store.commit({ ...store.readProfile(), displayName: (updated.nickname || "").trim(), avatar: "", identityDirty: false });
    }
  } catch {
  }
  try {
    const nickname = (updated.nickname || "").trim();
    if (nickname) {
      const identity = { nickname, avatarUrl: updated.avatarPath ? publicMediaUrl(updated.avatarPath) : "" };
      window.__WD_COMMUNITY_IDENTITY__ = identity;
      writeJson(IDENTITY_KEY, identity);
      window.dispatchEvent(new Event("wd-community-identity-change"));
    }
  } catch {
    /* 身份缓存不可写时忽略，云端资料已保存 */
  }
  return updated;
}

let dirtySyncPromise = null;
// 本地先保存的昵称/头像：登录星球后补推到云端（本地优先，登录后自动同步）。
async function syncDirtyLocalProfile() {
  if (dirtySyncPromise) return dirtySyncPromise;
  dirtySyncPromise = (async () => {
    try {
      const store = window.__WD_PROFILE__?.store;
      const local = store?.readProfile?.();
      if (!local || local.identityDirty !== true) return null;
      const nickname = String(local.displayName || "").trim();
      const length = Array.from(nickname).length;
      if (length < 2 || length > 16) return null;
      const auth = await restoreAuth();
      if (!auth) return null;
      const profile = await fetchProfile();
      if (!profile) return null;
      const preview = /^data:image\//i.test(local.avatar || "") ? local.avatar : "";
      const updated = await updateCloudProfile(profileToSession(profile), { nickname, preview });
      try {
        store.commit({ ...store.readProfile(), displayName: (updated.nickname || nickname).trim(), avatar: "", identityDirty: false });
      } catch {
      }
      try {
        const nextNickname = (updated.nickname || nickname).trim();
        const identity = { nickname: nextNickname, avatarUrl: updated.avatarPath ? publicMediaUrl(updated.avatarPath) : "" };
        window.__WD_COMMUNITY_IDENTITY__ = identity;
        writeJson(IDENTITY_KEY, identity);
        window.dispatchEvent(new Event("wd-community-identity-change"));
      } catch {
      }
      return updated;
    } catch {
      return null;
    } finally {
      dirtySyncPromise = null;
    }
  })();
  return dirtySyncPromise;
}

async function deleteStorage(paths) {
  if (!paths.length || !authSession) return;
  const groups = new Map();
  for (const path of paths) {
    const bucket = mediaBucket(path);
    if (!groups.has(bucket)) groups.set(bucket, []);
    groups.get(bucket).push(path);
  }
  await Promise.all([...groups].map(async ([bucket, prefixes]) => {
    try {
      await request(CLOUD_URL + "/storage/v1/object/" + bucket, {
        method: "DELETE",
        headers: {apikey: CLOUD_KEY, Authorization: "Bearer " + authSession.access_token, "Content-Type": "application/json"},
        body: JSON.stringify({prefixes}),
      }, 8000);
    } catch { /* Best effort after rollback or a successful edit. */ }
  }));
}

const { cloudCreatePost } = createPostWriter({
  api, deleteStorage, isMissingPostFrame, currentThemeFrame, profileIdOf, prepareImages, boardIdBySlug, cloudDeletePost,
});

async function softDeleteContent(table, id, extraFilter = "") {
  const rows = await api("/rest/v1/" + table + "?select=id,status&id=eq." + encodeURIComponent(id) + "&status=eq.published" + extraFilter, {
    method: "PATCH",
    prefer: "return=representation",
    body: { status: "deleted" },
  });
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0].id !== id || rows[0].status !== "deleted") {
    throw new CloudError("delete_unavailable", 404, "delete_unavailable");
  }
}

async function cloudDeletePost(postId) {
  await softDeleteContent("community_posts", postId);
}

async function cloudSetPostPinned(postId, pinned, boardOnly) {
  const key = boardOnly ? "board_pinned" : "pinned";
  const rows = await api("/rest/v1/community_posts?select=id,"+key+"&id=eq." + encodeURIComponent(postId) + "&status=eq.published", {
    method:"PATCH", prefer:"return=representation", body:{[key]:Boolean(pinned)},
  });
  if (rows?.length !== 1 || rows[0].id !== postId || rows[0][key] !== Boolean(pinned)) {
    throw new CloudError("recommendation_unavailable", 403, "recommendation_unavailable");
  }
  return rows[0][key];
}

async function cloudAddComment(profile, postId, body, parentId) {
  const fields = {post_id:postId, author_id:profileIdOf(profile), parent_comment_id:parentId || null, body};
  const write = snapshot => api("/rest/v1/community_comments?select=id,post_id,created_at,body,parent_comment_id" + (snapshot ? ",author_frame_id" : ""), {
    method:"POST", prefer:"return=representation",
    body:snapshot ? {...fields,author_frame_id:currentThemeFrame() || null} : fields,
  });
  let rows;
  try { rows = await write(true); }
  catch(failure) {
    if (!isMissingPostFrame(failure)) throw failure;
    rows = await write(false);
  }
  if (!rows?.[0]?.id) throw new CloudError("comment_unavailable", 409, "comment_unavailable");
  return rows[0];
}

async function cloudRemoveComment(postId, commentId) {
  await softDeleteContent("community_comments", commentId, "&post_id=eq." + encodeURIComponent(postId));
}

function canDeleteContent(session, authorId) {
  return session.uid === authorId || (
    session.status === "active" && ["community_admin", "super_admin"].includes(session.role)
  );
}

function canManageRecommendations(session) {
  return Boolean(session?.status === "active" && ["community_admin", "super_admin"].includes(session.role));
}

async function setPostLike(profile, postId, liked, type = "post") {
  if (liked) {
    await api("/rest/v1/community_reactions?profile_id=eq." + encodeURIComponent(profileIdOf(profile)) + "&target_type=eq." + type + "&target_id=eq." + encodeURIComponent(postId) + "&reaction_type=eq.like", {
      method: "DELETE",
      prefer: "return=minimal",
    });
    return;
  }
  await api("/rest/v1/community_reactions", {
    method: "POST",
    prefer: "resolution=ignore-duplicates,return=minimal",
    body: {
      profile_id: profileIdOf(profile),
      target_type: type,
      target_id: postId,
      reaction_type: "like",
    },
  });
}

async function setPostBookmark(profile, postId, saved) {
  if (saved) {
    await api("/rest/v1/community_bookmarks?profile_id=eq." + encodeURIComponent(profileIdOf(profile)) + "&post_id=eq." + encodeURIComponent(postId), {
      method: "DELETE",
      prefer: "return=minimal",
    });
    return;
  }
  await api("/rest/v1/community_bookmarks", {
    method: "POST",
    prefer: "resolution=ignore-duplicates,return=minimal",
    body: { profile_id: profileIdOf(profile), post_id: postId },
  });
}

async function cloudReportPost(profile, postId) {
  await api("/rest/v1/community_reports", {
    method: "POST",
    prefer: "return=minimal",
    body: {
      reporter_id: profileIdOf(profile),
      target_type: "post",
      target_id: postId,
      reason: "other",
      detail: "来自客户端的举报",
    },
  });
}

export function installCommunity(ctx, React, options = {}) {
  if (!ctx || typeof ctx.get !== "function" || !React || typeof React.createElement !== "function") {
    return { dispose() {} };
  }
  if (globalThis.__DSH_LIVESHARE_VIEWER__) return {dispose() {}};
  const slots = ctx.get("slots");
  if (!slots || typeof slots.inject !== "function") return { dispose() {} };

  const h = React.createElement;
  const Fragment = React.Fragment;
  const { useEffect, useLayoutEffect, useMemo, useRef, useState } = React;
  const languageOption = options.language;
  const language = typeof languageOption === "function" ? languageOption : () => languageOption || "zh";
  const local = (zh, en) => language() === "en" ? en : zh;

  const bridge = createLiveShareBridge({
    ctx, api, cloudUrl: CLOUD_URL,
    authId: () => authSession?.user?.id && authSession.user.id === readAuth()?.user?.id ? authSession.user.id : null,
  });
  shareBridges.add(bridge);
  const ShareHub = createShareHub({React, Icon, bridge, local, Switch:options.ui?.Switch});
  const releaseShareHint = installShareNetworkHint(document,local);

  function StepBar({ labels, current, label }) {
    return h("ol", { className: "wd-cm-steps", "aria-label": label }, labels.map((item, index) => {
      const stepState = index < current ? "done" : index === current ? "current" : "todo";
      return h("li", {
        key: item,
        className: "wd-cm-step",
        "data-state": stepState,
        "aria-current": stepState === "current" ? "step" : undefined,
      },
        h("span", { className: "wd-cm-step-index", "aria-hidden": "true" }, index < current ? "\u2713" : String(index + 1)),
        h("span", null, item)
      );
    }));
  }

  class CommunityBoundary extends React.Component {
    constructor(props) {
      super(props);
      this.state = { failed: false, generation: 0 };
      this.retry = this.retry.bind(this);
    }
    static getDerivedStateFromError() {
      return { failed: true };
    }
    componentDidCatch(error) {
      try {
        console.error("[whale-dream] community view failed:", error);
      } catch {
      }
    }
    retry() {
      this.setState(previous => ({ failed: false, generation: previous.generation + 1 }));
    }
    render() {
      if (this.state.failed) {
        return h("div", { className: "wd-planet-view wd-cm-view", "data-wd-community-view": "" },
          h("div", { className: "wd-cm-offline", role: "alert" },
            h("span", { className: "wd-cm-offline-mark" }, h(Icon, { name: "globe", size: 26 })),
            h("h1", null, local("\u661F\u7403\u754C\u9762\u9047\u5230\u95EE\u9898", "Planet hit a problem")),
            h("p", null, local("\u5F53\u524D\u9875\u9762\u5DF2\u6682\u505C\uFF0C\u5176\u4ED6\u4F1A\u8BDD\u4E0E\u8BBE\u7F6E\u4E0D\u53D7\u5F71\u54CD\u3002", "This view paused; other conversations and settings are unaffected.")),
            h("div", { className: "wd-cm-offline-actions" },
              h("button", { type: "button", className: "wd-cm-btn wd-cm-btn-primary", onClick: this.retry },
                h(Icon, { name: "spark", size: 14 }),
                local("\u91CD\u65B0\u52A0\u8F7D\u661F\u7403", "Reload Planet")
              )
            )
          )
        );
      }
      return h(Fragment, { key: this.state.generation }, this.props.children);
    }
  }

  class RecoveryBoundary extends React.Component {
    constructor(props) {
      super(props);
      this.state = { failed: false };
    }
    static getDerivedStateFromError() {
      return { failed: true };
    }
    componentDidCatch(error) {
      try {
        console.error("[whale-dream] recovery dialog failed:", error);
      } catch {
      }
    }
    render() {
      if (!this.state.failed) return this.props.children;
      return h("div", { className: "wd-cm-modal wd-cm-recovery-modal", role: "dialog", "aria-modal": "true" },
        h("div", { className: "wd-cm-modal-card wd-cm-password-card" },
          h("div", { className: "wd-cm-modal-head" },
            h("div", null,
              h("h2", null, local("\u627E\u56DE\u5BC6\u7801\u6682\u4E0D\u53EF\u7528", "Reset is unavailable")),
              h("p", null, local("\u5F39\u7A97\u9047\u5230\u95EE\u9898\uFF0C\u8BF7\u5173\u95ED\u540E\u91CD\u8BD5\u3002", "The reset dialog hit a problem. Close it and try again."))
            ),
            h("button", { type: "button", className: "wd-cm-close", onClick: this.props.onClose, "aria-label": local("\u5173\u95ED", "Close") }, h(Icon, { name: "close", size: 16 }))
          ),
          h("div", { className: "wd-cm-modal-body" },
            h("button", { type: "button", className: "wd-cm-btn wd-cm-btn-primary", onClick: this.props.onClose }, local("\u5173\u95ED", "Close"))
          )
        )
      );
    }
  }

  const ICON_PATHS = {
    bell:"M18 9a6 6 0 1 0-12 0c0 5-2 6-2 8h16c0-2-2-3-2-8M10 20a2.2 2.2 0 0 0 4 0M12 2v1",
    home: "m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm6 12v-9h6v9",
    heart: "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 1 0-7.8 7.8L12 21.2l8.8-8.8a5.5 5.5 0 0 0 0-7.8Z",
    comment: "M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8Z",
    bookmark: "M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2Z",
    plus: "M12 5v14M5 12h14",
    chevronRight: "m9 6 6 6-6 6",
    chevronDown: "m6 9 6 6 6-6",
    arrowLeft: "m15 18-6-6 6-6",
    close: "M18 6 6 18M6 6l12 12",
    more: "M5 12h.01M12 12h.01M19 12h.01",
    logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
    flag: "M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1ZM4 22v-7",
    user: "M20 21a8 8 0 0 0-16 0M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z",
    mail: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm18 6-10 7L2 10",
    lock: "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5zM12 15v3",
    ticket: "M2 9a3 3 0 0 1 0 6v3a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-3a3 3 0 0 1 0-6V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2ZM13 5v2m0 4v2m0 4v2",
    spark: "M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8",
    image: "M5 4h14a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 5 4Zm3.5 4a1.2 1.2 0 1 0 .1 2.4 1.2 1.2 0 0 0-.1-2.4ZM4.5 17l4.5-4 3 2 4-5 3.5 5",
    check: "m5 13 4 4L19 7",
    grid: "M4 4h6v6H4ZM14 4h6v6h-6ZM4 14h6v6H4ZM14 14h6v6h-6Z",
    compass: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM15.5 8.5l-2 5-5 2 2-5Z",
    search: "M10.5 18a7.5 7.5 0 1 1 .01 0M16 16l5 5",
    star: "m12 2 3 6.5 7 1-5 4.9 1.1 7-6.1-3.2-6.1 3.2 1.1-7-5-4.9 7-1Z",
    trend: "m2 17 7-7 5 5 8-9m-7 0h7v7",
    link: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",
    next: "M4 12h16m-7-7 7 7-7 7",
    refresh: "M21 10a9 9 0 1 0-1 7M21 4v6h-6",
    clock: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
    edit: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z",
    trash: "M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15M10 11v6M14 11v6",
    send: "m22 2-7 20-4-9-9-4ZM22 2 11 13",
    globe: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3c2.5 3 3.8 6.1 3.8 9S14.5 18 12 21c-2.5-3-3.8-6.1-3.8-9S9.5 6 12 3Z",
    eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
    eyeOff: "M3 3l18 18M10.6 5.1A10.9 10.9 0 0 1 12 5c6.5 0 10 7 10 7a17.8 17.8 0 0 1-3.2 4.1M6.5 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7a10.7 10.7 0 0 0 4.5-1M9.9 9.9a3 3 0 0 0 4.2 4.2",
  };

  const nativeIcons = {
    close:options.ui?.IconCloseOutlineRegular, plus:options.ui?.IconPlusOutlineRegular,
    search:options.ui?.IconSearchOutlineRegular,
    arrowLeft:options.ui?.IconChevronLeftOutlineRegular,chevronRight:options.ui?.IconChevronRightOutlineRegular,
  };
  function Icon({ name, size = 16, fill = false, className = "" }) {
    const Native=nativeIcons[name];
    if (Native) return <Native size={size} className={"wd-cm-icon "+className}/>;
    return (
      <svg
        className={"wd-cm-icon" + (className ? " " + className : "")}
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill={fill ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d={ICON_PATHS[name] || ICON_PATHS.spark} />
      </svg>
    );
  }

  function excerpt(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  function WhaleMark({ large = false }) {
    const image = useRef(null);
    useLayoutEffect(() => {
      const element = image.current;
      const root = element?.closest(".wd-cm-view");
      if (!root) return;
      const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
      const update = () => {
        const tone = root.dataset.wdTone;
        if (!tone) return;
        const playback = motion?.matches ? "still" : "animated";
        if (element.dataset.tone === tone && element.dataset.playback === playback) return;
        element.dataset.tone = tone;
        element.dataset.playback = playback;
        element.src = markPlayback(tone === "light" ? lightMark : darkMark, motion?.matches);
      };
      update();
      const observer = new MutationObserver(update);
      observer.observe(root, { attributeFilter:["data-wd-tone"] });
      motion?.addEventListener?.("change", update);
      return () => {
        observer.disconnect();
        motion?.removeEventListener?.("change", update);
      };
    }, []);
    return (
      <span className={"wd-cm-mark" + (large ? " is-large" : "")} aria-hidden="true">
        <img ref={image} className="wd-cm-mark-img" alt="" draggable={false} />
      </span>
    );
  }

  function Avatar({ person, size = 34, preview }) {
    const source = preview || (person.avatarPath ? publicMediaUrl(person.avatarPath) : "");
    const [failed, setFailed] = useState("");
    const frame = person.frameId;
    const photo = source && source !== failed;
    return (
      <span
        className={"wd-cm-avatar" + (frame ? " is-framed" : "")}
        style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * (frame ? 0.25 : 0.38))), "--wd-cm-avatar-color": person.color }}
        aria-hidden="true"
      >
        <span className="wd-cm-avatar-picture">
          {photo ? <img src={source} alt="" decoding="async" onError={() => setFailed(source)} /> : avatarText(person.nickname)}
        </span>
        {frame ? <img className="wd-cm-avatar-frame" src={profileAsset(frame, "frame-still.png")} alt="" decoding="async" /> : null}
      </span>
    );
  }

  function BoardGlyph({ board, size = 28 }) {
    const i = Math.max(0, BOARDS.findIndex(item => item.id === board.id));
    return <span className="wd-sky-world" aria-hidden="true" style={{
      "--wd-orb-size": size + "px", backgroundPosition: (i % 4) * 100 / 3 + "% " + Math.floor(i / 4) * 100 + "%",
    }} />;
  }

  function Chip({ board }) {
    return (
      <span
        className="wd-cm-chip"
        style={{ color: board.color, borderColor: board.color + "3d", background: board.color + "14" }}
      >
        <span className="wd-cm-chip-dot" style={{ background: board.color }} />
        {board.name}
      </span>
    );
  }

  const rememberedEmailKey = "dsh-whale-dream:planet:remembered-email:v1";

  const LATTICE_PATTERNS = {
    arrow: { 3: { cells: [1, 2, 3, 0, 1, 2, 1, 2, 3], loop: 7.2, scale: 1 } },
    dots: { 3: { cells: [0, 1, 2, 0, 1, 2, 0, 1, 2], loop: 3, scale: 2.4 } },
    ripple: { 3: { cells: [2, 1, 2, 1, 0, 1, 2, 1, 2], loop: 4.8, scale: 1.5 } },
    spiral: { 3: { cells: [0, 1, 2, 7, 8, 3, 6, 5, 4], loop: 9, scale: 1.2, lit: 0.35 } },
    orbit: {
      3: { cells: [0, 1, 2, 7, null, 3, 6, 5, 4], loop: 8, scale: 1.2 },
      4: { cells: [0, 1, 2, 3, 11, null, null, 4, 10, null, null, 5, 9, 8, 7, 6], loop: 6, scale: 1.2, lit: 0.45 },
    },
    snake: {
      3: { cells: [0, 1, 2, 5, 4, 3, 6, 7, 8], loop: 9, scale: 1, lit: 0.35 },
      4: { cells: [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12], loop: 16, scale: 1, lit: 0.25 },
    },
    sweep: { 4: { cells: [0, 1, 2, 3, 1, 2, 3, 4, 2, 3, 4, 5, 3, 4, 5, 6], loop: 5, scale: 1, lit: 0.45 } },
    spin: { 4: { cells: [0, 0, 1, 1, 0, 0, 1, 1, 3, 3, 2, 2, 3, 3, 2, 2], loop: 4, scale: 1.6, lit: 0.35 } },
    rain: { 4: { cells: [0, 2, 1, 3, 1, 3, 2, 4, 2, 4, 3, 5, 3, 5, 4, 6], loop: 4, scale: 1.2, lit: 0.35 } },
    pulse: { 4: { cells: [2, 1, 1, 2, 1, 0, 0, 1, 1, 0, 0, 1, 2, 1, 1, 2], loop: 2.4, scale: 2.5, lit: 0.45 } },
  };
  const LATTICE_DEFAULT_PATTERN = { 3: "orbit", 4: "sweep" };
  const LATTICE_MARKS = {
    3: { done: [2, 3, 5, 7], error: [0, 2, 4, 6, 8] },
    4: { done: [7, 8, 10, 13], error: [0, 3, 5, 6, 9, 10, 12, 15] },
  };

  function latticePattern(pattern, grid) {
    if (typeof pattern === "string") {
      const named = LATTICE_PATTERNS[pattern];
      return (named && named[grid]) || LATTICE_PATTERNS[LATTICE_DEFAULT_PATTERN[grid]][grid];
    }
    const cells = Array.from({ length: grid * grid }, (_, index) => pattern.cells[index] ?? null);
    const max = Math.max(0, ...cells.filter(value => value != null));
    return { cells, loop: pattern.loop ?? max + 4.2, scale: pattern.scale ?? 1, lit: pattern.lit ?? 0.62 };
  }

  function latticeClock(ds) {
    return ds < 600 ? `${(ds / 10).toFixed(1)}s` : `${Math.floor(ds / 600)}m ${((ds % 600) / 10).toFixed(1)}s`;
  }

  function latticeSpoken(ds) {
    return ds < 600
      ? `${(ds / 10).toFixed(1)} seconds`
      : `${Math.floor(ds / 600)} minutes ${(ds % 600 / 10).toFixed(0)} seconds`;
  }

  function LatticeLoader({
    label = "Thinking",
    doneLabel = "Done in",
    errorLabel = "Failed after",
    status = "working",
    pattern = "orbit",
    grid = 3,
    shape = "round",
    color = "currentColor",
    doneColor = "#22c55e",
    errorColor = "#ef4444",
    cellSize = 6,
    gap = 2,
    fontSize = 14,
    step = 90,
    idleOpacity = 0.15,
    glow = false,
    glowColor = "",
    showTimer = true,
    elapsed,
    className = "",
    style,
  }) {
    const n = grid === 4 ? 4 : 3;
    const pat = latticePattern(pattern, n);
    const marks = LATTICE_MARKS[n];
    const d = step * pat.scale;
    const cycle = Math.round(pat.loop * d);
    const timerRef = useRef(null);
    const dsRef = useRef(0);
    const markRef = useRef("done");
    const mark = status === "working" ? markRef.current : status;
    markRef.current = mark;
    const [announce, setAnnounce] = useState(`${label}, in progress`);

    const paint = ds => {
      dsRef.current = ds;
      if (timerRef.current) timerRef.current.textContent = latticeClock(ds);
    };

    useLayoutEffect(() => {
      if (elapsed != null) {
        paint(Math.round(elapsed * 10));
        return undefined;
      }
      if (status !== "working") return undefined;
      const startedAt = performance.now();
      paint(0);
      const id = setInterval(() => paint(Math.floor((performance.now() - startedAt) / 100)), 100);
      return () => clearInterval(id);
    }, [status, elapsed]);

    useEffect(() => {
      if (status === "working") setAnnounce(`${label}, in progress`);
      else setAnnounce(`${status === "done" ? doneLabel : errorLabel}${showTimer ? " " + latticeSpoken(dsRef.current) : ""}`);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [status]);

    return (
      <span
        role="status"
        className={"lattice-loader" + (className ? " " + className : "")}
        data-status={status}
        data-shape={shape}
        data-glow={glow ? "" : undefined}
        style={{
          "--ll-n": n,
          "--ll-cell": cellSize + "px",
          "--ll-gap": gap + "px",
          "--ll-font": fontSize + "px",
          "--ll-color": color,
          "--ll-mark": status === "error" ? errorColor : doneColor,
          "--ll-idle": idleOpacity,
          "--ll-glow": glowColor || color,
          "--ll-mark-glow": glowColor || (status === "error" ? errorColor : doneColor),
          "--ll-cycle": cycle + "ms",
          ...style,
        }}
      >
        <span className="lattice-loader__grid" aria-hidden="true">
          <span className="lattice-loader__layer lattice-loader__run">
            {pat.cells.map((unit, index) => (
              <span
                key={index}
                className="lattice-loader__cell"
                data-hole={unit == null ? "" : undefined}
                data-lit={pat.lit && pat.lit !== 0.62 ? Math.round(pat.lit * 100) : undefined}
                style={unit == null ? undefined : { animationDelay: Math.round(unit * d) + "ms" }}
              />
            ))}
          </span>
          <span className="lattice-loader__layer lattice-loader__mark">
            {pat.cells.map((_, index) => (
              <span key={index} className="lattice-loader__cell" data-on={marks[mark].includes(index) ? "" : undefined} />
            ))}
          </span>
        </span>
        <span className="lattice-loader__label" aria-hidden="true">
          <span className="lattice-loader__text" data-active={status === "working" ? "" : undefined}>{label}</span>
          <span className="lattice-loader__text" data-active={status === "done" ? "" : undefined}>{doneLabel}</span>
          <span className="lattice-loader__text" data-active={status === "error" ? "" : undefined}>{errorLabel}</span>
        </span>
        {showTimer ? <span ref={timerRef} className="lattice-loader__timer" aria-hidden="true">0.0s</span> : null}
        <span className="lattice-loader__sr">{announce}</span>
      </span>
    );
  }

  function RecoveryDialog({ initialEmail, onClose }) {
    const [step, setStep] = useState("email");
    const [email, setEmail] = useState(initialEmail || "");
    const [code, setCode] = useState("");
    const [password, setPassword] = useState("");
    const [confirm, setConfirm] = useState("");
    const [visible, setVisible] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [cooldown, setCooldown] = useState(0);

    useEffect(() => {
      if (!cooldown) return;
      const timer = window.setInterval(() => setCooldown(value => value > 0 ? value - 1 : 0), 1000);
      return () => window.clearInterval(timer);
    }, [cooldown]);

    async function sendCode(event) {
      event?.preventDefault();
      if (busy || cooldown > 0) return;
      setError("");
      const address = email.trim().toLowerCase();
      if (!EMAIL_PATTERN.test(address)) {
        setError(local("请输入有效的邮箱地址。", "Enter a valid email address."));
        return;
      }
      setBusy(true);
      try {
        await requestPasswordReset(address);
        setEmail(address);
        setStep("code");
        setCooldown(60);
        setNotice(local(
          "重置邮件已发送到 " + address + "。请复制邮件里的重置链接粘贴到下方（不要先在浏览器打开）；若邮件含验证码也可直接输入。没收到请检查垃圾邮件，验证码 1 小时内有效。",
          "Reset email sent to " + address + ". Paste the reset link from the email below (don't open it first), or enter the code if present. Check spam if it doesn't arrive; the code is valid for 1 hour."
        ));
      } catch (err) {
        setError(friendlyError(err));
      } finally {
        setBusy(false);
      }
    }

    async function reset(event) {
      event.preventDefault();
      if (busy) return;
      setError("");
      const proof = parseRecoveryProof(code);
      if (!proof) {
        setError(local("请输入邮件验证码，或粘贴邮件里的重置链接。", "Enter the code from the email or paste the reset link."));
        return;
      }
      if (Array.from(password).length < 8) {
        setError(local("新密码至少需要 8 位。", "New password must be at least 8 characters."));
        return;
      }
      if (password !== confirm) {
        setError(local("两次输入的新密码不一致。", "New passwords do not match."));
        return;
      }
      setBusy(true);
      try {
        if (proof.kind === "code") await resetPasswordWithCode(email.trim().toLowerCase(), proof.value, password);
        else await resetPasswordWithLink(proof.value, password);
        setStep("done");
        setNotice(local("密码已更新，请回到登录页使用新密码登录。", "Password updated. Sign in with the new password."));
      } catch (err) {
        setError(friendlyError(err));
      } finally {
        setBusy(false);
      }
    }

    const heading = step === "email"
      ? local("输入注册邮箱，我们会发送重置邮件。", "Enter your email; we'll send a reset email.")
      : step === "code"
        ? local("粘贴邮件里的重置链接，或输入邮件验证码，再设置新密码。", "Paste the reset link from the email, or enter the email code, then set a new password.")
        : local("密码已重置。", "Password reset complete.");

    return (
      <div className="wd-cm-modal wd-cm-recovery-modal" role="dialog" aria-modal="true">
        <form className="wd-cm-modal-card wd-cm-password-card" onSubmit={event => {
          event.preventDefault();
          if (step === "code") reset(event);
          else if (step === "email") sendCode(event);
        }}>
          <div className="wd-cm-modal-head">
            <div>
              <h2>{local("找回星球密码", "Reset Planet password")}</h2>
              <p>{heading}</p>
            </div>
            <button type="button" className="wd-cm-close" onClick={onClose} aria-label={local("关闭", "Close")}>
              <Icon name="close" size={16} />
            </button>
          </div>
          <div className="wd-cm-modal-body">
            <StepBar
              labels={[local("邮箱", "Email"), local("验证码或链接", "Code or link"), local("完成", "Done")]}
              current={step === "email" ? 0 : step === "code" ? 1 : 2}
              label={local("找回密码步骤", "Reset steps")}
            />
            {step === "email" ? (
              <>
                <label className="wd-cm-field">
                  <span>{local("注册邮箱", "Account email")}</span>
                  <input
                    className="wd-cm-input"
                    type="email"
                    autoComplete="email"
                    value={email}
                    placeholder="you@example.com"
                    onChange={event => setEmail(event.target.value)}
                    disabled={busy}
                  />
                </label>
                <p className="wd-cm-hint">{local("邮件可能被归入垃圾箱；验证码 1 小时内有效。", "The email may land in spam; the code is valid for 1 hour.")}</p>
                <button type="button" className="wd-cm-link-btn" onClick={() => {
                  setError("");
                  setStep("code");
                  setNotice(local("请粘贴邮件里的重置链接（不要先在浏览器打开），或输入邮件验证码。", "Paste the reset link from the email (don't open it first), or enter the email code."));
                }}>
                  {local("已收到邮件？直接粘贴链接", "Already have the email? Paste the link")}
                </button>
              </>
            ) : null}
            {step === "code" ? (
              <>
                <p className="wd-cm-hint">{notice}</p>
                <label className="wd-cm-field">
                  <span>{local("验证码或重置链接", "Code or reset link")}</span>
                  <input
                    className={"wd-cm-input wd-cm-code-input" + (code.length > 12 ? " is-link" : "")}
                    autoComplete="one-time-code"
                    value={code}
                    placeholder={local("邮件验证码 / 粘贴链接", "Email code / paste link")}
                    spellCheck={false}
                    onChange={event => setCode(event.target.value)}
                    disabled={busy}
                  />
                </label>
                <label className="wd-cm-field">
                  <span>{local("新密码", "New password")}</span>
                  <input
                    className="wd-cm-input"
                    type={visible ? "text" : "password"}
                    autoComplete="new-password"
                    value={password}
                    placeholder={local("至少 8 位", "At least 8 characters")}
                    onChange={event => setPassword(event.target.value)}
                    disabled={busy}
                  />
                </label>
                <label className="wd-cm-field">
                  <span>{local("确认新密码", "Confirm new password")}</span>
                  <input
                    className="wd-cm-input"
                    type={visible ? "text" : "password"}
                    autoComplete="new-password"
                    value={confirm}
                    placeholder={local("再次输入", "Repeat password")}
                    onChange={event => setConfirm(event.target.value)}
                    disabled={busy}
                  />
                </label>
                <label className="wd-cm-gate-remember">
                  <input type="checkbox" checked={visible} onChange={event => setVisible(event.target.checked)} />
                  <span>{local("显示密码", "Show passwords")}</span>
                </label>
              </>
            ) : null}
            {step === "done" ? <p className="wd-cm-password-ok">{notice}</p> : null}
            {error ? <p className="wd-cm-error">{error}</p> : null}
          </div>
          <div className="wd-cm-modal-buttons">
            {step === "done" ? (
              <button type="button" className="wd-cm-btn wd-cm-btn-primary" onClick={onClose}>
                {local("返回登录", "Back to sign in")}
              </button>
            ) : (
              <>
                <button type="button" className="wd-cm-btn wd-cm-btn-soft" onClick={onClose} disabled={busy}>
                  {local("取消", "Cancel")}
                </button>
                {step === "code" ? (
                  <button type="button" className="wd-cm-btn wd-cm-btn-soft" onClick={sendCode} disabled={busy || cooldown > 0}>
                    {cooldown > 0
                      ? local("重新发送 (" + cooldown + "s)", "Resend (" + cooldown + "s)")
                      : local("重新发送", "Resend")}
                  </button>
                ) : null}
                <button type="submit" className="wd-cm-btn wd-cm-btn-primary" disabled={busy}>
                  {step === "code"
                    ? busy ? local("重置中…", "Resetting…") : local("重置密码", "Reset password")
                    : busy ? local("发送中…", "Sending…") : local("发送重置邮件", "Send reset email")}
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    );
  }

  function Gate({ onEnter, initialMode = "login", initialNotice = "" }) {
    const pending = readPending();
    const [rememberedEmail] = useState(() => {
      const saved = readJson(rememberedEmailKey);
      return typeof saved === "string" && EMAIL_PATTERN.test(saved) ? saved : "";
    });
    const [remember, setRemember] = useState(Boolean(rememberedEmail));
    const [mode, setMode] = useState(initialMode);
    const [signupStep, setSignupStep] = useState("form");
    const [signupCode, setSignupCode] = useState("");
    const [signupCooldown, setSignupCooldown] = useState(0);
    const [email, setEmail] = useState(() => initialMode === "login" ? rememberedEmail || pending?.email || "" : pending?.email || "");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [nickname, setNickname] = useState((pending && pending.nickname) || "");
    const [error, setError] = useState("");
    const [duplicateEmail, setDuplicateEmail] = useState("");
    const [notice, setNotice] = useState(initialNotice);
    const [busy, setBusy] = useState(false);
    const [recovering, setRecovering] = useState(false);
    const [online, setOnline] = useState(null);
    const [checking, setChecking] = useState(false);
    const setupMode = mode === "setup";
    const registerMode = mode === "register";

    useEffect(() => {
      let alive = true;
      (async () => {
        const reachable = await probeService();
        if (alive) setOnline(reachable);
      })();
      return () => { alive = false; };
    }, []);

    useEffect(() => {
      if (!signupCooldown) return;
      const timer = window.setInterval(() => setSignupCooldown(value => value > 0 ? value - 1 : 0), 1000);
      return () => window.clearInterval(timer);
    }, [signupCooldown]);

    function switchMode(next) {
      if (busy) return;
      setMode(next);
      setSignupStep("form");
      setSignupCode("");
      setShowPassword(false);
      setError("");
      setNotice("");
      setDuplicateEmail("");
    }

    function backToSignupForm() {
      if (busy) return;
      setSignupStep("form");
      setSignupCode("");
      setError("");
      setNotice("");
    }

    async function resendSignupCode() {
      if (busy || signupCooldown > 0) return;
      setError("");
      setBusy(true);
      try {
        await resendConfirmation(email.trim().toLowerCase());
        setSignupCooldown(60);
        setNotice(local("验证码已重新发送，请查收邮件（没收到请检查垃圾邮件）。", "Code resent. Check your inbox and spam folder."));
      } catch (failure) {
        setError(friendlyError(failure));
      } finally {
        setBusy(false);
      }
    }

    async function checkService() {
      setChecking(true);
      try {
        setOnline(await probeService());
      } finally {
        setChecking(false);
      }
    }

    async function leaveAccount() {
      setBusy(true);
      try {
        await signOut();
      } finally {
        setMode("login");
        setNickname("");
        setPassword("");
        setError("");
        setNotice(local("已退出当前账号，请重新登录。", "Signed out. Please sign in again."));
        setBusy(false);
      }
    }

    async function submit(event) {
      event.preventDefault();
      if (busy) return;
      setError("");
      const fields = new FormData(event.currentTarget);
      const address = String(fields.get("username") ?? email).trim().toLowerCase();
      const submittedPassword = String(fields.get("password") ?? password);
      const name = nickname.trim();
      const nameLength = Array.from(name).length;
      try {
        if (mode === "login") {
          if (!EMAIL_PATTERN.test(address)) {
            setError(local("请输入有效的邮箱地址。", "Enter a valid email address."));
            return;
          }
          if (!submittedPassword) {
            setError(local("请输入密码。", "Enter your password."));
            return;
          }
          setBusy(true);
          await signIn(address, submittedPassword);
          if (remember) {
            writeJson(rememberedEmailKey, address);
            const Credential = window.PasswordCredential;
            if (typeof Credential === "function" && navigator.credentials?.store) {
              try {
                void navigator.credentials.store(new Credential({ id: address, password: submittedPassword })).catch(() => {});
              } catch { /* Native credential storage is optional. */ }
            }
          }
          setPassword("");
          let profile = await fetchProfile();
          if (!profile) {
            const saved = readPending();
            if (saved && saved.email === address && saved.nickname) {
              try {
                profile = await registerProfile(saved.nickname);
                clearPending();
              } catch (failure) {
                setMode("setup");
                setNickname(saved.nickname || "");
                setNotice(local("登录成功，请填写昵称完成星球身份绑定。", "Signed in. Add a nickname to finish binding."));
                setError(friendlyError(failure));
                return;
              }
            }
          }
          if (!profile) {
            setMode("setup");
            setNotice(local("登录成功，请填写昵称完成星球身份绑定。", "Signed in. Add a nickname to finish binding."));
            return;
          }
          await onEnter(profile);
          return;
        }

        if (registerMode && signupStep === "verify") {
          if (!/^\d{6,10}$/.test(signupCode.trim())) {
            setError(local("请输入邮件里的验证码。", "Enter the code from the email."));
            return;
          }
          setBusy(true);
          await verifySignup(address, signupCode.trim());
          const profile = await registerProfile(name || readPending()?.nickname || "");
          clearPending();
          await onEnter(profile);
          return;
        }

        if (nameLength < 2 || nameLength > 16) {
          setError(local("昵称需要 2-16 个字符。", "Nickname must be 2-16 characters."));
          return;
        }

        if (setupMode) {
          setBusy(true);
          const profile = await registerProfile(name);
          clearPending();
          await onEnter(profile);
          return;
        }

        if (!EMAIL_PATTERN.test(address)) {
          setError(local("请输入有效的邮箱地址。", "Enter a valid email address."));
          return;
        }
        if (password.length < 8) {
          setError(local("密码至少需要 8 位。", "Password must be at least 8 characters."));
          return;
        }
        setBusy(true);
        savePending({ email: address, nickname: name, at: Date.now() });
        const result = await signUp(address, password, name);
        if (result.session) {
          const profile = await registerProfile(name);
          clearPending();
          await onEnter(profile);
          return;
        }
        setSignupStep("verify");
        setSignupCode("");
        setSignupCooldown(60);
        setPassword("");
        setNotice(local(
          "验证码已发送到 " + address + "。请输入邮件里的验证码；没收到请检查垃圾邮件。",
          "Code sent to " + address + ". Enter the code from the email; check spam if needed."
        ));
      } catch (failure) {
        if (isDuplicateEmail(failure)) {
          setDuplicateEmail(address);
          setError(local("该邮箱已注册，请直接登录。", "This email is already registered. Sign in instead."));
        } else {
          setError(friendlyError(failure));
        }
      } finally {
        setBusy(false);
      }
    }

    const head = setupMode
      ? {
        title: local("绑定星球身份", "Bind your identity"),
        text: local("登录成功，填写昵称即可进入星球。", "Signed in. Choose a nickname to enter."),
      }
      : registerMode
        ? {
          title: local("加入星球", "Join Planet"),
          text: signupStep === "verify"
            ? local("输入邮件里的验证码，验证后即可进入星球。", "Enter the code from your email to join.")
            : local("用邮箱注册，验证码确认后即可加入星球。", "Sign up with email and confirm it with a code."),
        }
        : {
          title: local("欢迎回来", "Welcome back"),
          text: local("登录星球，继续上次的讨论。", "Sign in to Planet and pick up where you left off."),
        };

    const submitLabel = busy
      ? local("处理中…", "Working…")
      : setupMode
        ? local("完成绑定并进入", "Finish and enter")
        : registerMode
          ? signupStep === "verify"
            ? local("验证并进入", "Verify and enter")
            : local("注册并发送验证码", "Sign up and send code")
          : local("登录并进入", "Sign in");

    return (
      <div className="wd-cm-gate">
        <div className="wd-cm-gate-shell">
          <section className="wd-cm-gate-story">
            <div className="wd-cm-gate-story-top">
              <div className="wd-cm-gate-brand">
                <WhaleMark />
                <div>
                  <strong>{local("鲸梦星球", "Whale Planet")}</strong>
                  <span className="wd-cm-gate-eyebrow">PLANET / DSH</span>
                </div>
              </div>
              <span className="wd-cm-gate-badge">
                <i className="wd-cm-gate-badge-dot" aria-hidden="true" />
                {local("邮箱验证码注册", "Email code signup")}
              </span>
            </div>
            <div className="wd-cm-gate-story-bottom">
              <h1 className="wd-cm-gate-title">
                {local("找到同好，", "Find your people,")}<br />
                {local("分享作品。", "share your work.")}
              </h1>
              <p className="wd-cm-gate-lead">
                {local(
                  "与 DSH 创作者交流插件、主题与效率工具。",
                  "Connect with DSH creators over plugins, themes and productivity tools."
                )}
              </p>
            </div>
          </section>
          <section className="wd-cm-gate-form">
            <div className="wd-cm-gate-form-inner">
            <div className="wd-cm-gate-form-head">
              <h2>{head.title}</h2>
              <p>{head.text}</p>
            </div>
            {online === false ? (
              <div className="wd-cm-gate-offline" role="alert">
                <Icon name="globe" size={15} />
                <div className="wd-cm-gate-offline-body">
                  <strong>{local("星球服务暂时连接不上", "Planet service is unreachable")}</strong>
                  <p>{local(
                    "星球服务部署在东京（Supabase）。国内网络可能无法直连，请检查网络或开启代理后重试。",
                    "The service runs on Supabase Tokyo. If your network cannot reach it, try a proxy and retry."
                  )}</p>
                  <button type="button" className="wd-cm-link-btn" onClick={checkService} disabled={checking}>
                    <Icon name="spark" size={12} />
                    {checking ? local("检测中…", "Checking…") : local("重新检测", "Check again")}
                  </button>
                </div>
              </div>
            ) : null}
            {!setupMode ? (
              <div className="wd-cm-gate-modes" role="group" aria-label={local("登录或注册", "Sign in or register")}>
                {[
                  ["login", local("登录", "Sign in")],
                  ["register", local("注册", "Register")],
                ].map(item => (
                  <button
                    key={item[0]}
                    type="button"
                    role="tab"
                    aria-selected={mode === item[0]}
                    className={"wd-cm-gate-mode" + (mode === item[0] ? " is-active" : "")}
                    onClick={() => switchMode(item[0])}
                  >
                    {item[1]}
                  </button>
                ))}
              </div>
            ) : null}
            {registerMode ? (
              <StepBar
                labels={[local("邮箱与密码", "Email & password"), local("验证码", "Code"), local("进入星球", "Enter")]}
                current={signupStep === "verify" ? 1 : 0}
                label={local("注册步骤", "Signup steps")}
              />
            ) : null}
            {setupMode ? (
              <StepBar
                labels={[local("登录", "Sign in"), local("昵称", "Nickname"), local("进入星球", "Enter")]}
                current={1}
                label={local("绑定步骤", "Binding steps")}
              />
            ) : null}
            {notice ? (
              <div className="wd-cm-gate-notice" role="status">
                <Icon name="mail" size={14} />
                <p>{notice}</p>
              </div>
            ) : null}
            <form onSubmit={submit} noValidate aria-busy={busy}>
              {setupMode || (registerMode && signupStep === "form") ? (
                <label className="wd-cm-field">
                  <span>{local("星球昵称", "Nickname")}</span>
                  <span className="wd-cm-input-wrap">
                    <Icon name="user" size={16} className="wd-cm-input-icon" />
                    <input
                      className="wd-cm-input"
                      value={nickname}
                      maxLength={16}
                      autoComplete="nickname"
                      placeholder={local("2-16 个字符", "2-16 characters")}
                      onChange={event => setNickname(event.target.value)}
                    />
                  </span>
                </label>
              ) : null}
              {registerMode && signupStep === "verify" ? (
                <>
                  <div className="wd-cm-gate-verify-email">
                    <Icon name="mail" size={14} />
                    <span>{email}</span>
                    <button type="button" className="wd-cm-link-btn" onClick={backToSignupForm} disabled={busy}>
                      {local("修改邮箱", "Change email")}
                    </button>
                  </div>
                  <label className="wd-cm-field">
                    <span>{local("邮件验证码", "Email code")}</span>
                    <span className="wd-cm-input-wrap">
                      <Icon name="ticket" size={16} className="wd-cm-input-icon" />
                      <input
                        className="wd-cm-input"
                        value={signupCode}
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        placeholder={local("输入邮件里的验证码", "Enter the code from the email")}
                        onChange={event => setSignupCode(event.target.value.replace(/\D/g, "").slice(0, 10))}
                        disabled={busy}
                      />
                    </span>
                  </label>
                  <div className="wd-cm-gate-forgot">
                    <button type="button" className="wd-cm-link-btn" onClick={resendSignupCode} disabled={busy || signupCooldown > 0}>
                      {signupCooldown > 0
                        ? local("重新发送 (" + signupCooldown + "s)", "Resend (" + signupCooldown + "s)")
                        : local("重新发送验证码", "Resend code")}
                    </button>
                    <small>{local("没收到请检查垃圾邮件", "Check spam if it doesn't arrive")}</small>
                  </div>
                </>
              ) : null}
              {!setupMode && !(registerMode && signupStep === "verify") ? (
                <>
                  <label className="wd-cm-field">
                    <span>{local("邮箱", "Email")}</span>
                    <span className="wd-cm-input-wrap">
                      <Icon name="mail" size={16} className="wd-cm-input-icon" />
                      <input
                        className="wd-cm-input"
                        type="email"
                        name="username"
                        value={email}
                        autoComplete="username"
                        placeholder="you@example.com"
                        onChange={event => setEmail(event.target.value)}
                      />
                    </span>
                  </label>
                  <label className="wd-cm-field">
                    <span>{local("密码", "Password")}</span>
                    <span className="wd-cm-input-wrap wd-cm-input-wrap-password">
                      <Icon name="lock" size={16} className="wd-cm-input-icon" />
                      <input
                        className="wd-cm-input"
                        type={showPassword ? "text" : "password"}
                        name="password"
                        value={password}
                        autoComplete={registerMode ? "new-password" : "current-password"}
                        placeholder={local("至少 8 位", "At least 8 characters")}
                        onChange={event => setPassword(event.target.value)}
                      />
                      <button
                        type="button"
                        className="wd-cm-password-toggle"
                        aria-label={showPassword ? local("隐藏密码", "Hide password") : local("显示密码", "Show password")}
                        aria-pressed={showPassword}
                        onClick={() => setShowPassword(value => !value)}
                      >
                        <Icon name={showPassword ? "eyeOff" : "eye"} size={16} />
                      </button>
                    </span>
                  </label>
                </>
              ) : null}
              {mode === "login" ? (
                <div className="wd-cm-gate-forgot">
                  <button type="button" className="wd-cm-link-btn" onClick={event => {
                    event.preventDefault();
                    event.stopPropagation();
                    setRecovering(true);
                  }}>
                    {local("忘记密码？", "Forgot password?")}
                  </button>
                </div>
              ) : null}
              {mode === "login" ? (
                <label className="wd-cm-gate-remember">
                  <input type="checkbox" checked={remember} disabled={busy} onChange={event => {
                    setRemember(event.target.checked);
                    if (!event.target.checked) removeJson(rememberedEmailKey);
                  }} />
                  <span>{local("记住账号", "Remember email")}</span>
                  <small>{local("密码由密码管理器保存", "Passwords are saved by your password manager")}</small>
                </label>
              ) : null}
              {error ? (
                <div className="wd-cm-error" role="alert">
                  <span>{error}</span>
                  {duplicateEmail ? (
                    <button type="button" className="wd-cm-link-btn" onClick={() => switchMode("login")}>
                      {local("去登录", "Go to sign in")}
                    </button>
                  ) : null}
                </div>
              ) : null}
              <button type="submit" className="wd-cm-btn wd-cm-btn-primary wd-cm-gate-submit" disabled={busy}>
                {submitLabel}
                <Icon name="chevronRight" size={15} />
              </button>
              {setupMode ? (
                <button type="button" className="wd-cm-link-btn wd-cm-gate-resend" onClick={leaveAccount} disabled={busy}>
                  <Icon name="logout" size={12} />
                  {local("退出当前账号，换个邮箱", "Use another account")}
                </button>
              ) : null}
            </form>
            </div>
          </section>
        </div>
        {recovering ? (
          <RecoveryBoundary onClose={() => setRecovering(false)}>
            <RecoveryDialog initialEmail={email} onClose={() => setRecovering(false)} />
          </RecoveryBoundary>
        ) : null}
      </div>
    );
  }

  const { MediaGrid, Article, Lightbox, Photo } = createPostMedia({ React, Icon, local, isProtectedMedia, openPrivateImage, Viewer:options.ui?.NativePictureView });
  const {TopComments,LikeComment,Inbox} = createDiscussion({
    React,Icon,Avatar,ActionGlyph,local,formatWhen,api,apiCount,makePerson,friendlyError,readAuth,ui:options.ui
  });
  const { SkyHeader, Worlds, Spotlight, OrbitAside, PostCard } = createOrbit({
    TopComments, Inbox, ui:options.ui,
    React, Icon, WhaleMark, Avatar, BoardGlyph, ActionGlyph, MediaGrid, BOARDS, boardOf, formatWhen, local,
  });

  const SPARK_EASINGS = {
    linear: value => value,
    "ease-in": value => value * value,
    "ease-out": value => 1 - Math.pow(1 - value, 3),
    "ease-in-out": value => (value < 0.5 ? 4 * value * value * value : 1 - Math.pow(-2 * value + 2, 3) / 2),
    spring: value => 1 + 2.4 * Math.pow(value - 1, 3) + 1.4 * Math.pow(value - 1, 2),
  };
  const SPARK_SHAPES = ["line", "streak", "dot", "star"];
  const SPARK_MAX_BURSTS = 32;
  const SPARK_GRAVITY = 500;
  const SPARK_REDUCED_MS = 320;
  const sparkClamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const sparkSmoothstep = (from, to, value) => {
    const t = sparkClamp((value - from) / (to - from), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const sparkColors = value => {
    const list = (Array.isArray(value) ? value : [value]).filter(Boolean);
    return list.length ? list : ["#ffffff"];
  };
  const sparkStarPath = (ctx, x, y, radius, rotation) => {
    const pinch = radius * 0.16;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(rotation) * radius, y + Math.sin(rotation) * radius);
    for (let index = 1; index <= 4; index += 1) {
      const angle = rotation + (index * Math.PI) / 2;
      const mid = angle - Math.PI / 4;
      ctx.quadraticCurveTo(
        x + Math.cos(mid) * pinch,
        y + Math.sin(mid) * pinch,
        x + Math.cos(angle) * radius,
        y + Math.sin(angle) * radius
      );
    }
    ctx.closePath();
  };
  const sparkChannels = (ctx, color) => {
    ctx.fillStyle = color;
    const normal = String(ctx.fillStyle);
    const hex = /^#([0-9a-f]{6})$/i.exec(normal);
    if (hex) {
      const value = parseInt(hex[1], 16);
      return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
    }
    const rgb = /^rgba?\(([^)]+)\)$/i.exec(normal);
    if (rgb) return rgb[1].split(",").slice(0, 3).map(part => parseFloat(part));
    return [0, 0, 0];
  };

  // 全局火花层：固定定位在视口顶层，避免被帖子卡片的 overflow:hidden 裁切。
  let sparkOverlay = null;
  const ensureSparkOverlay = () => {
    if (sparkOverlay && sparkOverlay.isConnected) return sparkOverlay;
    const node = document.createElement("div");
    node.setAttribute("aria-hidden", "true");
    Object.assign(node.style, {
      position: "fixed",
      inset: "0",
      zIndex: "2147483000",
      pointerEvents: "none",
      overflow: "visible",
    });
    (document.body || document.documentElement).appendChild(node);
    sparkOverlay = node;
    return node;
  };

  // 基于 React Bits ClickSpark 的点击火花效果，用作星球操作按钮的点击反馈。
  function ClickSpark({
    sparkColor = "#fff",
    sparkSize = 14,
    sparkRadius = 30,
    sparkCount = 8,
    sparkWidth = 2,
    duration = 500,
    easing = "ease-out",
    extraScale = 1,
    shape = "line",
    randomness = 0.2,
    gravity = 0,
    spread = 360,
    direction = 0,
    glow = 0,
    ring = false,
    disabled = false,
    className = "",
    style,
    children,
  }) {
    const rootRef = useRef(null);
    const settingsRef = useRef(null);
    const settings = {
      colors: sparkColors(sparkColor),
      size: Math.max(0, sparkSize),
      radius: Math.max(0, sparkRadius) * Math.max(0, extraScale),
      count: sparkClamp(Math.round(sparkCount), 1, 64),
      width: Math.max(0.5, sparkWidth),
      duration: Math.max(60, duration),
      ease: SPARK_EASINGS[easing] || SPARK_EASINGS["ease-out"],
      shape: SPARK_SHAPES.includes(shape) ? shape : "line",
      randomness: sparkClamp(randomness, 0, 1),
      gravity: Math.max(0, gravity),
      spread: sparkClamp(spread, 0, 360),
      direction,
      glow: sparkClamp(glow, 0, 1),
      ring,
      disabled,
    };
    settingsRef.current = settings;

    useEffect(() => {
      const root = rootRef.current;
      if (!root) return;
      const layerNode = ensureSparkOverlay();

      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const bursts = [];
      let raf = 0;
      let lastPress = { time: -1e9, x: 0, y: 0 };

      const drop = (current, seconds) => 0.5 * current.gravity * SPARK_GRAVITY * seconds * seconds;

      const position = (burst, spark, distance, seconds) => [
        burst.x + Math.cos(spark.angle) * distance,
        burst.y + Math.sin(spark.angle) * distance + drop(burst.settings, seconds),
      ];

      const drawSpark = (ctx, burst, spark, elapsed) => {
        const current = burst.settings;
        const life = reduced ? SPARK_REDUCED_MS : current.duration * spark.life;
        const progress = elapsed / life;
        if (progress >= 1) return false;
        const eased = reduced ? 0.55 : current.ease(sparkClamp(progress, 0, 1));
        const seconds = reduced ? 0 : elapsed / 1000;
        const distance = current.radius * spark.reach * eased;
        const width = current.width * spark.scale;
        const fade = reduced ? 1 - progress : 1 - sparkSmoothstep(current.shape === "line" ? 0.55 : 0.7, 1, progress);
        if (fade <= 0) return true;
        ctx.strokeStyle = spark.color;
        ctx.fillStyle = spark.color;

        if (current.shape === "line") {
          const length = current.size * spark.scale * (reduced ? 0.5 : Math.pow(1 - progress, 1.6));
          const [x1, y1] = position(burst, spark, distance, seconds);
          const [x2, y2] = position(burst, spark, distance + Math.max(0.01, length), seconds);
          ctx.lineCap = "round";
          if (spark.glow > 0) {
            ctx.globalAlpha = fade * 0.14 * spark.glow;
            ctx.lineWidth = width * 4.5;
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
          }
          ctx.globalAlpha = fade;
          ctx.lineWidth = width;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          return true;
        }

        if (current.shape === "streak") {
          const lag = reduced ? 0 : Math.min(elapsed, 70 + current.size * 4 * spark.scale);
          const back = reduced ? 0.4 : current.ease(sparkClamp((elapsed - lag) / life, 0, 1));
          const [hx, hy] = position(burst, spark, distance, seconds);
          const [tx, ty] = position(burst, spark, current.radius * spark.reach * back, Math.max(0, seconds - lag / 1000));
          const dx = hx - tx;
          const dy = hy - ty;
          const length = Math.hypot(dx, dy) || 1;
          const nx = (-dy / length) * width * 0.5;
          const ny = (dx / length) * width * 0.5;
          const paint = (spreadWidth, alpha) => {
            const gradient = ctx.createLinearGradient(tx, ty, hx, hy);
            gradient.addColorStop(0, spark.clear);
            gradient.addColorStop(1, spark.color);
            ctx.globalAlpha = alpha;
            ctx.fillStyle = gradient;
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.lineTo(hx + nx * spreadWidth, hy + ny * spreadWidth);
            ctx.lineTo(hx - nx * spreadWidth, hy - ny * spreadWidth);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = spark.color;
            ctx.beginPath();
            ctx.arc(hx, hy, width * 0.5 * spreadWidth, 0, Math.PI * 2);
            ctx.fill();
          };
          if (spark.glow > 0) paint(3.2, fade * 0.16 * spark.glow);
          paint(1, fade);
          return true;
        }

        if (current.shape === "dot") {
          const [x, y] = position(burst, spark, distance, seconds);
          const radius = width * 1.25 * (1 - 0.5 * eased);
          if (spark.glow > 0) {
            ctx.globalAlpha = fade * 0.18 * spark.glow;
            ctx.beginPath();
            ctx.arc(x, y, radius * 2.6, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = fade;
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fill();
          return true;
        }

        const [x, y] = position(burst, spark, distance, seconds);
        const twinkle = reduced ? 1 - progress : Math.pow(Math.sin(Math.PI * sparkClamp(progress * 1.1, 0, 1)), 0.7);
        const radius = current.size * 0.6 * spark.scale * twinkle;
        const rotation = spark.angle + spark.spin * progress * Math.PI * 0.5;
        if (radius <= 0.05) return true;
        if (spark.glow > 0) {
          ctx.globalAlpha = fade * 0.2 * spark.glow;
          ctx.beginPath();
          ctx.arc(x, y, radius * 1.1, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = fade;
        sparkStarPath(ctx, x, y, radius, rotation);
        ctx.fill();
        return true;
      };

      const drawRing = (ctx, burst, elapsed) => {
        const current = burst.settings;
        const life = reduced ? SPARK_REDUCED_MS : current.duration * 0.8;
        const progress = elapsed / life;
        if (progress >= 1) return false;
        const radius = 2 + current.radius * 0.6 * (reduced ? 0.6 : SPARK_EASINGS["ease-out"](progress));
        ctx.globalAlpha = Math.pow(1 - progress, 2) * 0.7;
        ctx.strokeStyle = burst.sparks[0]?.color || current.colors[0];
        ctx.lineWidth = Math.max(0.5, current.width * (1 - progress) * 0.9);
        ctx.beginPath();
        ctx.arc(burst.x, burst.y, radius, 0, Math.PI * 2);
        ctx.stroke();
        return true;
      };

      const remove = burst => {
        burst.canvas.remove();
        const index = bursts.indexOf(burst);
        if (index >= 0) bursts.splice(index, 1);
      };

      const frame = now => {
        raf = 0;
        for (const burst of [...bursts]) {
          const elapsed = now - burst.start;
          const ctx = burst.ctx;
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, burst.canvas.width, burst.canvas.height);
          ctx.setTransform(burst.ratio, 0, 0, burst.ratio, -burst.left * burst.ratio, -burst.top * burst.ratio);
          let alive = false;
          if (burst.settings.ring && drawRing(ctx, burst, elapsed)) alive = true;
          for (const spark of burst.sparks) {
            if (drawSpark(ctx, burst, spark, elapsed)) alive = true;
          }
          ctx.globalAlpha = 1;
          if (!alive) remove(burst);
        }
        if (bursts.length) raf = requestAnimationFrame(frame);
      };

      const spawn = (clientX, clientY) => {
        const current = settingsRef.current;
        if (!current || current.disabled) return;
        const offset = Math.floor(Math.random() * current.colors.length);
        const full = current.spread >= 359.5;
        const arc = (current.spread * Math.PI) / 180;
        const heading = ((current.direction - 90) * Math.PI) / 180;
        const step = full ? (Math.PI * 2) / current.count : current.count > 1 ? arc / (current.count - 1) : 0;
        const sparks = Array.from({ length: current.count }, (_, index) => {
          const base = full ? heading + step * index : current.count > 1 ? heading - arc / 2 + step * index : heading;
          const jitter = (Math.random() - 0.5) * current.randomness;
          return {
            angle: base + jitter * (step || arc || 1) * 0.9,
            reach: 1 + (Math.random() - 0.5) * 0.7 * current.randomness,
            scale: 1 + (Math.random() - 0.5) * 0.8 * current.randomness,
            life: 1 + (Math.random() - 0.5) * 0.5 * current.randomness,
            spin: Math.random() - 0.5,
            color: current.colors[(index + offset) % current.colors.length],
            clear: "",
            glow: 0,
          };
        });
        const longest = current.duration * (1 + 0.25 * current.randomness);
        const fall = drop(current, longest / 1000);
        const reach =
          current.radius * (1 + 0.35 * current.randomness) * (current.ease === SPARK_EASINGS.spring ? 1.15 : 1) +
          current.size * (1 + 0.4 * current.randomness) +
          current.width * (current.glow > 0 ? 6 : 2) +
          6;
        const box = {
          left: Math.max(clientX - reach, 0),
          top: Math.max(clientY - reach, 0),
          right: Math.min(clientX + reach, window.innerWidth),
          bottom: Math.min(clientY + reach + fall, window.innerHeight),
        };
        if (box.right - box.left < 1 || box.bottom - box.top < 1) return;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil((box.right - box.left) * ratio);
        canvas.height = Math.ceil((box.bottom - box.top) * ratio);
        Object.assign(canvas.style, {
          position: "absolute",
          left: `${box.left}px`,
          top: `${box.top}px`,
          width: `${box.right - box.left}px`,
          height: `${box.bottom - box.top}px`,
          display: "block",
          pointerEvents: "none",
        });
        canvas.setAttribute("aria-hidden", "true");
        layerNode.appendChild(canvas);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          canvas.remove();
          return;
        }
        for (const spark of sparks) {
          const [red, green, blue] = sparkChannels(ctx, spark.color);
          spark.clear = `rgba(${red}, ${green}, ${blue}, 0)`;
          spark.glow = current.glow * (0.35 + 0.65 * ((0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255));
        }
        bursts.push({
          x: clientX,
          y: clientY,
          start: performance.now(),
          sparks,
          settings: { ...current },
          canvas,
          ctx,
          ratio,
          left: box.left,
          top: box.top,
        });
        while (bursts.length > SPARK_MAX_BURSTS) remove(bursts[0]);
        if (!raf) raf = requestAnimationFrame(frame);
      };

      const onPointerDown = event => {
        if (event.pointerType !== "mouse" || event.button !== 0) return;
        lastPress = { time: performance.now(), x: event.clientX, y: event.clientY };
        spawn(event.clientX, event.clientY);
      };

      const onClick = event => {
        if ("pointerType" in event && event.pointerType === "mouse") return;
        if (event.detail === 0) {
          const target = event.target instanceof Element ? event.target : root;
          const rect = target.getBoundingClientRect();
          spawn(rect.left + rect.width / 2, rect.top + rect.height / 2);
          return;
        }
        const recent =
          performance.now() - lastPress.time < 700 &&
          Math.hypot(event.clientX - lastPress.x, event.clientY - lastPress.y) < 12;
        if (!recent) spawn(event.clientX, event.clientY);
      };

      root.addEventListener("pointerdown", onPointerDown);
      root.addEventListener("click", onClick);

      return () => {
        cancelAnimationFrame(raf);
        root.removeEventListener("pointerdown", onPointerDown);
        root.removeEventListener("click", onClick);
        for (const burst of [...bursts]) remove(burst);
      };
    }, []);

    return (
      <div
        ref={rootRef}
        className={className}
        style={{ position: "relative", width: "100%", height: "100%", ...style }}
      >
        {children}
      </div>
    );
  }

  // 操作栏专用线性图标，使用更圆润的 Lucide 风格路径。
  function ActionGlyph({ name, filled = false, size = 17 }) {
    const props = {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: filled ? "currentColor" : "none",
      stroke: filled ? "none" : "currentColor",
      strokeWidth: 1.8,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": "true",
      focusable: "false",
    };
    if (name === "heart") {
      return (
        <svg {...props}>
          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
        </svg>
      );
    }
    if (name === "comment") {
      return (
        <svg {...props}>
          <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
        </svg>
      );
    }
    return (
      <svg {...props}>
        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
      </svg>
    );
  }

  function CommentNode({ comment, isReply, session, now, onReply, onDelete, onLike }) {
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const deleted = Boolean(comment.deletedAt);
    const mine = comment.author.uid === session.uid;
    const canDelete = canDeleteContent(session, comment.author.uid);
    return (
      <div data-reply-id={comment.id} tabIndex={-1} className={"wd-cm-comment" + (isReply ? " is-reply" : "")}>
        <Avatar person={comment.author} size={isReply ? 32 : 36} />
        <div className="wd-cm-comment-main">
          <div className="wd-cm-comment-head">
            <strong>{comment.author.nickname}</strong>
            {comment.parentName&&<span className="wd-parent-ref">{local("回复 ","to ")}@{comment.parentName}</span>}
            {mine ? <span className="wd-cm-self">{local("我", "me")}</span> : null}
            <span className="wd-cm-post-time">{formatWhen(comment.createdAt, now)}</span>
          </div>
          <p className="wd-cm-comment-body">{deleted ? local("该评论已删除", "This comment was deleted") : comment.body}</p>
          {!deleted ? (
            <div className="wd-cm-comment-actions">
              <LikeComment comment={comment} onLike={onLike}/>
              <button type="button" onClick={() => onReply(comment)}>{local("回复", "Reply")}</button>
              {canDelete && !confirmDelete ? <button type="button" onClick={() => setConfirmDelete(true)}>{local("删除", "Delete")}</button> : null}
            </div>
          ) : null}
          {!deleted && canDelete && confirmDelete ? (
            <div className="wd-cm-confirm" role="group" aria-label={local("确认删除评论", "Confirm comment deletion")}>
              <span>{local("确认删除这条评论？", "Delete this comment?")}</span>
              <button type="button" className="wd-cm-btn wd-cm-btn-danger" disabled={deleting} onClick={async () => {
                setDeleting(true);
                try {
                  await onDelete(comment.id);
                } finally {
                  setDeleting(false);
                }
              }}>{local("确认删除", "Confirm deletion")}</button>
              <button type="button" className="wd-cm-btn wd-cm-btn-soft" disabled={deleting} onClick={() => setConfirmDelete(false)}>{local("取消", "Cancel")}</button>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  function PostDetail({ post, session, now, boardOnly, onCommentLike, onPage, focusId, onBack, onLike, onSave, onComment, onDeleteComment, onDelete, onReport, onOpenImage, canRecommend, onRecommend, recommendationPending }) {
    const [draft, setDraft] = useState("");
    const [replyTo, setReplyTo] = useState(null);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const composerRef = useRef(null);
    const board = boardOf(post.boardId);
    const liked = post.liked;
    const saved = post.saved;
    const canDelete = canDeleteContent(session, post.author.uid);
    const comments = post.comments || [];
    const visibleComments = comments.filter(comment => !comment.deletedAt);
    const threads = commentThreads(visibleComments);
    const [sending,setSending]=useState(false);
    const offset=post.commentOffset||0;
    const pin=boardOnly?post.boardPinned:post.pinned;
    const panel=useRef(null);
    const lastFocus=useRef("");
    useLayoutEffect(()=>{
      if(!focusId || !post.commentsLoaded || post.commentsLoading || lastFocus.current===focusId) return;
      const target=[...(panel.current?.querySelectorAll("[data-reply-id]")||[])].find(el=>el.dataset.replyId===focusId);
      const node=target||panel.current;
      if(!node)return;
      lastFocus.current=focusId;
      const id=requestAnimationFrame(()=>{
        node.scrollIntoView({block:target?"center":"start",behavior:"instant"});
        node.focus({preventScroll:true});
        if(target)target.dataset.highlight="true";
      });
      return ()=>cancelAnimationFrame(id);
    },[focusId,post.commentsLoaded,post.commentsLoading,offset]);
    const self = { ...session, frameId: currentThemeFrame() };

    async function submitComment(event) {
      event.preventDefault();
      const text = draft.trim();
      if (!text || sending) return;
      setSending(true);
      try {
        if (await onComment(post.id, text, replyTo?.id || null)) {
          setDraft("");setReplyTo(null);
        }
      } finally {setSending(false);}
    }

    function beginReply(comment) {
      setReplyTo({
        id: comment.id,
        nickname: comment.author.nickname,
      });
      window.requestAnimationFrame(() => {
        composerRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
        composerRef.current?.focus();
      });
    }

    return (
      <div className="wd-cm-detail">
        <button type="button" className="wd-cm-back" onClick={onBack}>
          <Icon name="arrowLeft" size={16} />
          {local("返回信息流", "Back to feed")}
        </button>
        <article className="wd-cm-detail-main">
          <div className="wd-cm-post-head">
            <Avatar person={post.author} size={44} />
            <div className="wd-cm-post-author">
              <div className="wd-cm-post-name">
                {post.author.nickname}
                {pin ? <span className="wd-cm-badge wd-cm-badge-recommended">{local("推荐", "Recommended")}</span> : null}
                {post.featured ? <span className="wd-cm-badge wd-cm-badge-gold">{local("精华", "Featured")}</span> : null}
              </div>
              <div className="wd-cm-post-meta">
                <Chip board={board} />
                <span className="wd-cm-post-time">· {formatWhen(post.createdAt, now)}</span>
                {post.editedAt ? <span className="wd-cm-post-time">{local("· 已编辑", "· Edited")}</span> : null}
              </div>
            </div>
            <div className="wd-cm-detail-head-actions">
              {canRecommend ? (
                <button
                  type="button"
                  className={"wd-cm-icon-btn wd-cm-recommend-icon" + (pin ? " is-recommended" : "")}
                  title={pin ? local("取消推荐", "Remove recommendation") : (boardOnly?local("推荐到当前星域","Recommend here"):local("推荐到首页","Recommend on home"))}
                  aria-label={pin ? local("取消推荐", "Remove recommendation") : (boardOnly?local("推荐到当前星域","Recommend here"):local("推荐到首页","Recommend on home"))}
                  aria-pressed={pin}
                  disabled={recommendationPending}
                  onClick={() => onRecommend(post.id, !pin)}
                >
                  <Icon name={pin ? "check" : "spark"} size={16} />
                </button>
              ) : null}
              {post.author.uid !== session.uid && (
                <button type="button" className="wd-cm-icon-btn" title={local("举报", "Report")} onClick={onReport}>
                  <Icon name="flag" size={16} />
                </button>
              )}
              {canDelete ? (
                <button type="button" className="wd-cm-icon-btn is-danger" title={local("删除帖子", "Delete post")} aria-label={local("删除帖子", "Delete post")} onClick={() => setConfirmDelete(true)}>
                  <Icon name="trash" size={16} />
                </button>
              ) : null}
            </div>
          </div>
          <Article post={post} onOpen={onOpenImage} />
          <div className="wd-cm-detail-actions">
            <button type="button" className={"wd-cm-action" + (liked ? " is-liked" : "")} aria-pressed={liked} onClick={() => onLike(post.id)}>
              <ActionGlyph name="heart" filled={liked} size={18} />
              <span>{liked ? local("已赞", "Liked") : local("点赞", "Like")}</span>
              <em>{post.likeCount}</em>
            </button>
            <button type="button" className={"wd-cm-action" + (saved ? " is-saved" : "")} aria-pressed={saved} onClick={() => onSave(post.id)}>
              <ActionGlyph name="bookmark" filled={saved} size={18} />
              <span>{saved ? local("已收藏", "Saved") : local("收藏", "Save")}</span>
            </button>
          </div>
          {canDelete && confirmDelete ? (
            <div className="wd-cm-confirm" role="group" aria-label={local("确认删除帖子", "Confirm post deletion")}>
              <span>{local("确认删除这篇帖子？", "Delete this post?")}</span>
              <button type="button" className="wd-cm-btn wd-cm-btn-danger" disabled={deleting} onClick={async () => {
                setDeleting(true);
                try {
                  await onDelete(post.id);
                } finally {
                  setDeleting(false);
                }
              }}>{local("确认删除", "Confirm deletion")}</button>
              <button type="button" className="wd-cm-btn wd-cm-btn-soft" disabled={deleting} onClick={() => setConfirmDelete(false)}>{local("取消", "Cancel")}</button>
            </div>
          ) : null}
        </article>
        <section className="wd-cm-comments-panel" ref={panel} tabIndex={-1}>
          <div className="wd-cm-comments-head">
            <h2>{local("评论", "Comments")}<span className="wd-cm-comments-count">{post.commentCount || visibleComments.length}</span></h2>
            <span className="wd-cm-hint">{local("友善交流，尊重创作者。", "Be kind and respectful.")}</span>
          </div>
          <form className="wd-cm-composer" onSubmit={submitComment}>
            <Avatar person={self} size={28} />
            <div className="wd-cm-composer-main">
              {replyTo ? (
                <div className="wd-cm-reply-hint">
                  <span>{local("回复 ", "Replying to ")}@{replyTo.nickname}</span>
                  <button type="button" onClick={() => setReplyTo(null)}>{local("取消", "Cancel")}</button>
                </div>
              ) : null}
              <textarea
                ref={composerRef} disabled={sending}
                className="wd-cm-textarea"
                value={draft}
                rows={3}
                maxLength={1000}
                placeholder={local("写下你的想法…", "Write a comment…")}
                onChange={event => setDraft(event.target.value)}
              />
              <div className="wd-cm-composer-foot">
                <span className="wd-cm-hint">{local("评论会以当前星球身份发布。", "Comments post under your Planet identity.")}</span>
                <button type="submit" className="wd-cm-btn wd-cm-btn-primary wd-cm-btn-sm" disabled={!draft.trim() || sending}>
                  <Icon name="send" size={14} />
                  {local("发布评论", "Post comment")}
                </button>
              </div>
            </div>
          </form>
          {!post.commentsLoaded ? (
            <div className="wd-cm-comments-loading">
              <Icon name="clock" size={15} />
              {post.commentsLoading?<span>{local("正在加载评论…","Loading comments…")}</span>:
                <button type="button" onClick={()=>onPage(post.id,0,focusId)}>{local("评论加载失败，重试","Retry loading comments")}</button>}
            </div>
          ) : threads.length ? (
            <div className="wd-cm-comments">
              {threads.map(({root,replies}) => (
                <div key={root.id} className="wd-cm-comment-thread">
                  {[root,...replies].map((c,i)=><CommentNode key={c.id} comment={c} isReply={i>0 || !!root.parentId}
                    session={session} now={now} onReply={beginReply} onLike={value=>onCommentLike(post.id,value)}
                    onDelete={commentId=>onDeleteComment(post.id,commentId)}/>)}
                </div>
              ))}
            </div>
          ) : (
            <div className="wd-cm-empty wd-cm-empty-comments">
              <span className="wd-cm-empty-icon"><Icon name="comment" size={20} /></span>
              <p>{local("还没有评论，来说两句。", "No comments yet.")}</p>
            </div>
          )}
          {post.commentsLoaded && (offset>0||post.commentCount>60) && <div className="wd-discussion-pages">
            <button type="button" disabled={!offset||post.commentsLoading} onClick={()=>onPage(post.id,Math.max(0,offset-60))}>{local("上一页","Previous")}</button>
            <span>{offset+1}–{offset+visibleComments.length} / {post.commentCount}</span>
            <button type="button" disabled={offset+60>=post.commentCount||post.commentsLoading} onClick={()=>onPage(post.id,offset+60)}>{local("下一页","Next")}</button>
          </div>}
        </section>
      </div>
    );
  }

  const PlanetAction = options.ui?.Button || "button";
  function DraftComposer({ownerKey, ...props}) {
    const [record,setRecord] = useState(null);
    useEffect(()=>{
      let active=true;
      void planetDrafts.read(ownerKey).then(value=>{if(active)setRecord(value);});
      return ()=>{active=false;};
    },[ownerKey]);
    if(!record) return <div className="wd-cm-modal" role="status">{local("读取草稿…","Loading draft…")}</div>;
    return <ComposeModal {...props} ownerKey={ownerKey} initial={record.draft} persistent={record.local} />;
  }

  function ComposeModal({ ownerKey, initial, persistent, defaultBoard, onClose, onOpenImage, onSubmit }) {
    const restoredBoard = BOARDS.find(b=>b.id===initial?.boardId);
    const [boardId, setBoardId] = useState(restoredBoard?.id || defaultBoard || BOARDS[0].id);
    const [title, setTitle] = useState(initial?.title || "");
    const [body, setBody] = useState(initial?.body || "");
    const [images, setImages] = useState([]);
    const [localDisk, setLocalDisk] = useState(persistent);
    const [clearPrompt, setClearPrompt] = useState(false);
    const [saved, setSaved] = useState(initial?"restored":"empty");
    const buffer = useRef({boardId,title,body,images:initial?.images||[]});
    const dirty = useRef(false), committed = useRef(false), saveTimer = useRef(0);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [uploading, setUploading] = useState(false);
    const busyRef = useRef(false);
    const fileRef = useRef(null);
    const hasDraft = !!(title || body || images.length);
    const board = boardOf(boardId);
    const imagesRef = useRef(images);
    const queueRef = useRef(Promise.resolve());
    const pending = useRef(0);
    const active = useRef(true);
    const [progress, setProgress] = useState("");
    const titleLength = Array.from(title).length;
    const bodyLength = Array.from(body).length;
    const lengthWarning = titleLength > MAX_TITLE ? local("标题超出 " + (titleLength - MAX_TITLE) + " 个字符，请缩短后再发布。", "Title exceeds the limit of " + MAX_TITLE + ".") :
      bodyLength > MAX_BODY ? local("正文超出 " + (bodyLength - MAX_BODY) + " 个字符，内容已保留，请缩短后再发布。", "Text preserved. Shorten to " + MAX_BODY + " characters.") : "";
    const incomplete = Boolean(lengthWarning) || Array.from(title.trim()).length < 2 || !body.trim();

    function flushDraft() {
      clearTimeout(saveTimer.current);
      if (!dirty.current || committed.current) return;
      const record=buffer.current;
      dirty.current=false;
      void planetDrafts.save(ownerKey,record).then(ok=>{
        if (!active.current || committed.current || buffer.current!==record) return;
        setLocalDisk(ok);
        setSaved(record.title || record.body || record.images.length ? "saved" : "empty");
      });
    }

    function changed(patch) {
      if (committed.current) return;
      buffer.current={...buffer.current,...patch};
      dirty.current=true;
      setSaved("pending");setClearPrompt(false);
      clearTimeout(saveTimer.current);
      saveTimer.current=setTimeout(flushDraft,480);
    }

    function published() {
      committed.current=true;
      clearTimeout(saveTimer.current);
      void planetDrafts.clear(ownerKey);
    }

    useLayoutEffect(() => {
      active.current = true;
      const restored=buffer.current.images.map((blob,index)=>({id:"draft-"+index,blob,src:URL.createObjectURL(blob)}));
      imagesRef.current=restored;
      setImages(restored);
      window.addEventListener("pagehide",flushDraft);
      return () => {
        active.current = false;
        window.removeEventListener("pagehide",flushDraft);
        flushDraft();
        for (const item of imagesRef.current) if (item.blob) URL.revokeObjectURL(item.src);
      };
    }, []);

    function clearDraft() {
      if (!clearPrompt) {setClearPrompt(true);return;}
      const nextBoard = defaultBoard || BOARDS[0].id;
      setTitle("");setBody("");setBoardId(nextBoard);setError("");
      replaceImages([]);
      changed({title:"",body:"",boardId:nextBoard,images:[]});
      flushDraft();
    }

    function replaceImages(next) {
      for (const item of imagesRef.current) {
        if (item.blob && !next.includes(item)) URL.revokeObjectURL(item.src);
      }
      imagesRef.current = next;
      setImages(next);
      changed({images:next.map(image=>image.blob)});
    }

    function handleFiles(fileList) {
      const files = Array.from(fileList || []);
      if (!files.length || busyRef.current) return;
      if (!pending.current) setError("");
      pending.current++;
      setUploading(true);
      queueRef.current = queueRef.current.then(async () => {
        let skipped = 0, tooLarge = 0, unreadable = 0;
        for (const file of files) {
          if (!active.current) return;
          if (imagesRef.current.length >= MAX_IMAGES) { skipped++; continue; }
          if (!/^image\//.test(file.type || "")) { unreadable++; continue; }
          if (file.size > MAX_IMAGE_BYTES) { tooLarge++; continue; }
          try {
            const blob = await compressImage(file);
            if (!active.current) return;
            replaceImages([...imagesRef.current, { id: makeId("img"), src: URL.createObjectURL(blob), blob }]);
          } catch { unreadable++; }
        }
        const warnings = [];
        if (skipped) warnings.push(local("最多 9 张，已跳过 " + skipped + " 张。", "Limit 9. Skipped " + skipped + "."));
        if (tooLarge) warnings.push(local(tooLarge + " 张超过 5 MB。", tooLarge + " over 5 MB."));
        if (unreadable) warnings.push(local(unreadable + " 个文件不是可读取的图片。", unreadable + " unreadable files."));
        if (warnings.length) setError(previous => [previous, ...warnings].filter(Boolean).join(" ").slice(-220));
      }).finally(() => {
        pending.current--;
        if (!pending.current && active.current) setUploading(false);
      });
    }

    async function submit(event) {
      event.preventDefault();
      if (busyRef.current || pending.current || lengthWarning) return;
      const cleanTitle = title.trim();
      if (Array.from(cleanTitle).length < 2) {
        setError(local("标题至少需要 2 个字符。", "Title needs at least 2 characters."));
        return;
      }
      if (!body.trim()) {
        setError(local("正文不能为空。", "Body is required."));
        return;
      }
      busyRef.current = true;
      flushDraft();
      setBusy(true);
      setError("");
      try {
        await onSubmit({
          boardId, title: cleanTitle, body: body.trim(),
          images: imagesRef.current.map(item => item.blob || item.src),
          onProgress: (n, total) => setProgress(local("正在上传图片 ", "Uploading ") + n + " / " + total),
        }, published);
      } catch (failure) {
        setError(friendlyError(failure));
      } finally {
        setProgress("");
        busyRef.current = false;
        setBusy(false);
      }
    }

    return (
      <div
        className="wd-cm-modal"
        role="dialog"
        aria-modal="true"
        aria-label={local("发布帖子", "New post")}
        onMouseDown={event => { if (event.target === event.currentTarget && !busy && !uploading) onClose(); }}
      >
        <form
          className="wd-cm-modal-card"
          aria-busy={busy || uploading}
          onSubmit={submit}
          onDragOver={event => event.preventDefault()}
          onDrop={event => { event.preventDefault(); void handleFiles(event.dataTransfer.files); }}
          onPaste={event => {
            const files = Array.from(event.clipboardData?.files || []);
            if (files.length) {
              if (!event.clipboardData.getData("text/plain") || !event.target.matches("textarea,input")) event.preventDefault();
              void handleFiles(files);
            }
          }}
        >
          <div className="wd-cm-modal-head">
            <div>
              <h2>{local("发布帖子", "New post")}</h2>
              <p className="wd-cm-hint">
                {local("发布后只能删除，不能再修改正文或配图。","You can delete a published post, but cannot change its text or images.")}
              </p>
            </div>
            <button type="button" className="wd-cm-close" disabled={busy || uploading} onClick={onClose} aria-label={local("关闭", "Close")}>
              <Icon name="close" size={18} />
            </button>
          </div>
          <div className="wd-cm-modal-body">
            <div className="wd-cm-field">
              <span>{local("发布到", "Post to")}</span>
              <div className="wd-cm-board-picker">
                {BOARDS.map(item => (
                  <button
                    key={item.id}
                    type="button"
                    className={"wd-cm-board-option" + (boardId === item.id ? " is-active" : "")}
                    style={{ "--wd-cm-option": item.color }}
                    disabled={busy}
                    onClick={() => {setBoardId(item.id);changed({boardId:item.id});}}
                  >
                    <BoardGlyph board={item} size={28} />
                    <span>{item.name}</span>
                    {boardId === item.id ? <span className="wd-cm-board-option-check"><Icon name="check" size={11} /></span> : null}
                  </button>
                ))}
              </div>
            </div>
            <p className="wd-cm-hint wd-cm-board-caption">{board.desc}</p>
            <label className="wd-cm-field">
              <span>{local("标题", "Title")}<em className="wd-cm-counter">{titleLength}/{MAX_TITLE}</em></span>
              <input
                className="wd-cm-input wd-cm-title-input"
                value={title}
                aria-invalid={titleLength > MAX_TITLE} disabled={busy}
                autoFocus
                placeholder={local("一句话说明这篇帖子", "Summarize your post")}
                onChange={event => {setTitle(event.target.value);changed({title:event.target.value});}}
              />
            </label>
            <label className="wd-cm-field">
              <span>{local("正文", "Body")}<em className="wd-cm-counter">{bodyLength}/{MAX_BODY}</em></span>
              <textarea
                className="wd-cm-textarea wd-cm-body-input"
                value={body}
                rows={8}
                aria-invalid={bodyLength > MAX_BODY} disabled={busy}
                placeholder={local("记录使用经验、作品或问题，支持多段文字。", "Share experience, work or a question.")}
                onChange={event => {setBody(event.target.value);changed({body:event.target.value});}}
              />
            </label>
            <div className="wd-cm-field">
              <span>{local("图片", "Images")}<em className="wd-cm-counter">{images.length}/{MAX_IMAGES}</em></span>
              <div className="wd-cm-drop">
                {images.length ? (
                  <div className="wd-cm-thumbs">
                    {images.map((image, index) => (
                      <div key={image.id} className="wd-cm-thumb">
                        <button type="button" className="wd-thumb-view" disabled={busy || uploading}
                          aria-label={local("预览图片 ", "Preview image ") + (index + 1)}
                          onClick={() => onOpenImage({ images: images.map(item => item.src), index })}>
                          <Photo src={image.src} eager />
                          <span>{index === 0 ? local("封面", "Cover") : index + 1}</span>
                        </button>
                        <button type="button" className="wd-cm-thumb-remove" disabled={busy || uploading}
                          aria-label={local("移除图片 ", "Remove image ") + (index + 1)}
                          onClick={() => { replaceImages(images.filter(item => item !== image)); setError(""); }}>
                          <Icon name="close" size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
                <button type="button" className="wd-cm-drop-btn" disabled={busy || uploading || images.length >= MAX_IMAGES} onClick={() => fileRef.current?.click()}>
                  <span className="wd-cm-drop-icon"><Icon name={uploading ? "clock" : "image"} size={20} /></span>
                  <span>
                    <strong>{uploading ? local("正在处理图片…", "Processing images…") : images.length === MAX_IMAGES ? local("已选满 9 张", "9 images selected") : local("添加图片", "Add images")}</strong>
                    <em>{local("拖入、粘贴或选择，最多 9 张，单张 5MB", "Drag, paste or choose up to 9 images, 5MB each")}</em>
                  </span>
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  onChange={event => { void handleFiles(event.target.files); event.target.value = ""; }}
                />
              </div>
            </div>
          </div>
          <div className="wd-cm-modal-foot">
            <div className="wd-draft-status">
              {lengthWarning || error ? <p className="wd-cm-error" role="alert">{lengthWarning || error}</p> :
                <span className="wd-cm-hint" role="status">{progress || (
                  !localDisk ? local("本机存储不可用，草稿仅在本次运行中保留。","Draft available only until this app closes.") :
                  saved==="restored"?local("已恢复上次的本机草稿","Restored your local draft") :
                  saved==="pending"?local("正在保存草稿…","Saving draft…") :
                  saved==="saved"?local("已保存到本机","Draft saved locally") :
                  local("关闭后可继续编辑本机草稿。","Closing keeps your draft on this device."))}</span>}
              {hasDraft&&!busy&&!uploading&&<PlanetAction type="button" variant="ghost" size="sm" className="wd-draft-clear" data-confirm={clearPrompt} onClick={clearDraft}>
                {clearPrompt?local("确认清空","Confirm discard"):local("清空草稿","Discard draft")}</PlanetAction>}
              {clearPrompt&&<PlanetAction type="button" variant="ghost" size="sm" className="wd-draft-clear" onClick={()=>setClearPrompt(false)}>{local("保留","Keep")}</PlanetAction>}
            </div>
            <div className="wd-cm-modal-buttons">
              <PlanetAction type="button" className="wd-cm-btn wd-cm-btn-soft" disabled={busy || uploading} onClick={onClose}>{hasDraft?local("保存并关闭", "Save and close"):local("关闭", "Close")}</PlanetAction>
              <PlanetAction type="submit" variant="primary" className="wd-cm-btn wd-cm-btn-primary" disabled={busy || uploading || incomplete}>
                {busy ? local("发布中…", "Publishing…") : local("发布", "Publish")}
              </PlanetAction>
            </div>
          </div>
        </form>
      </div>
    );
  }

  function PasswordEditor({ onClose, email, returnFocus }) {
    const formRef = useRef(null);
    useLayoutEffect(() => {
      const button = returnFocus.current;
      formRef.current?.querySelector("input[autocomplete=current-password]")?.focus({preventScroll:true});
      return () => button?.focus({preventScroll:true});
    }, [returnFocus]);
    function handleKey(event) {
      if (event.nativeEvent?.isComposing) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        event.preventDefault();
        if (!busy) onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const controls = Array.from(formRef.current.querySelectorAll("input:not([hidden]):not([disabled]),button:not([disabled])"));
      const first = controls[0], last = controls[controls.length-1];
      if (!first || (event.shiftKey && document.activeElement === first) ||
          (!event.shiftKey && document.activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }
    const [current, setCurrent] = useState("");
    const [next, setNext] = useState("");
    const [confirm, setConfirm] = useState("");
    const [visible, setVisible] = useState(false);
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState("");
    const [error, setError] = useState("");

    async function submit(event) {
      event.preventDefault();
      if (busy) return;
      setError("");
      setStatus("");
      if (!current) {
        setError(local("请输入当前密码。", "Enter your current password."));
        return;
      }
      if (Array.from(next).length < 8) {
        setError(local("新密码至少需要 8 位。", "New password must be at least 8 characters."));
        return;
      }
      if (next !== confirm) {
        setError(local("两次输入的新密码不一致。", "New passwords do not match."));
        return;
      }
      if (next === current) {
        setError(local("新密码不能与当前密码相同。", "New password must be different."));
        return;
      }
      setBusy(true);
      try {
        await changePassword(current, next);
        setCurrent("");
        setNext("");
        setConfirm("");
        setStatus(local("密码已更新，下次登录请使用新密码。", "Password updated. Use the new password next time."));
      } catch (err) {
        const token = String(((err && err.code) || "") + " " + ((err && err.message) || "")).toLowerCase();
        setError(token.includes("invalid_credentials") || token.includes("invalid login")
          ? local("当前密码不正确。", "Current password is incorrect.")
          : friendlyError(err));
      } finally {
        setBusy(false);
      }
    }

    const fields = [
      ["current", local("当前密码", "Current password"), current, setCurrent, "current-password"],
      ["next", local("新密码", "New password"), next, setNext, "new-password"],
      ["confirm", local("确认新密码", "Confirm new password"), confirm, setConfirm, "new-password"],
    ];

    return (
      <div className="wd-cm-modal" role="dialog" aria-modal="true" aria-label={local("修改密码", "Change password")} onKeyDown={handleKey}>
        <form ref={formRef} aria-busy={busy} className="wd-cm-modal-card wd-cm-password-card" onSubmit={submit}>
          <input hidden readOnly autoComplete="username" value={email || ""} />
          <div className="wd-cm-modal-head">
            <div>
              <h2>{local("修改密码", "Change password")}</h2>
              <p>{local("修改成功后，其他设备可能需要重新登录。", "Other devices may need to sign in again.")}</p>
            </div>
            <PlanetAction type="button" variant="ghost" size="sm" className="wd-cm-close" onClick={onClose} disabled={busy} aria-label={local("关闭", "Close")}>
              <Icon name="close" size={16} />
            </PlanetAction>
          </div>
          <div className="wd-cm-modal-body">
            {fields.map(([key, label, value, setter, autoComplete]) => (
              <label key={key} className="wd-cm-field">
                <span>{label}</span>
                <input
                  className="wd-cm-input"
                  type={visible ? "text" : "password"}
                  value={value}
                  autoComplete={autoComplete}
                  onChange={event => setter(event.target.value)}
                  disabled={busy}
                />
              </label>
            ))}
            <label className="wd-cm-gate-remember">
              <input type="checkbox" checked={visible} onChange={event => setVisible(event.target.checked)} />
              <span>{local("显示密码", "Show passwords")}</span>
            </label>
            {error ? <p className="wd-cm-error">{error}</p> : null}
            {status ? <p role="status" className="wd-cm-password-ok">{status}</p> : null}
          </div>
          <div className="wd-cm-modal-buttons">
            <PlanetAction type="button" variant="ghost" className="wd-cm-btn wd-cm-btn-soft" onClick={onClose} disabled={busy}>{local("取消", "Cancel")}</PlanetAction>
            <PlanetAction type="submit" variant="primary" className="wd-cm-btn wd-cm-btn-primary" disabled={busy}>
              {busy ? local("保存中…", "Saving…") : local("保存新密码", "Save password")}
            </PlanetAction>
          </div>
        </form>
      </div>
    );
  }

  function ProfilePage({ session, store, now, myCommentCount, onOpenPost, onLogout, onBack }) {
    const [section, setSection] = useState("posts");
    const [passwordOpen, setPasswordOpen] = useState(false);
    const passwordButton = useRef(null);
    const [frameId, setFrameId] = useState(currentThemeFrame);
    useEffect(() => {
      const update = () => setFrameId(currentThemeFrame());
      const unsubscribe = window.__WD_PROFILE__?.store?.subscribe?.(update);
      const timer = window.setInterval(update, 1500);
      return () => { unsubscribe?.(); window.clearInterval(timer); };
    }, []);
    const scene = frameId && profileAsset(frameId, "environment.jpg");
    const subject = frameId && profileAsset(frameId, "subject-still.png");
    const published = store.posts.filter(post => !post.deletedAt);
    const own = published.filter(post => post.author.uid === session.uid);
    const saved = published.filter(post => post.saved);
    const received = own.reduce((total, post) => total + Math.max(0, post.likeCount - Number(post.liked)), 0);
    const commentCount = myCommentCount || 0;

    function rows(posts, emptyText, emptyIcon) {
      if (!posts.length) {
        return (
          <div className="wd-cm-empty wd-cm-empty-profile">
            <span className="wd-cm-empty-icon"><Icon name={emptyIcon} size={20} /></span>
            <p>{emptyText}</p>
          </div>
        );
      }
      return (
        <div className="wd-cm-profile-list">
          {posts.map(post => {
            const board = boardOf(post.boardId);
            return (
              <button key={post.id} type="button" className="wd-cm-profile-row" onClick={() => onOpenPost(post.id)}>
                <BoardGlyph board={board} size={30} />
                <span className="wd-cm-profile-row-main">
                  <strong>{post.title}</strong>
                  <span>{board.name} · {formatWhen(post.createdAt, now)}</span>
                </span>
                <span className="wd-cm-profile-row-meta">
                  <Icon name="heart" size={13} />{post.likeCount}
                  <Icon name="comment" size={13} />{post.commentCount || 0}
                </span>
              </button>
            );
          })}
        </div>
      );
    }

    return (
      <div className="wd-cm-profile">
        <div className="wd-profile-toolbar">
          <button type="button" className="wd-cm-back" onClick={onBack}>
            <Icon name="arrowLeft" size={16} />
            {local("返回星球", "Back to Planet")}
          </button>
          <div className="wd-cm-profile-actions">
            <PlanetAction type="button" variant="ghost" size="sm" onClick={event => { passwordButton.current = event.currentTarget; setPasswordOpen(true); }}>
              <Icon name="lock" size={14} />{local("修改密码", "Change password")}
            </PlanetAction>
            <PlanetAction type="button" variant="ghost" size="sm" onClick={onLogout}>
              <Icon name="logout" size={14} />{local("退出星球", "Sign out")}
            </PlanetAction>
          </div>
        </div>
        <section className={"wd-cm-profile-hero" + (scene ? " has-theme-scene" : "")}>
          {scene ? <img className="wd-profile-landscape" key={scene} src={scene} alt="" draggable={false} onError={event => { event.currentTarget.hidden = true; }} /> : null}
          <span className="wd-cm-profile-glow" aria-hidden="true" />
          {subject ? <img className="wd-cm-profile-subject" key={subject} src={subject} alt="" draggable={false} onError={event => { event.currentTarget.hidden = true; }} /> : null}
          <Avatar person={{ ...session, frameId }} size={64} />
          <div className="wd-cm-profile-info">
            <h1>{session.nickname}</h1>
            <p className="wd-cm-profile-sub">{session.email || local("云端账号", "Cloud account")} · UID {session.uid.slice(0, 8)}</p>
            {session.bio ? <p className="wd-cm-profile-bio">{session.bio}</p> : null}
            <p className="wd-cm-hint">
              {local("加入于 ", "Joined ")}{formatDate(session.joinedAt)}
            </p>
          </div>
        </section>
        {passwordOpen ? <PasswordEditor returnFocus={passwordButton} email={session.email} onClose={() => setPasswordOpen(false)} /> : null}
        <div className="wd-cm-stat-grid">
          {[
            ["edit", local("帖子", "Posts"), own.length],
            ["comment", local("评论", "Comments"), commentCount],
            ["heart", local("收获点赞", "Likes"), received],
            ["bookmark", local("收藏", "Saved"), saved.length],
          ].map(item => (
            <div key={item[0]} className="wd-cm-stat">
              <span className="wd-cm-stat-icon"><Icon name={item[0]} size={15} /></span>
              <strong>{item[2]}</strong>
              <span>{item[1]}</span>
            </div>
          ))}
        </div>
        <section className="wd-cm-profile-panel">
          <div className="wd-cm-profile-tabs">
            {[
              ["posts", local("我的帖子", "My posts")],
              ["saved", local("收藏", "Saved")],
            ].map(item => (
              <button
                key={item[0]}
                type="button"
                className={"wd-cm-tab" + (section === item[0] ? " is-active" : "")}
                onClick={() => setSection(item[0])}
              >
                {item[1]}
              </button>
            ))}
          </div>
          {section === "posts" ? rows(own, local("还没有发布过帖子。", "No posts yet."), "edit") : null}
          {section === "saved" ? rows(saved, local("还没有收藏。在帖子里点击收藏，之后可以在这里找到。", "Nothing saved yet."), "bookmark") : null}
        </section>
      </div>
    );
  }

  function CommunityView({sessionId} = {}) {
    const [state, setState] = useState({
      phase: "boot",
      session: null,
      posts: [],
      memberCount: 0,
      boardMembers: {},
        totalComments: 0,
        myCommentCount: 0,
      gateMode: "login",
      gateNotice: "",
      offlineMessage: "",
    });
    const [route, setRoute] = useState({ name: "feed" });
    const [tab, setTab] = useState("recommend");
    const [section, setSection] = useState("discover");
    const [pinning, setPinning] = useState(new Set());
    const writes = useRef(new Set());
    const pageRequests = useRef(new Map()), previewRequests=useRef(new Map()), statsRequest=useRef(0);
    const returnPosition = useRef(null);
    const [feedQuery, setFeedQuery] = useState("");
    const [boardId, setBoardId] = useState(null);
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
    const [compose, setCompose] = useState(null);
    const [lightbox, setLightbox] = useState(null);
    const [toast, setToast] = useState("");
    const mainRef = useRef(null);
    const aliveRef = useRef(true);
    const loadingRef = useRef(false);
    const listRequests = useRef(new Map());
    const [loadingList,setLoadingList] = useState(null);

    useEffect(() => {
      aliveRef.current = true;
      return () => { aliveRef.current = false; };
    }, []);

    // 把星球身份同步给侧边栏「画框」账户卡；退出或未登录时回落到 DSH 原生身份。
    useEffect(() => {
      const person = state.session;
      const nickname = (person?.nickname || "").trim();
      if (!nickname) {
        // 启动或切换页签时 session 可能短暂为空；登录凭证仍在时保留缓存，避免头像/昵称跳变。
        if (!readAuth()) clearCommunityIdentity();
        return;
      }
      bridge.identify(person);
      const avatarUrl = person?.avatarPath ? publicMediaUrl(person.avatarPath) : "";
      const identity = { nickname, avatarUrl };
      try {
        window.__WD_COMMUNITY_IDENTITY__ = identity;
        writeJson(IDENTITY_KEY, identity);
        window.dispatchEvent(new Event("wd-community-identity-change"));
      } catch (error) {
        /* 非浏览器环境忽略同步失败 */
      }
    }, [state.session]);

    async function connect() {
      if (!aliveRef.current) return;
      setState(previous => ({ ...previous, phase: "boot", offlineMessage: "" }));
      try {
        const auth = await restoreAuth();
        if (!aliveRef.current) return;
        if (!auth) {
          setState(previous => ({
            ...previous,
            phase: "gate",
            session: null,
            posts: [],
            memberCount: 0,
            boardMembers: {},
        totalComments: 0,
        myCommentCount: 0,
            gateMode: "login",
            gateNotice: "",
          }));
          return;
        }
        let profile = await fetchProfile();
        if (!aliveRef.current) return;
        if (!profile) {
          const saved = readPending();
          const currentEmail = String(auth?.user?.email || "").toLowerCase();
          let registered = null;
          if (saved && saved.nickname && (!saved.email || saved.email === currentEmail)) {
            try {
              registered = await registerProfile(saved.nickname);
              clearPending();
            } catch (error) {
              registered = null;
            }
          }
          if (!aliveRef.current) return;
          if (!registered) {
            setState(previous => ({
              ...previous,
              phase: "gate",
              gateMode: "setup",
              gateNotice: "登录成功，请填写昵称完成星球身份绑定。",
            }));
            return;
          }
          profile = registered;
        }
        const session = profileToSession(profile);
        bridge.identify(session);
        const data = await loadCommunity(profile);
        if (!aliveRef.current) return;
        setState({
          phase: "ready",
          session,
          posts: data.posts,
          memberCount: data.memberCount,
          boardMembers: data.boardMembers, boardCounts:data.boardCounts, postTotal:data.postTotal,
          directory:data.directory, pages:data.pages,
        totalComments: data.totalComments,
        myCommentCount: data.myCommentCount,
          gateMode: "login",
          gateNotice: "",
          offlineMessage: "",
        });
      } catch (failure) {
        if (!aliveRef.current) return;
        if (failure && failure.status === 401) {
          clearAuth();
          setState(previous => ({
            ...previous,
            phase: "gate",
            session: null,
            posts: [],
            memberCount: 0,
            boardMembers: {},
        totalComments: 0,
        myCommentCount: 0,
            gateMode: "login",
            gateNotice: friendlyError(failure),
          }));
          return;
        }
        setState(previous => ({
          ...previous,
          phase: "offline",
          offlineMessage: friendlyError(failure),
        }));
      }
    }

    useEffect(() => {
      void connect();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const planetRoot = useRef(null);
    useLayoutEffect(() => {
      const node = planetRoot.current;
      const pane = node?.closest("[data-conversation-content]");
      const scroll = node?.closest("[data-conversation-scroll]");
      const system=window.matchMedia?.("(prefers-color-scheme: dark)");
      const syncTone=()=>{
        // On DSH 0.3.0-rc.2 light mode normally has no "light" attribute.
        const body=document.body, root=document.documentElement;
        const dark=body.hasAttribute("data-ds-dark-theme") || root.hasAttribute("data-ds-dark-theme") || root.dataset.theme==="dark";
        const light=body.hasAttribute("data-ds-light-theme") || root.dataset.theme==="light";
        const style=window.getComputedStyle(body);
        const color=style.getPropertyValue("--wd-palette-page").trim();
        const match=color.match(/^#([a-f\d]{6})/i);
        const rgb=match?match[1].match(/../g).map(v=>parseInt(v,16)):color.match(/^rgba?\(\s*(\d+)\D+(\d+)\D+(\d+)/i)?.slice(1).map(Number);
        const managed=root.hasAttribute("data-platform") || root.hasAttribute("data-dsh-frame");
        const inferred=managed?false:rgb?(.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]<134):style.colorScheme==="dark";
        if(node)node.dataset.wdTone=(!light&&(dark||inferred))?"dark":"light";
      };
      syncTone();
      const toneObserver=new MutationObserver(syncTone);
      for(const host of [document.body,document.documentElement])toneObserver.observe(host,{attributeFilter:["data-ds-dark-theme","data-ds-light-theme","data-theme","style","class"]});
      system?.addEventListener?.("change",syncTone);
      pane?.setAttribute("data-wd-planet-pane", "");
      scroll?.setAttribute("data-wd-planet-scroll", "");
      return () => {
        system?.removeEventListener?.("change",syncTone);
        toneObserver.disconnect();
        pane?.removeAttribute("data-wd-planet-pane");
        scroll?.removeAttribute("data-wd-planet-scroll");
      };
    }, [state.phase]);

    useEffect(() => {
      if (!toast) return undefined;
      const timer = window.setTimeout(() => setToast(""), 2800);
      return () => window.clearTimeout(timer);
    }, [toast]);

    useEffect(() => {
      if (!compose || lightbox) return undefined;
      const onKey = event => {
        if (!event.isComposing && event.key === "Escape" && !document.querySelector('.wd-cm-modal form[aria-busy="true"]')) setCompose(null);
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [compose, lightbox]);

    useEffect(() => {
      setVisibleCount(PAGE_SIZE);
      loadingRef.current = false;
    }, [boardId, tab, section, feedQuery]);

    useLayoutEffect(() => {
      const restore = returnPosition.current;
      if (mainRef.current) mainRef.current.scrollTop = restore?.route === route ? restore.top : 0;
      if (route.name !== "post") returnPosition.current = null;
    }, [route, boardId, section, feedQuery]);

    const session = state.session;
    const now = Date.now();
    const directory = state.directory;
    const scopeKey = section === "saved" ? "saved" : boardId || "all";
    const firstVisit = !!(directory?.first && boardId && section === "discover" && !Object.hasOwn(state.pages,boardId));
    const cursor = firstVisit ? directory.first : state.pages?.[scopeKey];
    const fetching = loadingList === scopeKey;

    // Don't fetch the histories of eight boards on every visit to the home page.
    // A slow response may enrich its own board, never another account or reload.
    async function loadEarlier() {
      if (!cursor || !ownsSession() || listRequests.current.get(scopeKey) === directory) return;
      listRequests.current.set(scopeKey,directory);
      setLoadingList(scopeKey);
      try {
        let rows, next;
        if (section === "saved") {
          rows = await savedWindow(loadPosts,directory.bookmarks,cursor,state.posts);
          next = cursor+RECENT_COUNT < directory.bookmarks.length ? cursor+RECENT_COUNT : null;
        } else {
          const id = boardId ? directory.boards.find(row=>row.slug===boardId)?.id : null;
          if (boardId && !id) return;
          const [page, extras] = await Promise.all([
            loadPosts(olderFilter(cursor,id)), firstVisit ? scopeHighlights(loadPosts,id) : [],
          ]);
          next = cursorAfter(page,PAGE_COUNT);
          rows = missingRows([page,extras],state.posts);
        }
        if (!ownsSession()) return;
        const more = await hydratePosts(rows,directory);
        if (!ownsSession()) return;
        setState(previous => previous.directory !== directory || previous.session?.uid !== session.uid ? previous : {
          ...previous, posts:[...previous.posts,...missingRows([more],previous.posts)],
          pages:{...previous.pages,[scopeKey]:next},
        });
      } catch(error) {
        if (ownsSession()) notify(friendlyError(error));
      } finally {
        if (listRequests.current.get(scopeKey) === directory) {
          listRequests.current.delete(scopeKey);
          if (aliveRef.current) setLoadingList(current => current === scopeKey ? null : current);
        }
      }
    }
    useEffect(()=>{
      if (state.phase==="ready" && firstVisit && state.boardCounts?.[boardId] > 0) void loadEarlier();
    },[directory,boardId,section,state.phase]);

    function notify(message) {
      setToast(message);
    }

    async function enterCommunity(profile) {
      const nextSession = profileToSession(profile);
      bridge.identify(nextSession);
      const data = await loadCommunity(profile);
      if (!aliveRef.current) return;
      setState({
        phase: "ready",
        session: nextSession,
        posts: data.posts,
        memberCount: data.memberCount,
        boardMembers: data.boardMembers, boardCounts:data.boardCounts, postTotal:data.postTotal,
          directory:data.directory, pages:data.pages,
        totalComments: data.totalComments,
        myCommentCount: data.myCommentCount,
        gateMode: "login",
        gateNotice: "",
        offlineMessage: "",
      });
      setRoute({ name: "feed" });
      setBoardId(null);
      notify(local("欢迎来到星球", "Welcome to Planet"));
    }

    async function reload(focusId = null) {
      const profile = await fetchProfile();
      if (!profile) {
        await signOut();
        if (!aliveRef.current) return;
        setState({
          phase: "gate",
          session: null,
          posts: [],
          memberCount: 0,
          boardMembers: {},
        totalComments: 0,
        myCommentCount: 0,
          gateMode: "login",
          gateNotice: local("登录已过期，请重新登录。", "Session expired, please sign in again."),
          offlineMessage: "",
        });
        return;
      }
      const data = await loadCommunity(profile, focusId);
      if (!aliveRef.current) return;
      setState(previous => {
        const previousById = new Map(previous.posts.map(item => [item.id, item]));
        const merged = data.posts.map(item => {
          const old = previousById.get(item.id);
          if (!old || !old.commentsLoaded) return item;
          return {
            ...item,
            comments: old.comments,commentOffset:old.commentOffset,
            commentsLoaded: true,
            commentsLoading: false,
          };
        });
        return {
          ...previous,
          phase: "ready",
          session: profileToSession(profile),
          posts: merged,
          memberCount: data.memberCount,
          boardMembers: data.boardMembers, boardCounts:data.boardCounts, postTotal:data.postTotal,
          directory:data.directory, pages:data.pages,
          totalComments: data.totalComments,
          myCommentCount: data.myCommentCount,
        };
      });
    }

    async function logout() {
      await signOut();
      clearCommunityIdentity();
      if (!aliveRef.current) return;
      setState({
        phase: "gate",
        session: null,
        posts: [],
        memberCount: 0,
        boardMembers: {},
        totalComments: 0,
        myCommentCount: 0,
        gateMode: "login",
        gateNotice: "",
        offlineMessage: "",
      });
      setRoute({ name: "feed" });
      setBoardId(null);
      setSection("discover");
      setFeedQuery("");
      setTab("recommend");
      setCompose(null);
      setLightbox(null);
      notify(local("已退出星球", "Signed out"));
    }

    async function updateRecommendation(postId, value) {
      const key = "pin:" + postId;
      if (!canManageRecommendations(session) || writes.current.has(key)) return;
      writes.current.add(key);
      setPinning(prev => new Set(prev).add(postId));
      try {
        const inBoard = section === "discover" && !route.fromInbox && boardId && state.posts.some(p=>p.id===postId && p.boardId===boardId);
        const key = inBoard ? "boardPinned" : "pinned";
        const pinned = await cloudSetPostPinned(postId, value, inBoard);
        if (!aliveRef.current || readAuth()?.user?.id !== session.authUid) return;
        setState(prev => ({ ...prev, posts: prev.posts.map(p => p.id === postId ? {...p, [key]:pinned} : p) }));
        notify((inBoard ? boardOf(boardId).name : local("全部星域","All boards")) + " · " + (pinned ? local("已推荐", "Recommended") : local("已取消推荐", "Removed from picks")));
      } catch (failure) {
        if (aliveRef.current) notify(failure?.status === 403 ? local("需要星球管理员权限", "Administrator access required") : friendlyError(failure));
      } finally {
        writes.current.delete(key);
        if (aliveRef.current) setPinning(prev => { const next = new Set(prev); next.delete(postId); return next; });
      }
    }

    async function toggleReaction(postId, field) {
      const key = field + ":" + postId;
      if (!session || writes.current.has(key)) return;
      const post = state.posts.find(item => item.id === postId);
      if (!post) return;
      const like = field === "likes";
      const flag = like ? "liked" : "saved", counter = like ? "likeCount" : "saveCount";
      const active = post[flag];
      writes.current.add(key);
      try {
        if (like) await setPostLike(session, postId, active);
        else await setPostBookmark(session, postId, active);
        if (!aliveRef.current || readAuth()?.user?.id !== session.authUid) return;
        setState(previous => ({
          ...previous,
          posts: previous.posts.map(item => {
            if (item.id !== postId || item[flag] !== active) return item;
            const changes = {[flag]: !active, [counter]: Math.max(0, item[counter] + (active ? -1 : 1))};
            if (!like) changes.savedAt = active ? 0 : Date.now();
            return {...item, ...changes};
          }),
        }));
      } catch (failure) {
        if (aliveRef.current) notify(friendlyError(failure));
      } finally {
        writes.current.delete(key);
      }
    }

    function ownsSession() {
      return aliveRef.current && !!session && readAuth()?.user?.id === session.authUid;
    }
    function updateOne(postId, change) {
      if(!ownsSession()) return;
      setState(prev => prev.session?.uid!==session.uid ? prev : {
        ...prev,posts:prev.posts.map(p=>p.id===postId?change(p):p)
      });
    }
    async function refreshLeaders(postId) {
      const token=Symbol();
      previewRequests.current.set(postId,token);
      try {
        const rows=await commentPage([postId]);
        if(previewRequests.current.get(postId)===token)
          updateOne(postId,p=>({...p,topComments:rows.map(asComment)}));
      }catch { /* Keep the locally updated copy when the server is temporarily offline. */ }
      finally{if(previewRequests.current.get(postId)===token)previewRequests.current.delete(postId);}
    }
    async function refreshStats() {
      const version=++statsRequest.current;
      try {
        const next=await readPlanetStats();
        if(ownsSession() && statsRequest.current===version)setState(prev=>({...prev,...next}));
      }catch { /* Local counters are still valid for this action. */ }
    }
    async function toggleCommentLike(postId,comment){
      const key="comment-like:"+comment.id;
      if(!ownsSession()||writes.current.has(key))return;
      writes.current.add(key);
      try{
        await setPostLike(session,comment.id,comment.liked,"comment");
        updateOne(postId,p=>applyCommentLike(p,comment));
        void refreshLeaders(postId);
      }catch(e){if(ownsSession())notify(friendlyError(e));}
      finally{writes.current.delete(key);}
    }
    async function addComment(postId,body,parentId){
      const key="comment:"+postId;
      if(!ownsSession()||!body.trim()||writes.current.has(key))return;
      writes.current.add(key);
      try{
        const row=await cloudAddComment(session,postId,body,parentId);
        if(!ownsSession())return;
        const next={id:row.id,postId,author:withPostFrame(session,row.author_frame_id),createdAt:Date.parse(row.created_at)||Date.now(),
          parentId,body,liked:false,likeCount:0};
        setState(prev=>({...prev,totalComments:prev.totalComments+1,myCommentCount:prev.myCommentCount+1,
          posts:prev.posts.map(p=>{
            if(p.id!==postId)return p;
            const parent=parentId && [...p.comments,...p.topComments].find(c=>c.id===parentId);
            const comment={...next,parentName:parent?.author.nickname||""};
            return {...p,commentCount:p.commentCount+1,topComments:topThree([...p.topComments,comment]),
              comments:p.commentsLoaded?[...p.comments,comment]:p.comments};
          })}));
        void refreshLeaders(postId);void refreshStats();
        if(route.name==="post"&&route.postId===postId)void refreshPostComments(postId,0,row.id);
        else updateOne(postId,p=>({...p,commentsLoaded:false}));
        notify(parentId?local("回复已发布","Reply posted"):local("评论已发布","Comment posted"));
        return row.id;
      }catch(e){if(ownsSession())notify(friendlyError(e));}
      finally{writes.current.delete(key);}
    }
    async function deleteComment(postId,commentId){
      const key="remove-comment:"+commentId;
      if(!ownsSession()||writes.current.has(key))return;
      writes.current.add(key);
      try{
        await cloudRemoveComment(postId,commentId);
        if(!ownsSession())return;
        const post=state.posts.find(p=>p.id===postId);
        const mine=post?.comments.some(c=>c.id===commentId&&c.author.uid===session.uid);
        setState(prev=>({...prev,totalComments:Math.max(0,prev.totalComments-1),myCommentCount:Math.max(0,prev.myCommentCount-Number(!!mine)),
          posts:prev.posts.map(p=>p.id!==postId?p:{...p,commentCount:Math.max(0,p.commentCount-1),
            comments:p.comments.filter(c=>c.id!==commentId),topComments:p.topComments.filter(c=>c.id!==commentId)})}));
        void refreshLeaders(postId);void refreshStats();
        void refreshPostComments(postId,Math.max(0,(post?.commentOffset||0)-(post?.comments.length===1?60:0)));
        notify(local("评论已删除","Comment deleted"));
      }catch(e){if(ownsSession())notify(friendlyError(e));}
      finally{writes.current.delete(key);}
    }

    async function createPost(payload, published) {
      if (!ownsSession()) throw new Error(local("请重新登录后发布。","Sign in again to publish."));
      const { id, snapshotSaved } = await cloudCreatePost(session, payload);
      published();
      if (!ownsSession()) return;
      try { await reload(); } catch {
        if (aliveRef.current) {
          setCompose(null);
          notify(local("帖子已发布，列表刷新失败。请稍后刷新，无需重复发布。", "Published. Refresh the list later."));
        }
        return;
      }
      if (!aliveRef.current) return;
      setState(previous => ({
        ...previous,
        posts: previous.posts.map(item => item.id === id ? { ...item, commentsLoaded: true } : item),
      }));
      setCompose(null);
      setRoute({ name: "post", postId: id });
      notify(snapshotSaved ? local("发布成功", "Published") : local("帖子已发布。星球服务升级后可保存头像框。", "Published. Saving frames requires a Planet server update."));
    }

    async function deletePost(postId) {
      try {
        await cloudDeletePost(postId);
        await reload();
        if (!aliveRef.current) return;
        setRoute({ name: "feed" });
        notify(local("帖子已删除", "Post deleted"));
      } catch (failure) {
        notify(friendlyError(failure));
      }
    }

    async function reportCurrent(postId) {
      if (!session) return;
      try {
        await cloudReportPost(session, postId);
        notify(local("举报已提交，管理员会尽快处理。", "Report submitted."));
      } catch (failure) {
        notify(friendlyError(failure));
      }
    }

    async function refreshPostComments(postId,offset=0,focusId=null){
      const token=Symbol();
      pageRequests.current.set(postId,token);
      updateOne(postId,p=>({...p,commentsLoading:true}));
      try{
        const page=await loadPostComments(postId,offset,focusId&&focusId!=="comments"?focusId:null);
        if(pageRequests.current.get(postId)!==token || !ownsSession())return;
        updateOne(postId,p=>({...p,...page,commentsLoaded:true,commentsLoading:false}));
        if(focusId&&focusId!=="comments"&&!page.comments.some(c=>c.id===focusId))
          notify(local("这条评论已不可用","This comment is no longer available"));
      }catch(e){
        if(pageRequests.current.get(postId)!==token||!ownsSession())return;
        updateOne(postId,p=>({...p,commentsLoading:false}));
        notify(friendlyError(e));
      }finally{if(pageRequests.current.get(postId)===token)pageRequests.current.delete(postId);}
    }
    async function openPost(id,focusId=null,fromInbox=false) {
      if(!ownsSession())return;
      if(!state.posts.some(p=>p.id===id)){
        if(!fromInbox)return;
        try{
          const rows=await loadPosts("&status=eq.published&id=eq."+encodeURIComponent(id));
          if(!ownsSession())return;
          const [post]=await hydratePosts(rows.filter(p=>p.id===id),state.directory);
          if(!ownsSession())return;
          if(!post){notify(local("帖子已不可用","Post no longer available"));return;}
          setState(prev=>prev.posts.some(p=>p.id===id)?prev:{...prev,posts:[...prev.posts,post]});
        }catch(e){if(ownsSession())notify(friendlyError(e));return;}
      }
      if(route.name!=="post")returnPosition.current = {route,top:mainRef.current?.scrollTop||0};
      setLightbox(null);
      setRoute({name:"post",postId:id,focusId,fromInbox});
      void refreshPostComments(id,0,focusId);
    }

    function selectBoard(id) {
      setSection("discover");
      setFeedQuery("");
      setBoardId(id);
      setVisibleCount(PAGE_SIZE);
      loadingRef.current = false;
      setRoute({ name: "feed" });
    }

    function selectAllBoards() {
      setSection("discover");
      setFeedQuery("");
      setBoardId(null);
      setVisibleCount(PAGE_SIZE);
      loadingRef.current = false;
      setRoute({ name: "feed" });
    }

    if (state.phase === "boot") {
      return (
        <div ref={planetRoot} className="wd-planet-view wd-cm-view" data-wd-planet-view="" data-wd-community-view="">
          <div className="wd-planet-stars" aria-hidden="true" />
          <div className="wd-cm-boot" role="status">
            <WhaleMark large />
            <LatticeLoader
              label={local("正在连接星球", "Connecting to Planet")}
              doneLabel={local("连接完成", "Connected")}
              errorLabel={local("连接失败", "Failed")}
              pattern="orbit"
              grid={3}
              shape="round"
              color="var(--wd-cm-accent)"
              cellSize={7}
              gap={2}
              fontSize={13}
              step={90}
              idleOpacity={0.18}
            />
          </div>
        </div>
      );
    }

    if (state.phase === "offline") {
      return (
        <div ref={planetRoot} className="wd-planet-view wd-cm-view" data-wd-planet-view="" data-wd-community-view="">
          <div className="wd-planet-stars" aria-hidden="true" />
          <div className="wd-cm-offline">
            <span className="wd-cm-offline-mark"><Icon name="globe" size={26} /></span>
            <span className="wd-cm-offline-kicker">WHALE DREAM / CONNECTION</span>
            <h1>{local("星球服务暂时无法连接", "Planet is unreachable")}</h1>
            <p>{state.offlineMessage || local("网络连接失败，请稍后重试。", "Network failed. Please try again.")}</p>
            <p className="wd-cm-offline-hint">{local(
              "星球服务部署在东京（Supabase）。国内网络可能无法直连，请检查网络或开启代理后重试。",
              "The service runs on Supabase Tokyo. Use a proxy if your network cannot reach it."
            )}</p>
            <div className="wd-cm-offline-actions">
              <button type="button" className="wd-cm-btn wd-cm-btn-primary" onClick={connect}>
                <Icon name="spark" size={14} />
                {local("重新连接", "Retry")}
              </button>
              <button type="button" className="wd-cm-btn wd-cm-btn-soft" onClick={logout}>
                <Icon name="logout" size={14} />
                {local("退出当前账号", "Sign out")}
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (state.phase !== "ready" || !session) {
      return (
        <div ref={planetRoot} className="wd-planet-view wd-cm-view" data-wd-planet-view="" data-wd-community-view="">
          <div className="wd-planet-stars" aria-hidden="true" />
          <Gate onEnter={enterCommunity} initialMode={state.gateMode} initialNotice={state.gateNotice} />
        </div>
      );
    }

    const activeBoard = boardId ? boardOf(boardId) : null;
    const published = state.posts.filter(post => !post.deletedAt);
    const saved = published.filter(post => post.saved).sort((a,b) => b.savedAt - a.savedAt);
    const scoped = section === "saved" ? saved : activeBoard ? published.filter(post => post.boardId === activeBoard.id) : published;
    const normalizedQuery = feedQuery.trim().toLocaleLowerCase();
    const searched = normalizedQuery ? scoped.filter(post => [post.title, post.body, post.author?.nickname, boardOf(post.boardId)?.name]
      .filter(Boolean).join(" ").toLocaleLowerCase().includes(normalizedQuery)) : scoped;
    const feed = section==="saved"?searched:sortFeed(searched,tab,now,activeBoard?"boardPinned":"pinned");
    const visibleFeed = feed.slice(0, visibleCount);
    const hasMore = visibleCount < feed.length;
    const counts = { all:state.postTotal??published.length,...state.boardCounts };
    const currentPost = route.name === "post" ? state.posts.find(post => post.id === route.postId) : null;
    const activeCount=activeBoard?state.boardMembers[activeBoard.id]||0:state.memberCount;
    const isBoard=!!activeBoard&&section==="discover";
    const pinHere=isBoard&&!route.fromInbox&&currentPost?.boardId===activeBoard.id;
    const postCount=normalizedQuery||section==="saved"?feed.length:counts[boardId||"all"]??feed.length;
    const canLoadEarlier=!!cursor && (section==="saved" || scoped.length < (counts[boardId || "all"]??Infinity));

    const composeNew = () => setCompose({ boardId: boardId || BOARDS[0].id });

    function loadMore() {
      if (loadingRef.current) return;
      if (!hasMore) {
        if (canLoadEarlier && !fetching) {
          void loadEarlier();
          if (!normalizedQuery) setVisibleCount(n=>n+PAGE_SIZE);
        }
        return;
      }
      loadingRef.current = true;
      setVisibleCount(count => Math.min(count + PAGE_SIZE, feed.length));
      window.setTimeout(() => { loadingRef.current = false; }, 260);
    }

    function handleMainScroll() {
      if (route.name !== "feed" || section === "shares" || !hasMore) return;
      const node = mainRef.current;
      if (!node) return;
      if (node.scrollTop + node.clientHeight >= node.scrollHeight - 160) loadMore();
    }

    function changeSection(next) {
      setSection(next);
      setFeedQuery("");
      setBoardId(null);
      setRoute({name:"feed"});
      setVisibleCount(PAGE_SIZE);
    }

    const showFeature = section==="discover"&&!normalizedQuery;
    const picks = scoped.filter(post => isBoard?post.boardPinned:post.pinned).sort((a,b)=>b.createdAt-a.createdAt);
    const feedView = section === "shares" ? (
      <ShareHub key={session.uid} session={session} sessionId={sessionId} query={feedQuery} />
    ) : (
      <div className={"wd-sky-feed" + (showFeature ? " has-hero" : "")}>
        {showFeature && <Spotlight key={boardId||"all"} featured={picks} board={activeBoard} onOpen={openPost}
          onCompose={composeNew} suspended={!!compose||!!lightbox} onShare={()=>changeSection("shares")}/>}
        <div className="wd-sky-width">
          {section==="discover"&&<Worlds active={boardId} counts={counts} onSelect={selectBoard} onAll={selectAllBoards}/>}
          <div className="wd-sky-grid">
            <section className="wd-sky-list">
              <div className="wd-sky-titlebar">
                <h2>{normalizedQuery ? local("搜索结果", "Results") : section === "saved" ?
                  local("我的收藏", "Saved") : activeBoard?.name || local("星球动态", "Activity")}</h2>
                {section !== "saved" && <div role="group" aria-label={local("排序", "Sort")}>
                  {[
                    ["recommend", local("推荐", "Picks")],
                    ["latest", local("最新", "Latest")],
                    ["hot", local("热门", "Popular")],
                  ].map(([key, label]) => <button key={key} type="button" aria-pressed={tab === key}
                    onClick={() => setTab(key)}>{label}</button>)}
                </div>}
                <span aria-live="polite" className="wd-sky-stats">
                  {section==="discover"&&<span>{activeCount}{isBoard?local(" 人参与"," contributors"):local(" 位成员"," members")} · </span>}
                  {postCount}{local(" 篇帖子"," posts")}
                </span>
              </div>
              {visibleFeed.map(post => <PostCard key={post.id} post={post} session={session} now={now}
                boardOnly={isBoard} onComment={addComment} onCommentLike={toggleCommentLike}
                onOpen={openPost} onOpenImage={setLightbox} onLike={id => toggleReaction(id, "likes")} onSave={id => toggleReaction(id, "saves")}
                canRecommend={canManageRecommendations(session)} onRecommend={updateRecommendation}
                recommendationPending={pinning.has(post.id)} />)}
              {!feed.length && !fetching && !canLoadEarlier && <div className="wd-sky-empty" role="status">
                <Icon name={section === "saved" ? "bookmark" : "compass"} size={28} />
                <h3>{normalizedQuery ? local("没有匹配的帖子", "No matches") : section === "saved" ?
                  local("你收藏的帖子会出现在这里", "Saved posts will appear here") : local("这个星域还没有帖子", "No posts yet")}</h3>
                <button type="button" className="wd-sky-primary" onClick={normalizedQuery ? () => setFeedQuery("") :
                  section === "saved" ? selectAllBoards : composeNew}>
                  {normalizedQuery ? local("清除搜索", "Clear search") : section === "saved" ?
                    local("去发现", "Discover") : local("发布第一帖", "Start a discussion")}
                </button>
              </div>}
              {(hasMore || canLoadEarlier || fetching) && <button type="button" className="wd-sky-load" disabled={!hasMore && fetching} onClick={loadMore}>
                {!hasMore && fetching ? local("正在加载…","Loading…") : normalizedQuery && !hasMore ? local("继续搜索更早的帖子","Search older posts") :
                  local("加载更多", "Load more")}
                {hasMore && " · "+visibleFeed.length+" / "+postCount} <Icon name="chevronDown" /></button>}
            </section>
            <OrbitAside popular={(activeBoard?scoped:published).slice().sort((a,b)=>b.likeCount-a.likeCount||b.commentCount-a.commentCount||b.createdAt-a.createdAt).filter(p=>p.likeCount>0)}
              saved={section === "saved" ? [] : saved} onOpen={openPost} onSaved={() => changeSection("saved")}
              announcements={ANNOUNCEMENTS} rules={RULES} />
          </div>
        </div>
      </div>
    );

    const postView = currentPost && !currentPost.deletedAt ? (
      <PostDetail
        key={currentPost.id}
        post={currentPost}
        boardOnly={pinHere} focusId={route.focusId} onPage={refreshPostComments} onCommentLike={toggleCommentLike}
        session={session}
        now={now}
        onBack={() => setRoute(returnPosition.current?.route || { name: "feed" })}
        canRecommend={canManageRecommendations(session)} onRecommend={updateRecommendation}
        recommendationPending={pinning.has(currentPost.id)}
        onLike={id => toggleReaction(id, "likes")}
        onSave={id => toggleReaction(id, "saves")}
        onComment={addComment}
        onDeleteComment={deleteComment}
        onDelete={deletePost}
        onReport={() => reportCurrent(currentPost.id)}
        onOpenImage={setLightbox}
      />
    ) : (
      <div className="wd-cm-empty-card">
        <span className="wd-cm-empty-icon"><Icon name="compass" size={24} /></span>
        <h3>{local("帖子不存在或已删除", "Post unavailable")}</h3>
        <button type="button" className="wd-cm-btn wd-cm-btn-soft" onClick={() => setRoute({ name: "feed" })}>{local("返回信息流", "Back to feed")}</button>
      </div>
    );

    return (
      <div ref={planetRoot} className="wd-planet-view wd-cm-view" data-wd-planet-view="" data-wd-community-view="">
        <div className="wd-planet-stars" aria-hidden="true" />
        <div className="wd-cm-shell wd-orbit-shell">
          <SkyHeader onOpen={openPost} onNotice={notify} section={section} query={feedQuery} onSection={changeSection}
            session={{...session,frameId:currentThemeFrame()}} profile={route.name === "profile"}
            onCompose={composeNew} onProfile={() => setRoute({name:"profile"})}
            onSearch={value => { if (route.name !== "feed") setRoute({name:"feed"}); setFeedQuery(value); }} />
          <main ref={mainRef} className="wd-cm-main" onScroll={handleMainScroll}>
              <div className={"wd-cm-page" + (route.name === "feed" ? "" : " wd-sky-subpage")}>
                {route.name === "feed" ? feedView : null}
                {route.name === "profile" ? (
                  <ProfilePage
                    session={session}
                    store={state}
                    now={now}
                    myCommentCount={state.myCommentCount}
                    onOpenPost={openPost}
                    onLogout={logout}
                    onBack={selectAllBoards}
                  />
                ) : null}
                {route.name === "post" ? postView : null}
              </div>
          </main>
          {compose ? (
            <DraftComposer key={session.uid} ownerKey={draftKey(session)}
              defaultBoard={compose.boardId}
              onOpenImage={setLightbox}
              onClose={() => setCompose(null)}
              onSubmit={createPost}
            />
          ) : null}
          {lightbox && <Lightbox selection={lightbox} onClose={() => setLightbox(null)} />}
          {toast ? (
            <div className="wd-cm-toast" role="status">
              <span className="wd-cm-toast-dot" />
              {toast}
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  const styles = `﻿.wd-cm-view{--wd-cm-ink:#eaf2ff;--wd-cm-muted:#a9bbd6;--wd-cm-dim:#7f93b3;--wd-cm-line:rgba(164,194,240,.14);--wd-cm-line-strong:rgba(164,194,240,.26);--wd-cm-panel:linear-gradient(180deg,rgba(13,29,54,.8),rgba(8,19,37,.74));--wd-cm-panel-solid:rgba(8,19,37,.94);--wd-cm-accent:#8ec8ff;--wd-cm-accent-2:#b9a7ff;--wd-cm-warm:#ffcf8a;--wd-cm-danger:#ff8fa3;--wd-cm-ok:#7fe0b0;position:relative;color:var(--wd-cm-ink);font-family:inherit;font-size:13.5px;line-height:1.6;text-align:left;overflow:hidden}
.wd-cm-view *{box-sizing:border-box}
.wd-cm-view button,.wd-cm-view input,.wd-cm-view textarea,.wd-cm-view select{font:inherit}
.wd-cm-view button{color:inherit}
.wd-cm-view :is(button,input,textarea,select):focus-visible{outline:2px solid var(--wd-cm-accent);outline-offset:2px}
.wd-cm-icon{display:block;flex:none;overflow:visible}
.wd-cm-shell{position:absolute;inset:0;z-index:1;display:flex;flex-direction:column;overflow:hidden;padding:clamp(12px,1.8vw,20px) clamp(14px,2.2vw,28px) 0;background:radial-gradient(980px 62% at 80% -12%,rgba(104,146,255,.18),transparent 62%),radial-gradient(760px 52% at 4% 112%,rgba(142,96,230,.12),transparent 60%),linear-gradient(180deg,rgba(3,9,21,.22),rgba(3,9,21,.68) 58%,rgba(3,9,21,.84))}
.wd-cm-topbar{display:flex;align-items:center;gap:14px;flex:none;padding-bottom:13px}
.wd-cm-brand{display:flex;align-items:center;gap:10px;min-width:0}
.wd-cm-mark{flex:none;display:grid;place-items:center;width:38px;height:38px;border-radius:13px;background:linear-gradient(145deg,#a9d4ff,#a995ff);box-shadow:0 0 26px rgba(106,160,255,.34),inset 0 0 12px rgba(255,255,255,.28)}
.wd-cm-mark.is-large{width:46px;height:46px;border-radius:15px}
.wd-cm-mark-glyph{font-size:20px;font-weight:800;color:#071326;letter-spacing:-.02em}
.wd-cm-mark.is-large .wd-cm-mark-glyph{font-size:24px}
.wd-cm-brand-text{display:flex;flex-direction:column;min-width:0;gap:1px}
.wd-cm-title{display:flex;align-items:center;gap:7px;font-size:15.5px;font-weight:760;letter-spacing:.02em;white-space:nowrap}
.wd-cm-sub{font-size:11px;color:var(--wd-cm-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wd-cm-demo{font-size:9.5px;font-weight:650;color:#a9ddff;border:1px solid rgba(142,200,255,.3);background:rgba(78,137,220,.16);padding:1px 6px;border-radius:999px;white-space:nowrap;letter-spacing:.02em}
.wd-cm-nav{display:flex;align-items:center;gap:2px;margin-left:auto;padding:3px;border:1px solid var(--wd-cm-line);background:rgba(6,15,31,.52);border-radius:12px;flex:none}
.wd-cm-nav-item{display:flex;align-items:center;gap:6px;border:0;background:transparent;color:var(--wd-cm-muted);padding:5px 11px;border-radius:9px;cursor:pointer;white-space:nowrap;font-size:12px;transition:background .18s ease,color .18s ease}
.wd-cm-nav-item:hover{color:var(--wd-cm-ink);background:rgba(150,185,245,.1)}
.wd-cm-nav-item.is-active{color:#071326;background:linear-gradient(135deg,#b8dcff,#c9b8ff);font-weight:720;box-shadow:0 4px 14px rgba(112,164,255,.22)}
.wd-cm-top-actions{display:flex;align-items:center;gap:8px;flex:none}
.wd-cm-user{display:flex;align-items:center;gap:7px;border:1px solid transparent;background:transparent;color:var(--wd-cm-ink);padding:3px 8px 3px 3px;border-radius:999px;cursor:pointer}
.wd-cm-user:hover{background:rgba(150,185,245,.1);border-color:var(--wd-cm-line)}
.wd-cm-user.is-active{background:rgba(142,200,255,.12);border-color:rgba(142,200,255,.3)}
.wd-cm-user-name{max-width:100px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:var(--wd-cm-muted)}
.wd-cm-user-arrow{color:var(--wd-cm-dim)}
.wd-cm-mobilenav{display:none;gap:3px;padding:3px;border:1px solid var(--wd-cm-line);background:rgba(6,15,31,.56);border-radius:12px;flex:none;margin-bottom:9px}
.wd-cm-mobilenav-item{flex:1;display:flex;align-items:center;justify-content:center;gap:5px;height:32px;border:1px solid transparent;border-radius:9px;background:transparent;color:var(--wd-cm-muted);font-size:11.5px;cursor:pointer}
.wd-cm-mobilenav-item.is-active{color:#071326;background:linear-gradient(135deg,#b8dcff,#c9b8ff);font-weight:700}
.wd-cm-boardstrip{display:none;gap:6px;overflow-x:auto;flex:none;padding:0 0 10px;scrollbar-width:none;-webkit-mask-image:linear-gradient(90deg,#000 0,#000 calc(100% - 20px),transparent);mask-image:linear-gradient(90deg,#000 0,#000 calc(100% - 20px),transparent)}
.wd-cm-boardstrip::-webkit-scrollbar{display:none}
.wd-cm-strip-board{display:flex;align-items:center;gap:6px;flex:none;border:1px solid var(--wd-cm-line);background:rgba(7,16,33,.58);color:var(--wd-cm-muted);border-radius:999px;padding:4px 10px 4px 5px;font-size:11.5px;cursor:pointer;white-space:nowrap}
.wd-cm-strip-board .wd-cm-board-glyph{width:20px !important;height:20px !important;border-radius:6px;font-size:9px !important}
.wd-cm-strip-board.is-active{color:var(--wd-cm-strip,#dbe9ff);border-color:var(--wd-cm-strip,rgba(164,194,240,.3));background:rgba(100,150,230,.14)}
.wd-cm-layout{flex:1 1 auto;min-height:0;display:grid;grid-template-columns:200px minmax(0,1fr) 264px;gap:18px;justify-content:center;padding-bottom:16px}
.wd-cm-rail{min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding-right:2px;scrollbar-width:thin;scrollbar-color:rgba(150,180,230,.28) transparent}
.wd-cm-rail::-webkit-scrollbar,.wd-cm-main::-webkit-scrollbar,.wd-cm-modal-body::-webkit-scrollbar{width:6px}
.wd-cm-rail::-webkit-scrollbar-thumb,.wd-cm-main::-webkit-scrollbar-thumb,.wd-cm-modal-body::-webkit-scrollbar-thumb{background:rgba(150,180,230,.22);border-radius:99px}
.wd-cm-rail::-webkit-scrollbar-track,.wd-cm-main::-webkit-scrollbar-track,.wd-cm-modal-body::-webkit-scrollbar-track{background:transparent}
.wd-cm-me{display:flex;align-items:center;gap:9px;width:100%;padding:9px 10px;border:1px solid var(--wd-cm-line);border-radius:14px;background:var(--wd-cm-panel);text-align:left;cursor:pointer;transition:border-color .18s ease,background .18s ease}
.wd-cm-me:hover{border-color:var(--wd-cm-line-strong);background:linear-gradient(180deg,rgba(18,38,68,.86),rgba(9,21,40,.8))}
.wd-cm-me>.wd-cm-icon{margin-left:auto;color:var(--wd-cm-dim)}
.wd-cm-me-main{display:flex;flex-direction:column;min-width:0;gap:1px}
.wd-cm-me-main strong{font-size:12.5px;font-weight:680;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wd-cm-me-main span{font-size:10px;color:var(--wd-cm-dim);white-space:nowrap}
.wd-cm-panel-nav{padding:8px;border:1px solid var(--wd-cm-line);border-radius:14px;background:var(--wd-cm-panel)}
.wd-cm-panel-head{display:flex;align-items:center;justify-content:space-between;padding:3px 7px 7px;font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--wd-cm-dim)}
.wd-cm-panel-count{font-size:9.5px;letter-spacing:.02em;color:rgba(127,147,179,.8);font-weight:500;text-transform:none}
.wd-cm-board{position:relative;display:flex;align-items:center;gap:8px;width:100%;min-height:36px;padding:4px 7px;border:1px solid transparent;border-radius:9px;background:transparent;color:var(--wd-cm-muted);cursor:pointer;text-align:left;transition:background .16s ease,border-color .16s ease,color .16s ease}
.wd-cm-board:hover{background:rgba(150,185,245,.08);color:var(--wd-cm-ink)}
.wd-cm-board.is-active{background:linear-gradient(90deg,rgba(100,155,235,.18),rgba(150,120,245,.06));border-color:var(--wd-cm-line-strong);color:var(--wd-cm-ink);box-shadow:inset 2px 0 0 var(--wd-cm-item,rgba(164,194,240,.55))}
.wd-cm-board-glyph{flex:none;display:grid;place-items:center;border:1px solid rgba(180,205,255,.2);border-radius:8px;font-weight:700;background:rgba(20,40,72,.6);color:#cfe0ff;line-height:1}
.wd-cm-board-glyph-all{background:rgba(142,200,255,.12);border-color:rgba(142,200,255,.26);color:#a9d4ff}
.wd-cm-board-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px}
.wd-cm-board-count{font-size:10px;color:var(--wd-cm-dim);font-variant-numeric:tabular-nums;flex:none}
.wd-cm-rail-note{display:flex;gap:7px;padding:10px 11px;border:1px dashed rgba(164,194,240,.16);border-radius:12px;color:var(--wd-cm-dim)}
.wd-cm-rail-note .wd-cm-icon{color:#9fc8ff;margin-top:2px}
.wd-cm-rail-note p{margin:0;font-size:10.5px;line-height:1.55}
.wd-cm-side-card{padding:14px;border:1px solid var(--wd-cm-line);border-radius:14px;background:var(--wd-cm-panel)}
.wd-cm-side-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:9px;font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--wd-cm-dim)}
.wd-cm-live-dot{width:5px;height:5px;border-radius:50%;background:var(--wd-cm-ok);box-shadow:0 0 8px rgba(127,224,176,.75)}
.wd-cm-announce{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:9px;font-size:11.5px;line-height:1.65;color:var(--wd-cm-muted)}
.wd-cm-announce li{display:flex;gap:8px}
.wd-cm-announce-index{flex:none;font-size:9px;color:#9fc8ff;border:1px solid rgba(142,200,255,.22);border-radius:4px;padding:0 4px;height:15px;line-height:14px;font-variant-numeric:tabular-nums;margin-top:2px}
.wd-cm-quick{display:flex;flex-direction:column;gap:2px}
.wd-cm-quick-item{display:flex;align-items:center;gap:8px;width:100%;height:34px;padding:0 6px;border:0;border-radius:8px;background:transparent;color:var(--wd-cm-muted);font-size:11.5px;text-align:left;cursor:pointer}
.wd-cm-quick-item:hover{background:rgba(150,185,245,.09);color:var(--wd-cm-ink)}
.wd-cm-quick-icon{display:grid;place-items:center;width:24px;height:24px;border-radius:7px;background:rgba(142,200,255,.1);color:#a9d4ff}
.wd-cm-quick-arrow{margin-left:auto;color:var(--wd-cm-dim)}
.wd-cm-status{display:flex;align-items:center;gap:7px;font-size:11.5px;color:#cfe0ff;margin-bottom:5px}
.wd-cm-status-dot{width:6px;height:6px;border-radius:50%;background:var(--wd-cm-warm);box-shadow:0 0 9px rgba(255,207,138,.6)}
.wd-cm-demo-card p{margin:0 0 8px;font-size:10.5px;line-height:1.6;color:var(--wd-cm-dim)}
.wd-cm-demo-stats{display:flex;flex-wrap:wrap;gap:5px 12px;font-size:10.5px;color:var(--wd-cm-dim)}
.wd-cm-demo-stats b{color:#dbe9ff;font-weight:680;font-variant-numeric:tabular-nums}
.wd-cm-rules{margin:0;padding:0;list-style:none;counter-reset:rule;display:flex;flex-direction:column;gap:7px;font-size:10.8px;line-height:1.55;color:var(--wd-cm-muted)}
.wd-cm-rules li{position:relative;padding-left:15px}
.wd-cm-rules li::before{counter-increment:rule;content:counter(rule);position:absolute;left:0;top:1px;width:11px;height:13px;display:grid;place-items:center;font-size:8.5px;line-height:1;color:#9fc8ff;border:1px solid rgba(142,200,255,.26);border-radius:4px}
.wd-cm-main{min-height:0;overflow-y:auto;overflow-x:hidden;padding-right:4px;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:rgba(150,180,230,.28) transparent}
.wd-cm-page{width:100%;max-width:760px;margin:0 auto;padding-bottom:16px}
.wd-cm-feed{display:flex;flex-direction:column;gap:12px}
.wd-cm-hero{position:relative;display:flex;align-items:center;gap:16px;padding:20px 22px;border:1px solid var(--wd-cm-line);border-radius:18px;overflow:hidden;background:linear-gradient(120deg,rgba(27,58,104,.78),rgba(15,30,58,.72) 52%,rgba(24,32,72,.6));box-shadow:0 18px 46px rgba(1,6,18,.24)}
.wd-cm-hero::before{content:"";position:absolute;inset:0;background-image:radial-gradient(1px 1px at 18% 30%,rgba(255,255,255,.8),transparent),radial-gradient(1px 1px at 62% 18%,rgba(190,220,255,.75),transparent),radial-gradient(1.2px 1.2px at 82% 72%,rgba(255,255,255,.65),transparent),radial-gradient(1px 1px at 40% 80%,rgba(190,220,255,.6),transparent);opacity:.6;pointer-events:none}
.wd-cm-hero-main{position:relative;z-index:2;flex:1;min-width:0}
.wd-cm-hero-kicker{font-size:10.5px;font-weight:600;letter-spacing:.1em;color:#a9d4ff;text-transform:uppercase}
.wd-cm-hero-title{margin:5px 0 5px;font-size:22px;line-height:1.35;font-weight:780;letter-spacing:.01em;color:#f4f9ff}
.wd-cm-hero-text{margin:0;max-width:480px;font-size:12px;line-height:1.7;color:var(--wd-cm-muted)}
.wd-cm-hero-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:13px}
.wd-cm-today{display:inline-flex;align-items:center;gap:7px;margin-top:12px;padding:5px 10px;border:1px solid color-mix(in srgb,var(--wd-accent,var(--dsw-alias-state-business-primary,#8d9efc)) 30%,transparent);border-radius:99px;background:color-mix(in srgb,var(--wd-accent,var(--dsw-alias-state-business-primary,#8d9efc)) 7%,transparent);color:var(--wd-cm-dim);font-size:10px}
.wd-cm-today-dot{width:7px;height:7px;border-radius:50%;background:var(--wd-accent,var(--dsw-alias-state-business-primary,#8d9efc));box-shadow:0 0 0 4px color-mix(in srgb,var(--wd-accent,var(--dsw-alias-state-business-primary,#8d9efc)) 12%,transparent)}
.wd-cm-today small{font-size:9px;opacity:.8}
.wd-cm-hero-stats{display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:14px;font-size:10.5px;color:var(--wd-cm-dim)}
.wd-cm-hero-stats b{color:#e4efff;font-weight:700;font-variant-numeric:tabular-nums}
.wd-cm-hero-orbit{position:relative;flex:none;width:170px;height:130px;pointer-events:none}
.wd-cm-orbit-ring{position:absolute;left:50%;top:50%;border:1px solid rgba(164,203,255,.24);border-radius:50%;transform:translate(-50%,-50%) rotate(-18deg)}
.wd-cm-orbit-ring.ring-a{width:148px;height:64px}
.wd-cm-orbit-ring.ring-b{width:112px;height:96px;border-color:rgba(185,167,255,.2);transform:translate(-50%,-50%) rotate(28deg)}
.wd-cm-orbit-core{position:absolute;left:50%;top:50%;display:grid;place-items:center;width:46px;height:46px;transform:translate(-50%,-50%);border-radius:14px;background:linear-gradient(145deg,#a9d4ff,#b9a7ff);color:#071326;font-size:20px;font-weight:800;box-shadow:0 0 30px rgba(120,170,255,.35)}
.wd-cm-orbit-dot{position:absolute;width:6px;height:6px;border-radius:50%;background:#cfe6ff;box-shadow:0 0 9px rgba(180,215,255,.8)}
.wd-cm-orbit-dot.dot-a{left:16px;top:34px}
.wd-cm-orbit-dot.dot-b{right:12px;bottom:26px;background:#d8c7ff;box-shadow:0 0 9px rgba(185,167,255,.8)}
.wd-cm-feedbar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0 2px}
.wd-cm-tabs,.wd-cm-profile-tabs{display:flex;gap:2px;padding:3px;border:1px solid var(--wd-cm-line);background:rgba(6,15,31,.48);border-radius:11px;flex:none}
.wd-cm-tab{border:1px solid transparent;background:transparent;color:var(--wd-cm-muted);padding:4px 12px;border-radius:8px;cursor:pointer;font-size:11.5px;white-space:nowrap}
.wd-cm-tab:hover{color:var(--wd-cm-ink);background:rgba(150,185,245,.09)}
.wd-cm-tab.is-active{color:#ddeaff;border-color:var(--wd-cm-line-strong);background:rgba(142,200,255,.13);font-weight:650}
.wd-cm-feedcount{font-size:10.5px;color:var(--wd-cm-dim);font-variant-numeric:tabular-nums;white-space:nowrap}
.wd-cm-post-list{display:flex;flex-direction:column;gap:10px}
.wd-cm-post{position:relative;padding:15px 18px 10px 20px;border:1px solid var(--wd-cm-line);border-radius:16px;background:linear-gradient(180deg,rgba(15,33,61,.8),rgba(8,19,37,.74));box-shadow:0 10px 28px rgba(1,6,18,.16);overflow:hidden;transition:border-color .18s ease,background .18s ease,transform .18s ease}
.wd-cm-post::before{content:"";position:absolute;left:0;top:14px;bottom:14px;width:2px;border-radius:2px;background:var(--wd-cm-post-accent,rgba(164,194,240,.4));opacity:.55}
.wd-cm-post:hover{border-color:var(--wd-cm-line-strong);background:linear-gradient(180deg,rgba(19,41,74,.86),rgba(9,21,40,.78));transform:translateY(-1px)}
.wd-cm-post.is-pinned{background:linear-gradient(180deg,rgba(23,48,88,.86),rgba(9,21,40,.76))}
.wd-cm-post-head{display:flex;align-items:flex-start;gap:10px}
.wd-cm-avatar{flex:none;display:grid;place-items:center;border-radius:50%;color:#071120;font-weight:800;box-shadow:inset 0 0 0 1px rgba(255,255,255,.16);letter-spacing:-.01em;line-height:1}
.wd-cm-post-author{flex:1;min-width:0}
.wd-cm-post-name{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12.5px;font-weight:680;color:#e6f0ff}
.wd-cm-self{font-size:9.5px;font-weight:600;color:#a9d4ff;border:1px solid rgba(142,200,255,.28);background:rgba(80,140,220,.12);border-radius:5px;padding:0 4px;line-height:15px}
.wd-cm-badge{font-size:9.5px;font-weight:600;color:#a9d4ff;border:1px solid rgba(142,200,255,.3);background:rgba(78,137,220,.14);border-radius:5px;padding:0 5px;line-height:15px}
.wd-cm-badge-gold{color:#ffd58a;border-color:rgba(251,191,36,.36);background:rgba(251,191,36,.1)}
.wd-cm-post-meta{display:flex;align-items:center;gap:7px;margin-top:3px;flex-wrap:wrap}
.wd-cm-chip{display:inline-flex;align-items:center;gap:4px;font-size:10px;border:1px solid transparent;border-radius:999px;padding:0 7px;line-height:17px;white-space:nowrap}
.wd-cm-chip-dot{width:4px;height:4px;border-radius:50%}
.wd-cm-post-time{font-size:10px;color:var(--wd-cm-dim);white-space:nowrap}
.wd-cm-post-content{padding:9px 0 1px;cursor:pointer;border-radius:10px}
.wd-cm-post-content:focus-visible{outline:2px solid var(--wd-cm-accent);outline-offset:3px}
.wd-cm-post-title{margin:0 0 5px;font-size:16px;font-weight:740;line-height:1.45;color:#f2f7ff;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.wd-cm-post-body{margin:0;font-size:13px;line-height:1.65;color:var(--wd-cm-muted);overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;word-break:break-word}
.wd-cm-media{display:grid;gap:6px;margin-top:10px}
.wd-cm-media.count-1{grid-template-columns:minmax(0,1fr);max-width:460px}
.wd-cm-media.count-2{grid-template-columns:repeat(2,minmax(0,1fr))}
.wd-cm-media.count-3{grid-template-columns:repeat(3,minmax(0,1fr))}
.wd-cm-media-item{position:relative;display:block;width:100%;aspect-ratio:16/10;padding:0;border:1px solid var(--wd-cm-line);border-radius:10px;overflow:hidden;background:rgba(5,12,26,.6);cursor:zoom-in}
.wd-cm-media.is-single .wd-cm-media-item{aspect-ratio:auto;max-height:340px}
.wd-cm-media-item img{display:block;width:100%;height:100%;object-fit:cover}
.wd-cm-media.is-single .wd-cm-media-item img{height:auto;max-height:340px;object-fit:contain}
.wd-cm-media-item:hover img{transform:scale(1.02)}
.wd-cm-media-item img{transition:transform .3s ease}
.wd-cm-media-more{position:absolute;right:6px;bottom:6px;font-size:10.5px;color:#fff;background:rgba(4,10,22,.72);border-radius:999px;padding:1px 7px}
.wd-cm-post-actions{display:flex;align-items:center;gap:18px;margin-top:12px;padding-top:0;border-top:0}
.wd-cm-action{display:inline-flex;align-items:center;gap:7px;min-height:32px;padding:4px 6px;border:0;background:transparent;color:#2b3648;border-radius:6px;cursor:pointer;font-size:13px;font-weight:500;line-height:1.2;transition:color .16s ease}
.wd-cm-action svg{flex:none;transition:transform .18s ease}
.wd-cm-action:hover{background:transparent;color:#5544ce}
.wd-cm-action:hover svg{transform:scale(1.08)}
.wd-cm-action:active svg{transform:scale(.94)}
.wd-cm-action:focus-visible{outline:2px solid var(--wd-cm-accent,#7c5cff);outline-offset:2px}
.wd-cm-action em{display:inline;min-width:0;height:auto;padding:0;border-radius:0;background:transparent;color:inherit;font-style:normal;font-variant-numeric:tabular-nums;font-size:12px;font-weight:400;line-height:1;opacity:.55}
.wd-cm-action.is-liked{color:#e83e6d;background:transparent;border-color:transparent;box-shadow:none}
.wd-cm-action.is-saved{color:#b7791f;background:transparent;border-color:transparent;box-shadow:none}
.wd-cm-action.is-liked svg{animation:wd-cm-heart-pop .34s cubic-bezier(.2,1.5,.5,1)}
@keyframes wd-cm-heart-pop{0%{transform:scale(.72)}55%{transform:scale(1.24)}100%{transform:scale(1)}}
.wd-cm-read{display:inline-flex;align-items:center;gap:4px;margin-left:auto;border:0;background:transparent;color:#8a93a8;font-size:11.5px;cursor:pointer;padding:0;border-radius:0;transition:color .16s ease}
.wd-cm-read:hover{background:transparent;color:#4b3fd1}
.wd-cm-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:32px;border:1px solid var(--wd-cm-line-strong);background:rgba(150,185,245,.08);color:var(--wd-cm-ink);border-radius:9px;padding:5px 13px;cursor:pointer;font-size:11.5px;white-space:nowrap;transition:background .18s ease,border-color .18s ease,transform .18s ease}
.wd-cm-btn:hover:not(:disabled){background:rgba(150,185,245,.16);border-color:rgba(190,214,255,.36)}
.wd-cm-btn:active:not(:disabled){transform:translateY(1px)}
.wd-cm-btn:disabled{opacity:.5;cursor:default}
.wd-cm-btn-primary{background:linear-gradient(135deg,#9fcbff,#c0adff);border-color:transparent;color:#071326;font-weight:720;box-shadow:0 5px 18px rgba(112,164,255,.18)}
.wd-cm-btn-primary:hover:not(:disabled){background:linear-gradient(135deg,#b3d7ff,#d0c2ff)}
.wd-cm-btn-soft{background:rgba(150,185,245,.1);border-color:var(--wd-cm-line)}
.wd-cm-btn-ghost{background:transparent;border-color:var(--wd-cm-line);color:var(--wd-cm-muted)}
.wd-cm-btn-danger{border-color:rgba(255,143,163,.4);color:#ffd7dd;background:rgba(255,143,163,.14)}
.wd-cm-btn-sm{min-height:32px;padding:4px 10px;font-size:11px}
.wd-cm-icon-btn{display:grid;place-items:center;width:32px;height:32px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--wd-cm-dim);cursor:pointer}
.wd-cm-icon-btn:hover{background:rgba(150,185,245,.1);color:var(--wd-cm-ink);border-color:var(--wd-cm-line)}
.wd-cm-icon-btn.is-danger:hover{color:#ffd7dd;background:rgba(255,143,163,.12);border-color:rgba(255,143,163,.3)}
.wd-cm-empty-card{display:flex;flex-direction:column;align-items:center;gap:8px;padding:38px 22px;border:1px dashed rgba(164,194,240,.2);border-radius:16px;background:rgba(8,19,37,.42);text-align:center}
.wd-cm-empty-card h3{margin:2px 0 0;font-size:15px;font-weight:700}
.wd-cm-empty-card p{margin:0 0 4px;font-size:11.5px;color:var(--wd-cm-muted)}
.wd-cm-empty-icon{display:grid;place-items:center;width:48px;height:48px;border-radius:15px;background:rgba(142,200,255,.09);border:1px solid rgba(142,200,255,.2);color:#a9d4ff}
.wd-cm-empty{display:flex;align-items:center;justify-content:center;gap:9px;padding:18px;color:var(--wd-cm-dim);font-size:11.5px;text-align:center}
.wd-cm-empty p{margin:0}
.wd-cm-empty-icon{flex:none}
.wd-cm-empty-comments{padding:22px 10px}
.wd-cm-empty-profile{padding:26px 12px}
.wd-cm-page-head{padding:2px 2px 0}
.wd-cm-page-head h1{margin:0;font-size:18px;font-weight:760}
.wd-cm-page-head p{margin:4px 0 0}
.wd-cm-detail{display:flex;flex-direction:column;gap:10px;padding-bottom:6px}
.wd-cm-back{display:inline-flex;align-items:center;gap:6px;align-self:flex-start;border:0;background:transparent;color:var(--wd-cm-muted);cursor:pointer;padding:3px 4px;border-radius:7px;font-size:11.5px}
.wd-cm-back:hover{color:var(--wd-cm-ink);background:rgba(150,185,245,.08)}
.wd-cm-detail-main{padding:20px 22px 12px;border:1px solid var(--wd-cm-line);border-radius:18px;background:linear-gradient(180deg,rgba(15,33,61,.84),rgba(8,19,37,.78));box-shadow:0 16px 40px rgba(1,6,18,.2)}
.wd-cm-detail-head-actions{display:flex;align-items:center;gap:1px;margin-left:auto;flex:none}
.wd-cm-detail-title{margin:13px 0 8px;font-size:23px;line-height:1.35;font-weight:790;color:#f6faff;word-break:break-word}
.wd-cm-detail-body{font-size:13.5px;line-height:1.85;color:#cfddf2;white-space:pre-wrap;word-break:break-word}
.wd-cm-detail-actions{display:flex;align-items:center;gap:18px;margin-top:16px;padding-top:0;border-top:0}
.wd-cm-confirm{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:9px;padding:9px 11px;border:1px solid rgba(255,143,163,.28);background:rgba(255,143,163,.08);border-radius:9px;font-size:11.5px;color:#ffd7dd}
.wd-cm-comments-panel{padding:16px 22px 18px;border:1px solid var(--wd-cm-line);border-radius:18px;background:linear-gradient(180deg,rgba(12,27,50,.78),rgba(8,19,37,.72))}
.wd-cm-comments-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px}
.wd-cm-comments-head h2{display:flex;align-items:center;gap:7px;margin:0;font-size:13.5px;font-weight:740}
.wd-cm-comments-count{font-size:10px;color:var(--wd-cm-dim);background:rgba(150,185,245,.1);border-radius:999px;padding:0 6px;line-height:17px;font-weight:600}
.wd-cm-composer{display:flex;align-items:flex-start;gap:9px;margin-bottom:14px}
.wd-cm-composer-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:7px}
.wd-cm-textarea{width:100%;resize:vertical;min-height:62px;border:1px solid var(--wd-cm-line);background:rgba(5,13,28,.6);color:var(--wd-cm-ink);border-radius:10px;padding:9px 11px;line-height:1.65;font-size:12px}
.wd-cm-textarea::placeholder,.wd-cm-input::placeholder{color:rgba(169,187,214,.48)}
.wd-cm-textarea:focus,.wd-cm-input:focus{border-color:rgba(142,200,255,.45);outline:none;box-shadow:0 0 0 3px rgba(142,200,255,.09)}
.wd-cm-composer-foot{display:flex;align-items:center;justify-content:space-between;gap:9px;flex-wrap:wrap}
.wd-cm-reply-hint{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:10.5px;color:#a9d4ff;background:rgba(80,140,220,.1);border:1px solid rgba(142,200,255,.2);border-radius:8px;padding:4px 8px}
.wd-cm-reply-hint button{border:0;background:transparent;color:var(--wd-cm-dim);cursor:pointer;font-size:10.5px}
.wd-cm-reply-hint button:hover{color:var(--wd-cm-ink)}
.wd-cm-comments{display:flex;flex-direction:column;gap:13px}
.wd-cm-comment-thread{display:flex;flex-direction:column;gap:9px;position:relative}
.wd-cm-comment{display:flex;align-items:flex-start;gap:9px}
.wd-cm-comment.is-reply{margin-left:37px;position:relative}
.wd-cm-comment.is-reply::before{content:"";position:absolute;left:-19px;top:0;bottom:-9px;width:1px;background:rgba(164,194,240,.14)}
.wd-cm-comment-main{flex:1;min-width:0}
.wd-cm-comment-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11.5px}
.wd-cm-comment-head strong{font-weight:680;color:#e6f0ff}
.wd-cm-comment-body{margin:2px 0;font-size:12px;line-height:1.65;color:#c6d5ea;white-space:pre-wrap;word-break:break-word}
.wd-cm-comment-actions{display:flex;gap:1px;margin-left:-5px}
.wd-cm-comment-actions button{border:0;background:transparent;color:var(--wd-cm-dim);cursor:pointer;font-size:10.5px;padding:1px 6px;border-radius:6px}
.wd-cm-comment-actions button:hover{color:var(--wd-cm-ink);background:rgba(150,185,245,.09)}
.wd-cm-gate{position:absolute;inset:0;z-index:3;display:grid;place-items:center;padding:26px;overflow:auto;background:radial-gradient(720px 520px at 50% 28%,rgba(82,132,255,.12),transparent 68%)}
.wd-cm-gate-shell{display:grid;grid-template-columns:minmax(0,1.04fr) minmax(0,.96fr);width:min(900px,100%);border:1px solid rgba(174,203,255,.2);border-radius:26px;overflow:hidden;background:rgba(6,16,32,.84);box-shadow:0 34px 100px rgba(0,0,0,.46);backdrop-filter:blur(22px);-webkit-backdrop-filter:blur(22px)}
.wd-cm-gate-story{position:relative;display:flex;flex-direction:column;gap:12px;padding:32px 32px 26px;overflow:hidden;background:linear-gradient(155deg,rgba(37,71,126,.8),rgba(13,27,54,.9) 62%,rgba(23,25,62,.82))}
.wd-cm-gate-story::before{content:"";position:absolute;right:-90px;top:-90px;width:280px;height:280px;border-radius:50%;background:radial-gradient(circle,rgba(120,170,255,.22),transparent 68%)}
.wd-cm-gate-story::after{content:"";position:absolute;inset:0;background-image:radial-gradient(1px 1px at 16% 24%,rgba(255,255,255,.7),transparent),radial-gradient(1px 1px at 72% 12%,rgba(190,220,255,.6),transparent),radial-gradient(1.2px 1.2px at 84% 70%,rgba(255,255,255,.55),transparent),radial-gradient(1px 1px at 34% 82%,rgba(190,220,255,.5),transparent);opacity:.55;pointer-events:none}
.wd-cm-gate-brand{position:relative;z-index:1;display:flex;align-items:center;gap:10px}
.wd-cm-gate-eyebrow{display:block;font-size:9px;font-weight:600;letter-spacing:.18em;color:#9fc8ff}
.wd-cm-gate-brand strong{display:block;font-size:14px;font-weight:740;color:#f1f7ff}
.wd-cm-gate-title{position:relative;z-index:1;margin:4px 0 0;font-size:29px;line-height:1.38;font-weight:790;letter-spacing:.01em;color:#f7fbff}
.wd-cm-gate-lead{position:relative;z-index:1;margin:0;font-size:12px;line-height:1.75;color:#b6c8e2}
.wd-cm-gate-points{position:relative;z-index:1;margin:4px 0 0;padding:0;list-style:none;display:flex;flex-direction:column;gap:11px}
.wd-cm-gate-points li{display:flex;align-items:flex-start;gap:9px}
.wd-cm-gate-point-icon{flex:none;display:grid;place-items:center;width:30px;height:30px;border-radius:9px;background:rgba(142,200,255,.11);border:1px solid rgba(142,200,255,.2);color:#a9d4ff}
.wd-cm-gate-points strong{display:block;font-size:11.5px;font-weight:680;color:#e3eeff}
.wd-cm-gate-points p{margin:1px 0 0;font-size:10.5px;line-height:1.55;color:#93a8c8}
.wd-cm-gate-badges{position:relative;z-index:1;display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}
.wd-cm-gate-badges span{display:inline-flex;align-items:center;gap:4px;font-size:9.5px;color:#a9d4ff;border:1px solid rgba(142,200,255,.18);background:rgba(80,140,220,.09);border-radius:999px;padding:2px 8px}
.wd-cm-gate-form{display:flex;flex-direction:column;gap:10px;padding:30px 30px 24px;background:linear-gradient(180deg,rgba(8,20,39,.94),rgba(6,15,31,.96))}
.wd-cm-gate-form-head{display:flex;flex-direction:column;gap:2px;margin-bottom:2px}
.wd-cm-gate-form-kicker{font-size:9px;font-weight:600;letter-spacing:.18em;color:#9fc8ff}
.wd-cm-gate-form-head h2{margin:2px 0 0;font-size:21px;font-weight:780;color:#f4f9ff}
.wd-cm-gate-form-head p{margin:2px 0 0;font-size:11.5px;line-height:1.6;color:var(--wd-cm-muted)}
.wd-cm-field{display:flex;flex-direction:column;gap:5px;font-size:11px;color:var(--wd-cm-muted)}
.wd-cm-field>span{display:flex;align-items:center;justify-content:space-between;gap:8px}
.wd-cm-input-wrap{position:relative;display:flex;align-items:center}
.wd-cm-input-icon{position:absolute;left:11px;color:var(--wd-cm-dim);pointer-events:none}
.wd-cm-input{width:100%;height:39px;border:1px solid var(--wd-cm-line);background:rgba(4,12,26,.68);color:var(--wd-cm-ink);border-radius:9px;padding:7px 10px;line-height:1.5;font-size:12px}
.wd-cm-input-wrap .wd-cm-input{padding-left:34px}
.wd-cm-title-input{height:44px;font-size:17px;font-weight:680;padding-left:11px}
.wd-cm-body-input{min-height:150px;font-size:12.5px;line-height:1.7}
.wd-cm-counter{font-style:normal;font-size:9.5px;color:var(--wd-cm-dim);font-variant-numeric:tabular-nums}
.wd-cm-field-hint{margin:-2px 0 0;font-size:9.5px;line-height:1.5;color:var(--wd-cm-dim)}
.wd-cm-gate-verify-email{display:flex;align-items:center;gap:8px;padding:9px 11px;border-radius:10px;background:#f4f6ff;color:#3b3f55;font-size:12px;word-break:break-all}
.wd-cm-gate-verify-email .wd-cm-link-btn{margin-left:auto;flex:none;font-size:11px;color:#5b3df5}
.wd-cm-link-btn{display:inline-flex;align-items:center;gap:5px;align-self:flex-start;border:0;background:transparent;color:#a9d4ff;font-size:10.5px;cursor:pointer;padding:1px 0}
.wd-cm-link-btn:hover{color:#d6e9ff}
.wd-cm-link-btn code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:9.5px;background:rgba(142,200,255,.13);border-radius:4px;padding:0 4px}
.wd-cm-gate-submit{width:100%;min-height:41px;margin-top:3px;font-size:12.5px}
.wd-cm-error{display:flex;align-items:center;gap:6px;margin:0;font-size:10.5px;color:#ff9daf;background:rgba(255,143,163,.1);border:1px solid rgba(255,143,163,.26);border-radius:8px;padding:6px 9px}
.wd-cm-hint{margin:0;font-size:10px;line-height:1.55;color:var(--wd-cm-dim)}
.wd-cm-modal{position:absolute;inset:0;z-index:20;display:grid;place-items:center;padding:22px;background:rgba(3,9,20,.64);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
.wd-cm-recovery-modal{position:fixed;z-index:1000;overscroll-behavior:contain}
.wd-cm-password-card{width:min(430px,100%);background:#fff;color:#182238;border-color:#dce1ec}
.wd-cm-password-card .wd-cm-modal-head{padding:18px 22px 13px;border-bottom-color:#e3e8f2}
.wd-cm-password-card .wd-cm-modal-head h2{color:#182238;font-size:17px}
.wd-cm-password-card .wd-cm-modal-head p{color:#5a667d;font-size:11.5px;line-height:1.55;margin:4px 0 0}
.wd-cm-password-card .wd-cm-modal-body{padding:16px 22px 4px;gap:13px}
.wd-cm-password-card .wd-cm-modal-buttons{padding:12px 22px 20px}
.wd-cm-password-card .wd-cm-field{margin:0;gap:5px}
.wd-cm-password-card .wd-cm-field>span{color:#3d4a61;font-size:11.5px}
.wd-cm-password-card .wd-cm-input{background:#fff;border-color:#9ca8bd;color:#182238;height:40px}
.wd-cm-password-card .wd-cm-input::placeholder{color:#8a94a8}
.wd-cm-password-card .wd-cm-input:focus{border-color:#6a5ae0;box-shadow:0 0 0 3px rgba(106,90,224,.12)}
.wd-cm-password-card .wd-cm-code-input{letter-spacing:.42em;font-size:18px;text-align:center;font-variant-numeric:tabular-nums}
.wd-cm-password-card .wd-cm-code-input.is-link{letter-spacing:0;font-size:12px;text-align:left;line-height:1.45;word-break:break-all}
.wd-cm-password-card .wd-cm-link-btn{color:#5b3df5;font-size:11px}
.wd-cm-password-card .wd-cm-close{color:#5a667d}
.wd-cm-password-card .wd-cm-close:hover{background:#f1f4fa;color:#182238;border-color:#dce1ec}
.wd-cm-password-card .wd-cm-hint{margin:0;color:#6b7790;font-size:11px;line-height:1.55}
.wd-cm-password-card .wd-cm-gate-remember{margin:0;color:#3d4a61;font-size:12px}
.wd-cm-password-card .wd-cm-error{color:#b4234a;background:#fff1f5;border-color:#ffd3df;font-size:11px}
.wd-cm-password-card .wd-cm-password-ok{color:#167348;background:#eefaf3;border-color:#c9eeda}
.wd-cm-password-card .wd-cm-btn-soft{background:#f3f5fa;color:#182238;border-color:#dce1ec}
.wd-cm-password-card .wd-cm-btn-primary{background:#563de1;color:#fff;box-shadow:0 4px 12px rgba(86,61,225,.22)}
.wd-cm-password-card .wd-cm-btn-primary:hover:not(:disabled){background:#4730c5}
.wd-cm-gate-forgot{display:flex;justify-content:flex-end;margin-top:-4px}
.wd-cm-password-ok{margin:0;font-size:11px;color:#167348;background:rgba(22,115,72,.08);border:1px solid rgba(22,115,72,.2);border-radius:8px;padding:7px 9px}
.wd-cm-modal-card{width:min(700px,100%);max-height:min(840px,92%);display:flex;flex-direction:column;border:1px solid var(--wd-cm-line-strong);border-radius:22px;background:var(--wd-cm-panel-solid);box-shadow:0 30px 90px rgba(0,0,0,.52);overflow:hidden}
.wd-cm-modal-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:16px 20px 12px;border-bottom:1px solid var(--wd-cm-line)}
.wd-cm-modal-head h2{margin:0;font-size:16px;font-weight:760}
.wd-cm-modal-head p{margin:3px 0 0}
.wd-cm-close{flex:none;display:grid;place-items:center;width:30px;height:30px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--wd-cm-muted);cursor:pointer}
.wd-cm-close:hover{background:rgba(150,185,245,.1);color:var(--wd-cm-ink);border-color:var(--wd-cm-line)}
.wd-cm-modal-body{padding:14px 20px;display:flex;flex-direction:column;gap:11px;overflow-y:auto}
.wd-cm-board-picker{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.wd-cm-board-option{position:relative;display:flex;align-items:center;gap:6px;min-width:0;padding:6px 7px;border:1px solid var(--wd-cm-line);border-radius:9px;background:rgba(8,19,37,.48);color:var(--wd-cm-muted);font-size:10.5px;text-align:left;cursor:pointer}
.wd-cm-board-option:hover{border-color:var(--wd-cm-line-strong);color:var(--wd-cm-ink)}
.wd-cm-board-option.is-active{border-color:var(--wd-cm-option,var(--wd-cm-accent));color:#f0f7ff;background:rgba(100,150,230,.11);box-shadow:inset 0 0 0 1px var(--wd-cm-option,var(--wd-cm-accent))}
.wd-cm-board-option>span:nth-child(2){overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wd-cm-board-option-check{position:absolute;right:4px;top:4px;display:grid;place-items:center;width:13px;height:13px;border-radius:50%;background:var(--wd-cm-option,var(--wd-cm-accent));color:#071326}
.wd-cm-board-caption{margin-top:-4px}
.wd-cm-drop{display:flex;flex-direction:column;gap:8px;border:1px dashed rgba(164,194,240,.24);border-radius:11px;padding:10px;background:rgba(4,12,26,.3)}
.wd-cm-thumbs{display:grid;grid-template-columns:repeat(auto-fill,minmax(78px,1fr));gap:6px}
.wd-cm-thumb{position:relative;aspect-ratio:1;border-radius:8px;overflow:hidden;border:1px solid var(--wd-cm-line);background:#071428}
.wd-cm-thumb img{width:100%;height:100%;object-fit:cover;display:block}
.wd-cm-thumb-remove{position:absolute;right:3px;top:3px;display:grid;place-items:center;width:18px;height:18px;border-radius:50%;border:0;background:rgba(4,10,22,.76);color:#fff;cursor:pointer}
.wd-cm-thumb-remove:hover{background:rgba(255,143,163,.76)}
.wd-cm-drop-btn{display:flex;align-items:center;gap:9px;width:100%;border:0;background:transparent;color:#bcd7ff;cursor:pointer;text-align:left;padding:3px 1px}
.wd-cm-drop-btn:hover{color:#e1efff}
.wd-cm-drop-icon{display:grid;place-items:center;width:34px;height:34px;border-radius:9px;background:rgba(142,200,255,.09);border:1px solid rgba(142,200,255,.16);color:#a9d4ff;flex:none}
.wd-cm-drop-btn strong{display:block;font-size:11.5px;font-weight:650;color:#dceaff}
.wd-cm-drop-btn em{display:block;font-style:normal;font-size:9.5px;color:var(--wd-cm-dim);margin-top:1px}
.wd-cm-modal-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 20px 15px;border-top:1px solid var(--wd-cm-line)}
.wd-cm-modal-buttons{display:flex;align-items:center;gap:7px;margin-left:auto}
.wd-cm-profile{display:flex;flex-direction:column;gap:10px;padding-bottom:6px}
.wd-cm-profile-hero{position:relative;display:flex;align-items:flex-start;gap:14px;padding:20px;border:1px solid var(--wd-cm-line);border-radius:18px;overflow:hidden;background:linear-gradient(120deg,rgba(25,52,94,.82),rgba(12,26,50,.78) 58%,rgba(40,30,76,.72))}
.wd-cm-profile-glow{position:absolute;right:-40px;top:-70px;width:220px;height:220px;border-radius:50%;background:radial-gradient(circle,rgba(142,200,255,.18),transparent 68%);pointer-events:none}
.wd-cm-profile-hero>.wd-cm-avatar{position:relative;z-index:1;flex:none;border:2px solid rgba(190,220,255,.28);box-shadow:0 10px 30px rgba(0,0,0,.26)}
.wd-cm-profile-info{position:relative;z-index:1;flex:1;min-width:0;padding-top:2px}
.wd-cm-profile-info h1{margin:0;font-size:20px;font-weight:780}
.wd-cm-profile-sub{margin:3px 0;font-size:10.5px;color:var(--wd-cm-muted);word-break:break-all}
.wd-cm-profile-actions{position:relative;z-index:1;display:flex;gap:7px;flex-wrap:wrap;align-items:center;flex:none}
.wd-cm-stat-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px}
.wd-cm-stat{position:relative;display:flex;flex-direction:column;gap:1px;padding:10px 12px;border:1px solid var(--wd-cm-line);border-radius:12px;background:rgba(9,22,42,.55)}
.wd-cm-stat-icon{position:absolute;right:9px;top:9px;color:rgba(142,200,255,.5)}
.wd-cm-stat strong{font-size:18px;font-weight:760;color:#f0f6ff;font-variant-numeric:tabular-nums;line-height:1.3}
.wd-cm-stat>span:last-child{font-size:10px;color:var(--wd-cm-dim)}
.wd-cm-profile-panel{padding:13px 14px 15px;border:1px solid var(--wd-cm-line);border-radius:16px;background:rgba(8,19,37,.55)}
.wd-cm-profile-tabs{margin-bottom:10px;align-self:flex-start;width:max-content}
.wd-cm-profile-list{display:flex;flex-direction:column;gap:3px}
.wd-cm-profile-row{display:flex;align-items:center;gap:9px;width:100%;border:1px solid transparent;background:transparent;color:inherit;text-align:left;border-radius:9px;padding:8px;cursor:pointer}
.wd-cm-profile-row:hover{background:rgba(150,185,245,.07);border-color:var(--wd-cm-line)}
.wd-cm-profile-row-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.wd-cm-profile-row-main strong{font-size:12px;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wd-cm-profile-row-main span{font-size:10px;color:var(--wd-cm-dim)}
.wd-cm-profile-row-meta{flex:none;display:flex;align-items:center;gap:4px;font-size:10px;color:var(--wd-cm-dim);font-variant-numeric:tabular-nums}
.wd-cm-profile-row-meta .wd-cm-icon{margin-left:3px}
.wd-cm-toast{position:absolute;left:50%;bottom:24px;transform:translateX(-50%);z-index:30;display:flex;align-items:center;gap:7px;max-width:calc(100% - 40px);padding:8px 14px;border-radius:10px;border:1px solid rgba(142,200,255,.26);background:rgba(8,22,44,.94);color:#e3eeff;font-size:11.5px;box-shadow:0 16px 44px rgba(0,0,0,.36);animation:wd-cm-toast-in .22s ease-out both}
.wd-cm-toast-dot{width:5px;height:5px;border-radius:50%;background:var(--wd-cm-ok);box-shadow:0 0 8px rgba(127,224,176,.7)}
@keyframes wd-cm-toast-in{from{opacity:0;transform:translate(-50%,6px)}to{opacity:1;transform:translate(-50%,0)}}
.wd-cm-lightbox{position:absolute;inset:0;z-index:40;display:grid;place-items:center;padding:28px;background:rgba(2,7,16,.84);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);cursor:zoom-out}
.wd-cm-lightbox img{max-width:100%;max-height:100%;border-radius:12px;box-shadow:0 24px 70px rgba(0,0,0,.6);cursor:default;object-fit:contain}
.wd-cm-lightbox-close{position:absolute;right:18px;top:18px;display:grid;place-items:center;width:34px;height:34px;border-radius:50%;border:1px solid rgba(180,205,255,.26);background:rgba(8,18,36,.8);color:#e3eeff;cursor:pointer}
.wd-cm-lightbox-close:hover{background:rgba(150,185,245,.18)}
.wd-cm-fab{display:none;position:absolute;right:18px;bottom:18px;z-index:15;align-items:center;gap:6px;height:44px;padding:0 17px;border:1px solid rgba(210,230,255,.3);border-radius:999px;background:linear-gradient(135deg,#9fcbff,#c0adff);color:#071326;font-size:12px;font-weight:760;cursor:pointer;box-shadow:0 14px 34px rgba(40,90,180,.4)}
.wd-cm-fab:hover{filter:brightness(1.06)}
@container wd-planet (max-width:1240px){.wd-cm-layout{grid-template-columns:200px minmax(0,1fr)}.wd-cm-rail-right{display:none}}
@container wd-planet (max-width:900px){.wd-cm-layout{grid-template-columns:minmax(0,1fr);gap:0}.wd-cm-rail-left{display:none}.wd-cm-boardstrip{display:flex}.wd-cm-nav{display:none}.wd-cm-mobilenav{display:flex}.wd-cm-sub{display:none}.wd-cm-topbar{flex-wrap:wrap;row-gap:9px}.wd-cm-top-actions{margin-left:auto}.wd-cm-user-name{display:none}.wd-cm-main{padding-right:2px}.wd-cm-shell{padding-left:16px;padding-right:16px}}
@container wd-planet (max-width:720px){.wd-cm-compose{display:none}.wd-cm-fab{display:inline-flex}.wd-cm-main{padding-bottom:76px}.wd-cm-hero{padding:17px 16px}.wd-cm-hero-title{font-size:19px}.wd-cm-hero-orbit{display:none}.wd-cm-hero-stats{gap:5px 13px}.wd-cm-detail-main{padding:17px 16px 10px}.wd-cm-comments-panel{padding:14px 16px 16px}.wd-cm-profile-hero{padding:16px 14px;flex-wrap:wrap}.wd-cm-profile-hero>.wd-cm-avatar{width:56px!important;height:56px!important;font-size:21px!important}.wd-cm-profile-actions{width:100%}.wd-cm-stat-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.wd-cm-detail-title{font-size:20px}.wd-cm-gate{padding:14px}.wd-cm-gate-shell{grid-template-columns:minmax(0,1fr);max-width:520px}.wd-cm-gate-story{padding:22px 22px 16px}.wd-cm-gate-title{font-size:23px}.wd-cm-gate-points{display:none}.wd-cm-gate-lead{font-size:11.5px}.wd-cm-gate-form{padding:20px 22px 18px}.wd-cm-gate-badges{margin-top:2px}}
@container wd-planet (max-width:620px){.wd-cm-shell{padding:10px 12px 0}.wd-cm-topbar{padding-bottom:9px;gap:9px}.wd-cm-mark{width:34px;height:34px;border-radius:11px}.wd-cm-title{font-size:14px}.wd-cm-demo{font-size:9px}.wd-cm-mobilenav{margin-bottom:7px}.wd-cm-boardstrip{padding-bottom:8px}.wd-cm-tab{padding:4px 9px}.wd-cm-post{padding:13px 14px 9px 16px}.wd-cm-post-title{font-size:15px}.wd-cm-post-body{font-size:12.3px;-webkit-line-clamp:3}.wd-cm-action{padding:4px 6px;font-size:10.5px}.wd-cm-action em{font-size:10px}.wd-cm-read{font-size:10px}.wd-cm-media.count-3{grid-template-columns:repeat(2,minmax(0,1fr))}.wd-cm-media.count-3 .wd-cm-media-item:nth-child(3){display:none}.wd-cm-empty-card{padding:30px 18px}.wd-cm-modal{padding:0}.wd-cm-modal-card{width:100%;height:100%;max-height:100%;border-radius:0;border:0}.wd-cm-modal-head{padding:13px 15px 10px}.wd-cm-modal-body{padding:12px 15px}.wd-cm-modal-foot{padding:10px 15px 13px}.wd-cm-board-picker{grid-template-columns:repeat(2,minmax(0,1fr))}.wd-cm-gate{padding:10px}.wd-cm-gate-shell{border-radius:18px}.wd-cm-gate-story{padding:18px 18px 12px}.wd-cm-gate-title{font-size:21px}.wd-cm-gate-lead{font-size:11px}.wd-cm-gate-form{padding:14px 18px 12px;gap:8px}.wd-cm-gate-badges{display:none}.wd-cm-profile-info{padding-top:2px}.wd-cm-profile-actions .wd-cm-btn{flex:1}.wd-cm-toast{bottom:80px}.wd-cm-comment.is-reply{margin-left:18px}.wd-cm-announce,.wd-cm-rules{font-size:10.5px}}
@media (prefers-reduced-motion:reduce){.wd-cm-view *{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
.wd-cm-boot{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;height:100%;color:var(--wd-cm-muted);font-size:12px;letter-spacing:.04em}
.wd-cm-boot-mark{display:grid;place-items:center;width:52px;height:52px;border-radius:17px;background:linear-gradient(145deg,#a9d4ff,#a995ff);color:#071326;font-size:24px;font-weight:800;box-shadow:0 0 34px rgba(106,160,255,.4);animation:wd-cm-boot-pulse 1.8s ease-in-out infinite}
@keyframes wd-cm-boot-pulse{0%,100%{transform:translateY(0);opacity:.86}50%{transform:translateY(-4px);opacity:1}}
.wd-cm-gate-modes{display:flex;gap:3px;padding:3px;border:1px solid var(--wd-cm-line);background:rgba(6,15,31,.5);border-radius:11px;margin-bottom:3px}
.wd-cm-gate-mode{flex:1;height:31px;border:0;border-radius:8px;background:transparent;color:var(--wd-cm-muted);font-size:11.5px;font-weight:650;cursor:pointer;transition:background .18s ease,color .18s ease}
.wd-cm-gate-mode:hover{color:var(--wd-cm-ink);background:rgba(150,185,245,.1)}
.wd-cm-gate-mode.is-active{color:#071326;background:linear-gradient(135deg,#b8dcff,#c9b8ff);box-shadow:0 4px 14px rgba(112,164,255,.2)}
.wd-cm-gate-notice{display:flex;align-items:flex-start;gap:7px;margin:0 0 2px;padding:8px 10px;border:1px solid rgba(127,224,176,.28);border-radius:9px;background:rgba(60,160,120,.11);color:#c7f2df}
.wd-cm-gate-notice .wd-cm-icon{color:var(--wd-cm-ok);margin-top:2px}
.wd-cm-gate-notice p{margin:0;font-size:10px;line-height:1.6}
.wd-cm-gate-resend{align-self:center;margin-top:1px;font-size:10px}
.wd-cm-board-option:disabled{opacity:.52;cursor:not-allowed}
/* 1.4.1：顶部 TAB 收起、底部快讯、登录页紧凑化 */
.wd-cm-layout{grid-template-columns:200px minmax(0,1fr)}
.wd-cm-shell{padding-bottom:48px}
.wd-cm-brand{border:0;background:transparent;color:inherit;padding:0;font:inherit;text-align:left;cursor:pointer}
.wd-cm-brand:focus-visible{outline:2px solid var(--wd-cm-accent);outline-offset:3px;border-radius:10px}
.wd-cm-brand:hover .wd-cm-title{color:#fff}
.wd-cm-profile-tabs{max-width:100%;overflow-x:auto;scrollbar-width:none}
.wd-cm-profile-tabs::-webkit-scrollbar{display:none}
.wd-cm-toast{bottom:60px}
.wd-cm-fab{bottom:60px}
.wd-cm-top-actions{margin-left:auto}
.wd-cm-media.is-single .wd-cm-media-item{width:fit-content;max-width:100%;margin:0 auto;background:transparent}
.wd-cm-media.is-single .wd-cm-media-item img{width:auto;max-width:100%;height:auto;max-height:340px;object-fit:contain}
.wd-cm-ticker{position:absolute;left:0;right:0;bottom:0;z-index:19;display:flex;align-items:center;gap:10px;height:42px;padding:0 clamp(14px,2.2vw,28px);border-top:1px solid var(--wd-cm-line);background:linear-gradient(180deg,rgba(6,15,31,.72),rgba(4,10,22,.95));backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);font-size:11px;color:var(--wd-cm-muted)}
.wd-cm-ticker-label{display:inline-flex;align-items:center;gap:5px;flex:none;color:#a9d4ff;font-size:9.5px;font-weight:700;letter-spacing:.08em;border:1px solid rgba(142,200,255,.22);background:rgba(78,137,220,.12);border-radius:999px;padding:3px 8px}
.wd-cm-ticker-view{position:relative;flex:1;min-width:0;height:100%;overflow:hidden}
.wd-cm-ticker-track{display:flex;flex-direction:column;height:100%;transition:transform .36s cubic-bezier(.2,.7,.2,1)}
.wd-cm-ticker-slide{display:flex;align-items:center;gap:7px;flex:none;height:100%;margin:0;min-width:0}
.wd-cm-ticker-slide em{flex:none;font-style:normal;font-size:9px;color:var(--wd-cm-warm);letter-spacing:.04em}
.wd-cm-ticker-slide span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#c3d3ea}
.wd-cm-ticker-dots{display:flex;align-items:center;gap:3px;flex:none}
.wd-cm-ticker-dot{width:4px;height:4px;padding:0;border:0;border-radius:50%;background:rgba(164,194,240,.28);cursor:pointer;transition:width .2s ease,background .2s ease}
.wd-cm-ticker-dot.is-active{width:12px;border-radius:999px;background:#9fcbff}
.wd-cm-ticker-count{flex:none;font-size:9px;color:var(--wd-cm-dim);font-variant-numeric:tabular-nums}
.wd-cm-offline{position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;height:100%;padding:28px;text-align:center}
.wd-cm-offline-mark{display:grid;place-items:center;width:54px;height:54px;border-radius:18px;border:1px solid rgba(142,200,255,.26);background:rgba(78,137,220,.14);color:#a9d4ff;margin-bottom:2px}
.wd-cm-offline-kicker{font-size:9px;letter-spacing:.18em;color:#9fc8ff}
.wd-cm-offline h1{margin:0;font-size:22px;font-weight:780;color:#f4f9ff}
.wd-cm-offline p{max-width:440px;margin:0;font-size:12px;line-height:1.7;color:var(--wd-cm-muted)}
.wd-cm-offline-hint{font-size:10.5px!important;color:var(--wd-cm-dim)!important}
.wd-cm-offline-actions{display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;justify-content:center}
.wd-cm-gate{display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:24px}
.wd-cm-gate-shell{display:flex;flex-direction:column;width:min(430px,100%);max-width:430px;margin:auto 0;flex:none;border-radius:22px}
.wd-cm-gate-story{flex:none;padding:22px 24px 0;gap:7px;background:transparent;overflow:visible}
.wd-cm-gate-story::before{right:-120px;top:-140px;width:260px;height:260px;opacity:.7}
.wd-cm-gate-story::after{opacity:.35}
.wd-cm-gate-brand{position:relative;z-index:1;gap:10px}
.wd-cm-gate-title{font-size:19px;line-height:1.4;margin:2px 0 0;font-weight:780}
.wd-cm-gate-lead{font-size:10.5px;line-height:1.6;color:#9fb4d2;margin:0}
.wd-cm-gate-badges{margin-top:5px;gap:4px}
.wd-cm-gate-badges span{font-size:9px;padding:2px 6px}
.wd-cm-gate-form{padding:12px 24px 18px;gap:8px}
.wd-cm-gate-form-head{gap:1px;margin-bottom:0;margin-top:4px}
.wd-cm-gate-form-head h2{font-size:19px}
.wd-cm-gate-form-head p{font-size:10.5px;line-height:1.55}
.wd-cm-gate-modes{margin-bottom:1px}
.wd-cm-gate-mode{height:30px;font-size:11px}
.wd-cm-gate-submit{min-height:38px;font-size:12px;margin-top:1px}
.wd-cm-gate-resend{align-self:center}
.wd-cm-field-label-row{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.wd-cm-link-btn-inline{align-self:flex-end;font-size:9.5px;padding:0;line-height:1.2}
.wd-cm-gate-offline{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border:1px solid rgba(255,180,120,.3);background:rgba(255,160,80,.1);border-radius:9px;color:#ffd9b0}
.wd-cm-gate-offline .wd-cm-icon{color:var(--wd-cm-warm);margin-top:2px}
.wd-cm-gate-offline-body{min-width:0}
.wd-cm-gate-offline-body strong{display:block;font-size:10.5px;color:#ffe4c4}
.wd-cm-gate-offline-body p{margin:1px 0 3px;font-size:9.5px;line-height:1.55;color:#d7b896}
.wd-cm-gate-offline .wd-cm-link-btn{font-size:9.5px;color:#ffc58c}
.wd-cm-gate-offline .wd-cm-link-btn:hover{color:#ffe2bd}
@media (max-height:720px){
  .wd-cm-gate{padding:14px}
  .wd-cm-gate-shell{max-width:410px}
  .wd-cm-gate-story{padding:18px 22px 0}
  .wd-cm-gate-title{font-size:17px}
  .wd-cm-gate-lead{display:none}
  .wd-cm-gate-badges{display:none}
  .wd-cm-gate-form{padding:14px 22px 14px;gap:7px}
  .wd-cm-gate-form-head p{display:none}
  .wd-cm-gate .wd-cm-input{height:36px}
  .wd-cm-gate .wd-cm-field{gap:3px}
}
@media (max-height:620px){
  .wd-cm-gate-story{padding:14px 20px 0}
  .wd-cm-gate-form{padding:8px 20px 12px;gap:6px}
  .wd-cm-gate-form-head h2{font-size:17px}
}
@container wd-planet (max-width:620px){
  .wd-cm-ticker-label{display:none}
  .wd-cm-ticker-count{display:none}
  .wd-cm-ticker{font-size:10.5px;gap:8px}
  .wd-cm-ticker-slide em{font-size:8.5px}
}
@container wd-planet (max-width:900px){
  .wd-cm-layout{grid-template-columns:minmax(0,1fr);gap:0}
}
/* 1.4.2：混合宽高图片与完整放大查看 */
.wd-cm-media.is-full:not(.is-single) .wd-cm-media-item{aspect-ratio:4/3;background:rgba(3,9,21,.62)}
.wd-cm-media.is-full:not(.is-single) .wd-cm-media-item img{object-fit:contain}
.wd-cm-media.is-full.is-single .wd-cm-media-item{max-height:520px}
.wd-cm-media.is-full.is-single .wd-cm-media-item img{max-height:520px}
.wd-cm-lightbox{display:flex;align-items:center;justify-content:center;overflow:hidden}
.wd-cm-lightbox img{width:auto;height:auto;min-width:0;min-height:0;max-width:100%;max-height:100%;object-fit:contain}
.wd-cm-lightbox-close{z-index:2}
/* 1.4.3：社区图标与星域图标 */
.wd-cm-mark{width:52px;height:30px;border-radius:9px;background:radial-gradient(circle at 30% 18%,rgba(28,64,118,.96),rgba(6,16,34,.98) 72%);box-shadow:0 0 24px rgba(76,140,255,.32),inset 0 0 0 1px rgba(142,200,255,.26);overflow:hidden}
.wd-cm-mark.is-large{width:64px;height:36px;border-radius:11px}
.wd-cm-mark-img{width:100%;height:100%;object-fit:contain;display:block;filter:drop-shadow(0 0 5px rgba(90,170,255,.42))}
.wd-cm-board-glyph{padding:1px;border-radius:10px;overflow:hidden;box-shadow:inset 0 0 0 1px rgba(255,255,255,.6),0 2px 8px rgba(0,0,0,.16)}
.wd-cm-board-glyph-all{padding:0;border-radius:9px;overflow:visible;background:linear-gradient(145deg,#f7fbff,#d9e9fb);border-color:rgba(142,200,255,.45);color:#2d6fb8}
.wd-cm-strip-board .wd-cm-board-glyph{padding:0;border-radius:6px}
.wd-cm-board-img{width:100%;height:100%;object-fit:contain;display:block}
@container wd-planet (max-width:620px){
  .wd-cm-mark{width:44px;height:26px;border-radius:8px}
  .wd-cm-mark.is-large{width:54px;height:31px}
}
/* 1.4.4：滑动加载与底部状态 */
.wd-cm-loadmore{display:flex;flex-direction:column;align-items:center;gap:7px;padding:16px 0 8px}
.wd-cm-loadmore .wd-cm-btn{min-width:132px}
.wd-cm-feed-end{margin:10px 0 6px;text-align:center;font-size:10.5px;color:var(--wd-cm-dim);letter-spacing:.04em}
/* 1.4.5：星域人数 */
.wd-cm-board-meta{display:flex;align-items:center;gap:6px;flex:none}
.wd-cm-board-members{display:inline-flex;align-items:center;gap:2px;font-size:9.5px;color:#9fb4d2;font-variant-numeric:tabular-nums}
.wd-cm-board-members .wd-cm-icon{opacity:.7}
/* 1.4.6：图标去底色并放大；新 logo 为方形，改用方形占位 */
.wd-cm-mark{width:38px;height:38px;border-radius:0;background:transparent;box-shadow:none;overflow:visible}
.wd-cm-mark.is-large{width:50px;height:50px;border-radius:0}
.wd-cm-mark-img{filter:drop-shadow(0 0 8px rgba(90,170,255,.55))}
.wd-cm-board-glyph{padding:0;border:0;border-radius:0;background:transparent;box-shadow:none;overflow:visible}
.wd-cm-board-glyph-all{width:32px!important;height:32px!important;padding:0;border:1px solid rgba(142,200,255,.26);border-radius:9px;background:rgba(142,200,255,.12);color:#a9d4ff;overflow:hidden;box-shadow:none}
.wd-cm-strip-board .wd-cm-board-glyph{width:22px!important;height:22px!important;padding:0;border-radius:0}
.wd-cm-strip-board .wd-cm-board-glyph-all{width:22px!important;height:22px!important;border-radius:6px}
.wd-cm-board-img{width:100%;height:100%;object-fit:contain;display:block}
@container wd-planet (max-width:620px){
  .wd-cm-mark{width:34px;height:34px}
  .wd-cm-mark.is-large{width:44px;height:44px}
}
/* 1.4.7：全屏与窄屏适配 */
.wd-cm-topbar{width:100%;max-width:1240px;margin:0 auto}
.wd-cm-layout{width:100%;max-width:1240px;margin:0 auto;grid-template-columns:220px minmax(0,1fr);gap:20px}
.wd-cm-page{max-width:960px}
.wd-cm-media.count-1{margin-left:auto;margin-right:auto}
.wd-cm-ticker{padding:0 max(clamp(14px,2.2vw,28px), calc((100% - 1240px) / 2))}
@container wd-planet (max-width:900px){
  .wd-cm-layout{grid-template-columns:minmax(0,1fr);gap:0}
}
@container wd-planet (max-width:720px){
  .wd-cm-board-hero{flex-wrap:wrap}
  .wd-cm-board-hero-actions{width:100%;justify-content:flex-start}
}
@container wd-planet (max-width:620px){
  .wd-cm-media.count-3{grid-template-columns:repeat(2,minmax(0,1fr))}
  .wd-cm-media.count-3 .wd-cm-media-item:nth-child(3){display:block}
}
@container wd-planet (max-width:520px){
  .wd-cm-feedbar{flex-wrap:wrap}
  .wd-cm-post-actions{flex-wrap:wrap}
}
/* 1.4.8：Hero 轨道核心改为鲸鱼图标并放大一倍 */
.wd-cm-orbit-core{width:92px;height:92px;border-radius:24px;font-size:0;box-shadow:0 0 42px rgba(120,170,255,.42)}
.wd-cm-orbit-logo{width:92%;height:92%;object-fit:contain;display:block;filter:drop-shadow(0 0 8px rgba(20,50,100,.35))}
/* 1.4.9：鲸鱼再放大一倍并去掉画框背景 */
.wd-cm-hero-orbit{width:240px;height:190px}
.wd-cm-orbit-ring.ring-a{width:210px;height:92px}
.wd-cm-orbit-ring.ring-b{width:160px;height:136px}
.wd-cm-orbit-core{width:184px;height:100px;border-radius:0;background:transparent;box-shadow:none;font-size:0;overflow:visible}
.wd-cm-orbit-logo{width:100%;height:100%;object-fit:contain;display:block;filter:drop-shadow(0 0 12px rgba(90,170,255,.6))}
.wd-cm-orbit-dot.dot-a{left:14px;top:52px}
.wd-cm-orbit-dot.dot-b{right:12px;bottom:38px}
.wd-cm-comments-loading{display:flex;align-items:center;justify-content:center;gap:7px;padding:22px 0;font-size:11px;color:var(--wd-cm-dim)}
/* 1.4.14：登录页改为左图右表单的浅色分栏卡片 */
.wd-cm-gate{position:absolute;inset:0;z-index:3;display:flex;align-items:flex-start;justify-content:center;padding:clamp(10px,2.4vw,24px);overflow:auto;background:radial-gradient(1200px 820px at 50% 38%,#0c1934 0%,#060c18 58%,#03060d 100%)}
.wd-cm-gate-shell{flex:0 1 auto;display:grid;grid-template-columns:minmax(0,1.02fr) minmax(0,.98fr);width:100%;max-width:1040px;height:100%;max-height:640px;min-height:0;margin:auto 0;border:0;border-radius:24px;overflow:hidden;background:#fff;box-shadow:0 36px 110px rgba(0,0,0,.55);backdrop-filter:none;-webkit-backdrop-filter:none}
.wd-cm-gate-story{position:relative;display:flex;flex-direction:column;justify-content:space-between;gap:24px;min-width:0;min-height:0;padding:30px 34px 34px;overflow:hidden;background-color:#07142c;background-image:linear-gradient(180deg,rgba(4,12,28,.32),rgba(4,10,22,.04) 40%,rgba(3,9,20,.8) 100%),url("/plugins/dsh-whale-dream/assets/gate-background.webp");background-position:center,54% center;background-size:cover,cover;background-repeat:no-repeat,no-repeat}
.wd-cm-gate-story::before,.wd-cm-gate-story::after{display:none}
.wd-cm-gate-story-top{position:relative;z-index:1;display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.wd-cm-gate-brand{display:flex;align-items:center;gap:10px;min-width:0}
.wd-cm-gate-brand .wd-cm-mark{flex:none;width:38px;height:38px;border-radius:0;background:transparent;box-shadow:none;overflow:visible}
.wd-cm-gate-brand .wd-cm-mark-img{filter:drop-shadow(0 2px 8px rgba(0,0,0,.45))}
.wd-cm-gate-brand strong{display:block;font-size:14px;font-weight:720;line-height:1.25;letter-spacing:.01em;color:#fff}
.wd-cm-gate-eyebrow{display:block;margin-top:2px;font-size:8px;font-weight:600;letter-spacing:.17em;color:rgba(214,229,255,.66)}
.wd-cm-gate-badge{flex:none;display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 11px;border:1px solid rgba(196,216,255,.25);border-radius:999px;background:rgba(8,18,40,.42);color:rgba(231,240,255,.88);font-size:10px;font-weight:560;white-space:nowrap;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
.wd-cm-gate-badge-dot{width:5px;height:5px;border-radius:50%;background:#8fd0ff;box-shadow:0 0 8px rgba(143,208,255,.8)}
.wd-cm-gate-story-bottom{position:relative;z-index:1;display:flex;flex-direction:column;gap:12px;max-width:420px}
.wd-cm-gate-title{margin:0;font-size:clamp(28px,3.4vw,42px);line-height:1.18;font-weight:800;letter-spacing:-.015em;color:#fff;text-shadow:0 4px 24px rgba(0,0,0,.4)}
.wd-cm-gate-lead{display:block;margin:0;font-size:13px;line-height:1.65;color:rgba(222,235,255,.76)}
.wd-cm-gate-badges{display:none}
.wd-cm-gate-form{display:flex;flex-direction:column;justify-content:center;gap:18px;min-width:0;min-height:0;padding:clamp(28px,4vw,54px);overflow-y:auto;scrollbar-width:thin;background:#fff;color:#1b1d28}
.wd-cm-gate-form.is-long{justify-content:flex-start}
.wd-cm-gate-form-head{display:flex;flex-direction:column;gap:8px;margin:0}
.wd-cm-gate-form-head h2{margin:0;font-size:clamp(28px,3.2vw,40px);line-height:1.15;font-weight:800;letter-spacing:-.025em;color:#17181f}
.wd-cm-gate-form-head p{display:block;margin:0;font-size:13.5px;line-height:1.6;color:#73757f}
.wd-cm-gate-modes{display:flex;gap:4px;padding:4px;margin:4px 0 0;border:0;border-radius:11px;background:#f2f2f7}
.wd-cm-gate-mode{flex:1;height:36px;border:0;border-radius:8px;background:transparent;color:#6f707b;font-size:13px;font-weight:620;cursor:pointer;transition:background .18s ease,color .18s ease,box-shadow .18s ease}
.wd-cm-gate-mode:hover{color:#2f3040;background:rgba(255,255,255,.55)}
.wd-cm-gate-mode.is-active{color:#5b3df5;background:#fff;box-shadow:0 1px 3px rgba(24,26,48,.14),0 0 0 1px rgba(24,26,48,.04)}
.wd-cm-gate-form .wd-cm-field{gap:7px;font-size:12px;font-weight:640;color:#3b3d47}
.wd-cm-gate-form .wd-cm-field>span:first-child{font-size:12px;font-weight:640;color:#3b3d47}
.wd-cm-gate-form .wd-cm-field-label-row{gap:8px}
.wd-cm-gate-form .wd-cm-input{height:46px;border:1px solid #e2e3ea;border-radius:10px;background:#fff;color:#1c1d26;font-size:13px;padding:8px 12px;box-shadow:0 1px 2px rgba(20,22,40,.03)}
.wd-cm-gate-form .wd-cm-input-wrap .wd-cm-input{padding-left:38px}
.wd-cm-gate-form .wd-cm-input::placeholder{color:#a6a8b5}
.wd-cm-gate-form .wd-cm-input:focus{border-color:#7c5cff;outline:none;box-shadow:0 0 0 3px rgba(108,71,255,.13)}
.wd-cm-gate-form .wd-cm-input-icon{left:13px;color:#8d8f9d}
.wd-cm-gate-form .wd-cm-input-wrap-password .wd-cm-input{padding-right:42px}
.wd-cm-password-toggle{position:absolute;right:7px;display:grid;place-items:center;width:32px;height:32px;border:0;border-radius:7px;background:transparent;color:#8d8f9d;cursor:pointer;padding:0}
.wd-cm-password-toggle:hover{color:#5b3df5;background:#f3f1ff}
.wd-cm-password-toggle:focus-visible{outline:2px solid var(--wd-cm-accent,#7c5cff);outline-offset:1px}
.wd-cm-gate-submit{width:100%;min-height:46px;margin-top:6px;border:0;border-radius:10px;background:#6c47ff;color:#fff;font-size:14px;font-weight:700;box-shadow:0 10px 24px rgba(108,71,255,.24)}
.wd-cm-gate-submit:hover:not(:disabled){background:#5b39ee;box-shadow:0 12px 28px rgba(108,71,255,.3)}
.wd-cm-gate-submit:disabled{opacity:.6;box-shadow:none}
.wd-cm-gate-form .wd-cm-link-btn{color:#5b3df5;font-size:11px}
.wd-cm-gate-form .wd-cm-link-btn:hover{color:#4526d8}
.wd-cm-gate-form .wd-cm-link-btn code{background:#f1edff;color:#5b3df5}
.wd-cm-gate-form .wd-cm-gate-resend{align-self:center;margin-top:1px;font-size:11px}
.wd-cm-gate-form .wd-cm-error{color:#c22a52;background:#fff1f5;border:1px solid #ffd3df;border-radius:9px;font-size:11px;padding:8px 11px}
.wd-cm-gate-notice{margin:0;padding:9px 11px;border:1px solid #c9eeda;border-radius:9px;background:#eefbf3;color:#1e7a4a}
.wd-cm-gate-notice .wd-cm-icon{color:#1f9d63}
.wd-cm-gate-notice p{margin:0;font-size:11px;line-height:1.55;color:#1e7a4a}
.wd-cm-gate-offline{margin:0;padding:10px 12px;border:1px solid #f3d3ae;border-radius:10px;background:#fff7ec;color:#9a5a17}
.wd-cm-gate-offline .wd-cm-icon{color:#c47a22}
.wd-cm-gate-offline-body strong{display:block;font-size:11.5px;color:#8a4d0c}
.wd-cm-gate-offline-body p{margin:2px 0 5px;font-size:10.5px;line-height:1.55;color:#a06a2c}
.wd-cm-gate-offline .wd-cm-link-btn{color:#a55a0a;font-size:10.5px}
.wd-cm-gate-offline .wd-cm-link-btn:hover{color:#7d4204}
.wd-cm-steps{display:flex;flex-wrap:wrap;gap:6px;list-style:none;margin:10px 0 0;padding:0}
.wd-cm-step{display:flex;align-items:center;gap:5px;font-size:10px;color:#8a90a3;min-width:0}
.wd-cm-step+.wd-cm-step::before{content:"";width:12px;height:1px;background:#d9dce6;margin-right:1px}
.wd-cm-step-index{display:grid;place-items:center;width:16px;height:16px;flex:none;border-radius:50%;border:1px solid #d9dce6;font-size:9px;font-weight:600;color:#9aa0b2}
.wd-cm-step[data-state=current]{color:#2f4a8a;font-weight:600}
.wd-cm-step[data-state=current] .wd-cm-step-index{border-color:#4d6bfe;background:#4d6bfe;color:#fff}
.wd-cm-step[data-state=done]{color:#5f8a6a}
.wd-cm-step[data-state=done] .wd-cm-step-index{border-color:#9fc6a8;background:#eef7f0;color:#4c7d58}
.wd-cm-error{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px}
.wd-cm-error .wd-cm-link-btn{font-size:10.5px}
`;

  const sheet = Object.assign(document.createElement("style"), { textContent: `${styles}\n${planetStyles}\n${orbitStyles}\n${polishedStyles}` });
  sheet.dataset.wdCommunityStyles = "";
  document.head.append(sheet);

  const removeView = slots.inject("conversation.view", () => slots.register({
    name: "conversation.view",
    id: "planet",
    order: 15,
    label: () => local("星球", "Planet"),
  }, (props) => h(CommunityBoundary, null, h(CommunityView, props))));

  // 启动时后台校验登录并预热侧边栏身份，避免打开星球加载时跳回原生。
  refreshCommunityIdentityInBackground();

  // 「鲸梦主题 → 个人资料」设置页复用同一套云端资料读写。
  const settingsBridge = {
    loadProfile: loadCommunityProfileForSettings,
    saveProfile: saveCommunityProfileForSettings,
    syncLocal: syncDirtyLocalProfile,
  };
  try {
    window.__WD_COMMUNITY_SETTINGS__ = settingsBridge;
  } catch {
  }

  return {
    dispose() {
      shareBridges.delete(bridge);
      releaseShareHint();
      bridge.dispose();
      try {
        if (typeof removeView === "function") removeView();
      } catch (error) {
        /* 宿主已经回收插槽时忽略 */
      }
      try {
        if (window.__WD_COMMUNITY_SETTINGS__ === settingsBridge) delete window.__WD_COMMUNITY_SETTINGS__;
      } catch {
      }
      sheet.remove();
    },
  };
}
