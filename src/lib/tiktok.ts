/**
 * 🎵 TikTok —— 只做一件事：讀自己帳號的影片與觀看數（後台 /admin/inbox/videos）。
 *
 * 2026-12-03 系統擁有者申請了 TikTok 開發者 App（Sandbox），補上五平台影片觀看數的最後一家。
 * 留言不接：Display API 沒有留言的端點。
 *
 * 啟用前提（一次性，都在 developers.tiktok.com 那個 App 的 Sandbox 裡）：
 *   1. 加產品 Login Kit，Redirect URI 填 {BASE}/api/admin/tiktok/callback
 *   2. Scopes 加 user.info.basic、video.list
 *   3. Target users 加入他自己的 TikTok 帳號（Sandbox 只有名單上的帳號能授權）
 *   4. Client key／secret 設成環境變數 TIKTOK_CLIENT_KEY／TIKTOK_CLIENT_SECRET
 *   5. 到後台「影片觀看數」分頁按「綁定 TikTok」
 *
 * 格式照官方文件（2026-12-03 逐頁對過）：
 *   ・授權頁  https://www.tiktok.com/v2/auth/authorize/ （scope 用逗號分隔；網頁版不用 PKCE）
 *   ・換權杖  POST https://open.tiktokapis.com/v2/oauth/token/ （x-www-form-urlencoded）
 *   ・影片    POST https://open.tiktokapis.com/v2/video/list/?fields=… （一次最多 20 支，cursor 翻頁）
 *
 * 🔑 權杖兩層：access token 很短（文件寫 2 小時），refresh token 約半年。
 *    🔴 **每次 refresh 都會換一把新的 refresh token，舊的立刻失效** —— 一定要把新的存回去，
 *    漏存一次下次就整個要重新綁定。
 *
 * ✅ 2026-12-04 他本人綁定成功，257 支影片有觀看數。換權杖那段（2 小時後第一次 refresh）要再看一次後台有沒有報錯。
 */
import { getConfig, setConfig } from "@/lib/google-calendar";
import type { PlatformVideoFetch, VideoStat } from "@/lib/video-stats-types";
import { isPublishTempUrl, isTiktokUploadUrl, planTiktokChunks, type TiktokChunkPlan } from "@/lib/video-publish-plan";

const AUTH_URL = "https://www.tiktok.com/v2/auth/authorize/";
const TOKEN_URL = "https://open.tiktokapis.com/v2/oauth/token/";
const API = "https://open.tiktokapis.com/v2";

// 2026-12-04：貼進 Vercel 時尾巴多一個空白或換行，TikTok 只會回「Client key or secret is incorrect」，所以一律 trim
const CLIENT_KEY = (process.env.TIKTOK_CLIENT_KEY || "").trim();
const CLIENT_SECRET = (process.env.TIKTOK_CLIENT_SECRET || "").trim();
const BASE_URL = process.env.APPOINTMENT_BASE_URL || "https://example.com";

export const TIKTOK_REDIRECT_URI = `${BASE_URL}/api/admin/tiktok/callback`;

// 2026-12-10 加 video.upload：影片上架把檔案送進他 TikTok App 的草稿匣（Content Posting API）。
// 🔴 這個 scope 要先在開發者後台的 App 裡加好，不然授權頁會直接報錯（連原本的觀看數都綁不了）。
const SCOPES = "user.info.basic,video.list,video.upload";

const ACCESS_KEY = "tiktok_access_token";
const ACCESS_EXPIRES_KEY = "tiktok_access_expires";
const REFRESH_KEY = "tiktok_refresh_token";
const OPEN_ID_KEY = "tiktok_open_id";
const NAME_KEY = "tiktok_display_name";
/** 這把權杖實際拿到哪些 scope（換權杖的回應裡有）。影片上架靠它判斷 video.upload 到位了沒 */
const SCOPE_KEY = "tiktok_scope";

export function isTiktokConfigured(): boolean {
  return Boolean(CLIENT_KEY && CLIENT_SECRET);
}

export async function isTiktokBound(): Promise<boolean> {
  if (!isTiktokConfigured()) return false;
  return Boolean(await getConfig(REFRESH_KEY));
}

export function getTiktokAuthUrl(state: string): string {
  const p = new URLSearchParams({
    client_key: CLIENT_KEY,
    response_type: "code",
    scope: SCOPES,
    redirect_uri: TIKTOK_REDIRECT_URI,
    state,
  });
  return `${AUTH_URL}?${p}`;
}

type TokenResponse = {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  open_id?: string;
  scope?: string;
  error?: string;
  error_description?: string;
};

/** 打換權杖端點。成功就把三樣東西存起來並回 access token；失敗把 TikTok 的原話帶出去 */
async function requestToken(
  fields: Record<string, string>,
): Promise<{ ok: true; accessToken: string } | { ok: false; error: string }> {
  try {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_key: CLIENT_KEY, client_secret: CLIENT_SECRET, ...fields }),
      cache: "no-store",
    });
    const d = (await res.json().catch(() => ({}))) as TokenResponse;
    if (!res.ok || !d.access_token) {
      return { ok: false, error: d.error_description || d.error || `TikTok 回 ${res.status}` };
    }
    const expires = new Date(Date.now() + (d.expires_in ?? 7200) * 1000).toISOString();
    await setConfig(ACCESS_KEY, d.access_token);
    await setConfig(ACCESS_EXPIRES_KEY, expires);
    // 🔴 refresh token 會輪替：回應裡有新的就一定要存，舊的已經作廢
    if (d.refresh_token) await setConfig(REFRESH_KEY, d.refresh_token);
    if (d.open_id) await setConfig(OPEN_ID_KEY, d.open_id);
    if (d.scope) await setConfig(SCOPE_KEY, d.scope);
    return { ok: true, accessToken: d.access_token };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** 授權碼 → 權杖，存起來，順便問一次顯示名稱 */
export async function exchangeTiktokCode(code: string): Promise<{ ok: boolean; error?: string }> {
  const r = await requestToken({
    code,
    grant_type: "authorization_code",
    redirect_uri: TIKTOK_REDIRECT_URI,
  });
  if (!r.ok) return r;

  // 名稱只是顯示用，拿不到不算綁定失敗
  try {
    const res = await fetch(`${API}/user/info/?fields=open_id,display_name`, {
      headers: { Authorization: `Bearer ${r.accessToken}` },
      cache: "no-store",
    });
    const j = (await res.json()) as { data?: { user?: { display_name?: string } } };
    await setConfig(NAME_KEY, j.data?.user?.display_name || null);
  } catch (e) {
    console.error("[tiktok] 讀顯示名稱失敗（不影響綁定）:", e);
  }
  return { ok: true };
}

/** 還有效就用存著的 access token，快到期（剩不到 5 分鐘）就拿 refresh token 換新的 */
async function getAccessToken(): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const [token, expires, refresh] = await Promise.all([
    getConfig(ACCESS_KEY),
    getConfig(ACCESS_EXPIRES_KEY),
    getConfig(REFRESH_KEY),
  ]);
  if (token && expires && Date.parse(expires) - Date.now() > 5 * 60 * 1000) return { ok: true, token };
  if (!refresh) return { ok: false, error: "沒有 refresh token，請重新綁定 TikTok" };
  const r = await requestToken({ grant_type: "refresh_token", refresh_token: refresh });
  return r.ok
    ? { ok: true, token: r.accessToken }
    : { ok: false, error: `換新權杖失敗：${r.error}（多半是授權過期或被撤銷，請重新綁定 TikTok）` };
}

type TiktokVideo = {
  id?: string;
  title?: string;
  video_description?: string;
  /** UTC 秒（不是毫秒；翻頁用的 cursor 才是毫秒） */
  create_time?: number;
  share_url?: string;
  view_count?: number;
  like_count?: number;
  comment_count?: number;
};

const AUTH_HREF = "/api/admin/tiktok/auth";

/**
 * 自己帳號的公開影片與觀看數。一次 20 支、照 cursor 往下翻，最多 max 支。
 * 沒設金鑰／沒綁定時不是錯誤：回 bound=false 並在 notice 講下一步是什麼。
 */
export async function fetchTiktokVideoStats(max = 300): Promise<PlatformVideoFetch> {
  const base: PlatformVideoFetch = {
    platform: "tiktok",
    bound: false,
    accountName: null,
    videos: [],
    error: null,
    viewsMissing: null,
  };
  if (!isTiktokConfigured()) {
    base.notice =
      "TikTok 還沒接：網站上還沒有 TikTok App 的金鑰（Vercel 環境變數 TIKTOK_CLIENT_KEY、TIKTOK_CLIENT_SECRET）。設好並重新部署後，這裡會出現「綁定 TikTok」。";
    return base;
  }
  if (!(await getConfig(REFRESH_KEY))) {
    base.notice = "TikTok 的金鑰設好了，還差授權這一步（用你發影片的那個 TikTok 帳號登入，可以掃 QR code）。";
    base.action = { href: AUTH_HREF, label: "綁定 TikTok →" };
    return base;
  }
  base.bound = true;
  base.accountName = await getConfig(NAME_KEY);

  const t = await getAccessToken();
  if (!t.ok) {
    base.error = t.error;
    base.action = { href: AUTH_HREF, label: "重新綁定 TikTok →" };
    return base;
  }

  try {
    const out: VideoStat[] = [];
    let cursor: number | undefined;
    while (out.length < max) {
      const res = await fetch(
        `${API}/video/list/?fields=id,title,video_description,create_time,share_url,view_count,like_count,comment_count`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${t.token}`, "Content-Type": "application/json" },
          body: JSON.stringify(cursor === undefined ? { max_count: 20 } : { max_count: 20, cursor }),
          cache: "no-store",
        },
      );
      const j = (await res.json().catch(() => ({}))) as {
        data?: { videos?: TiktokVideo[]; cursor?: number; has_more?: boolean };
        error?: { code?: string; message?: string };
      };
      if (!res.ok || (j.error?.code && j.error.code !== "ok")) {
        const why = j.error?.message || j.error?.code || `TikTok 回 ${res.status}`;
        if (out.length === 0) {
          base.error = why;
          return base;
        }
        break; // 後面的頁失敗就用已經拿到的
      }
      for (const v of j.data?.videos || []) {
        if (!v.id) continue;
        out.push({
          platform: "tiktok",
          id: v.id,
          title: v.title || v.video_description || "",
          publishedAt: v.create_time ? new Date(v.create_time * 1000).toISOString() : "",
          permalink: v.share_url || null,
          views: typeof v.view_count === "number" ? v.view_count : null,
          likes: typeof v.like_count === "number" ? v.like_count : null,
          comments: typeof v.comment_count === "number" ? v.comment_count : null,
        });
      }
      if (!j.data?.has_more || j.data.cursor === undefined) break;
      cursor = j.data.cursor;
    }
    base.videos = out.slice(0, max);
    return base;
  } catch (e) {
    console.error("[tiktok] 抓影片觀看數例外:", e);
    base.error = e instanceof Error ? e.message : String(e);
    return base;
  }
}

// ---------------------------------------------------------------- 影片上架（送進草稿匣）

/**
 * 影片上架那一頁要知道的三件事：金鑰設了沒、綁了沒、這把權杖有沒有 video.upload。
 * scope 是 2026-12-10 才開始存的 —— 在那之前綁的沒有這筆紀錄，一律當成「還沒有」，反正也要重新綁定。
 */
export async function getTiktokPublishStatus(): Promise<{
  configured: boolean;
  bound: boolean;
  accountName: string | null;
  canUpload: boolean;
}> {
  if (!isTiktokConfigured()) return { configured: false, bound: false, accountName: null, canUpload: false };
  const [refresh, name, scope] = await Promise.all([getConfig(REFRESH_KEY), getConfig(NAME_KEY), getConfig(SCOPE_KEY)]);
  return {
    configured: true,
    bound: Boolean(refresh),
    accountName: name,
    canUpload: Boolean(refresh) && (scope || "").split(",").map((s) => s.trim()).includes("video.upload"),
  };
}

type TiktokApiError = { code?: string; message?: string };

function tiktokInitError(status: number, err: TiktokApiError | undefined): string {
  switch (err?.code) {
    case "scope_not_authorized":
      return "這把 TikTok 授權沒有 video.upload 權限，要到開發者後台加好後重新綁定";
    case "spam_risk_too_many_pending_share":
      return "TikTok 草稿匣裡還有 5 支沒發（24 小時內最多 5 支待發），先到 App 把之前的發掉或刪掉";
    case "spam_risk_user_banned_from_posting":
      return "TikTok 說這個帳號目前被限制發文";
    case "access_token_invalid":
      return "TikTok 授權失效了，要重新綁定";
    case "rate_limit_exceeded":
      return "TikTok 說太頻繁了，等一分鐘再試";
    default:
      return err?.message || err?.code || `TikTok 回 ${status}`;
  }
}

/**
 * 向 TikTok 開一個「送進草稿匣」的上傳。回上傳網址與切塊方式，檔案由瀏覽器直接 PUT 給 TikTok。
 *
 * 為什麼是草稿匣（inbox）不是直接發佈：未稽核的 App 直接發佈一律只有自己看得到；
 * 草稿匣這條路是他在 TikTok App 裡自己按發佈，公開範圍他自己選。說明文字也是在 App 裡打。
 */
export async function startTiktokInboxUpload(
  size: number,
): Promise<{ ok: true; publishId: string; uploadUrl: string; plan: TiktokChunkPlan } | { ok: false; error: string }> {
  const t = await getAccessToken();
  if (!t.ok) return t;
  let plan: TiktokChunkPlan;
  try {
    plan = planTiktokChunks(size);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  try {
    const res = await fetch(`${API}/post/publish/inbox/video/init/`, {
      method: "POST",
      headers: { Authorization: `Bearer ${t.token}`, "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify({
        source_info: {
          source: "FILE_UPLOAD",
          video_size: size,
          chunk_size: plan.chunkSize,
          total_chunk_count: plan.totalChunkCount,
        },
      }),
      cache: "no-store",
    });
    const j = (await res.json().catch(() => ({}))) as {
      data?: { publish_id?: string; upload_url?: string };
      error?: TiktokApiError;
    };
    if (!res.ok || (j.error?.code && j.error.code !== "ok") || !j.data?.publish_id || !j.data.upload_url) {
      return { ok: false, error: tiktokInitError(res.status, j.error) };
    }
    return { ok: true, publishId: j.data.publish_id, uploadUrl: j.data.upload_url, plan };
  } catch (e) {
    console.error("[tiktok] 開草稿匣上傳例外:", e);
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** 上傳完之後問 TikTok：收到了沒、進草稿匣了沒 */
export async function getTiktokUploadStatus(
  publishId: string,
): Promise<{ ok: true; status: string; failReason: string | null } | { ok: false; error: string }> {
  const t = await getAccessToken();
  if (!t.ok) return t;
  try {
    const res = await fetch(`${API}/post/publish/status/fetch/`, {
      method: "POST",
      headers: { Authorization: `Bearer ${t.token}`, "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify({ publish_id: publishId }),
      cache: "no-store",
    });
    const j = (await res.json().catch(() => ({}))) as {
      data?: { status?: string; fail_reason?: string };
      error?: TiktokApiError;
    };
    if (!res.ok || (j.error?.code && j.error.code !== "ok") || !j.data?.status) {
      return { ok: false, error: j.error?.message || j.error?.code || `TikTok 回 ${res.status}` };
    }
    return { ok: true, status: j.data.status, failReason: j.data.fail_reason || null };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 備用路：瀏覽器直傳被擋（跨網域）時，伺服器從我們的暫存檔抓一塊、轉交給 TikTok。
 * 兩頭的網址都只准是自己人（暫存 Blob／TikTok 的網域），免得這支被拿來當跳板。
 * 回 done=true 表示 TikTok 說整支都收齊了（201）。
 */
export async function relayTiktokChunk(input: {
  blobUrl: string;
  uploadUrl: string;
  start: number;
  end: number;
  total: number;
  mime: string;
}): Promise<{ ok: true; done: boolean } | { ok: false; error: string }> {
  if (!isPublishTempUrl(input.blobUrl) || !isTiktokUploadUrl(input.uploadUrl)) return { ok: false, error: "網址不對" };
  const { start, end, total } = input;
  if (!(start >= 0 && end >= start && end < total) || end - start + 1 > 128 * 1024 * 1024) {
    return { ok: false, error: "切塊範圍不對" };
  }
  try {
    const src = await fetch(input.blobUrl, { headers: { Range: `bytes=${start}-${end}` }, cache: "no-store" });
    if (src.status !== 206 && !(src.status === 200 && start === 0 && end === total - 1)) {
      return { ok: false, error: `讀暫存檔失敗（${src.status}）` };
    }
    const body = await src.arrayBuffer();
    if (body.byteLength !== end - start + 1) return { ok: false, error: "暫存檔讀到的大小不對" };
    const res = await fetch(input.uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": input.mime,
        "Content-Length": String(body.byteLength),
        "Content-Range": `bytes ${start}-${end}/${total}`,
      },
      body,
      cache: "no-store",
    });
    if (res.status === 201) return { ok: true, done: true };
    if (res.status === 206) return { ok: true, done: false };
    return { ok: false, error: `TikTok 不收這一塊（${res.status}）` };
  } catch (e) {
    console.error("[tiktok] 代傳一塊例外:", e);
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
