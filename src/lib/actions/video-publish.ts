"use server";
/**
 * 影片上架（/admin/videos/publish）的兩個動作：
 *   1. beginYoutubeUploadAction —— 向 YouTube 開上傳工作階段，回上傳網址給瀏覽器
 *   2. finishYoutubePublishAction —— 瀏覽器傳完後，確認那支真的在我們頻道上，再建官網那一筆
 *
 * 影片檔本身**不經過這裡**（Vercel 函式 4.5MB 上限），是瀏覽器直接傳給 YouTube。
 *
 * ⚠️ 這個檔是 "use server"：不要 `export type { }` 轉出型別（執行期整頁 500，tsc 抓不到，
 *    見記憶 learning_use_server_type_reexport）。畫面要的型別從 lib 直接 import type。
 */
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { isCurrentUserAdmin } from "@/lib/admin-check";
import { createVideo, isVideoCategory, validateVideo, type VideoCategory } from "@/lib/videos";
import { getUploadedYoutubeVideo, isYoutubeBound, startYoutubeUpload, type YoutubePrivacy } from "@/lib/youtube";
import { advanceInstagramReel, getFacebookVideoStatus, startFacebookVideo, startInstagramReel } from "@/lib/meta";
import { getTiktokUploadStatus, relayTiktokChunk, startTiktokInboxUpload } from "@/lib/tiktok";
import { PUBLISH_TEMP_PREFIX, isPublishTempUrl, socialCaption } from "@/lib/video-publish-plan";

const PRIVACY: YoutubePrivacy[] = ["public", "unlisted", "private"];

/** YouTube 標題上限 100 字、說明 5000 字，而且兩者都不准有角括號 */
function clean(s: string, max: number): string {
  return Array.from((s ?? "").replace(/[<>]/g, "").trim()).slice(0, max).join("");
}

export async function beginYoutubeUploadAction(input: {
  title: string;
  description: string;
  privacy: string;
  size: number;
  mime: string;
}): Promise<{ ok: true; uploadUrl: string } | { ok: false; error: string }> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  if (!(await isYoutubeBound())) return { ok: false, error: "YouTube 還沒綁定，請先到留言收件匣綁定頻道" };

  const title = clean(input.title, 100);
  if (!title) return { ok: false, error: "標題不能空白" };
  const privacy = PRIVACY.find((p) => p === input.privacy);
  if (!privacy) return { ok: false, error: "公開設定不對" };
  if (!Number.isFinite(input.size) || input.size <= 0) return { ok: false, error: "還沒選影片檔" };
  if (!/^video\//.test(input.mime || "")) return { ok: false, error: "這個檔不是影片" };

  // 瀏覽器之後要從這個網域 PUT 到 YouTube，開工作階段時就得告訴 Google 是哪個網域
  const h = await headers();
  const origin = h.get("origin") || (h.get("host") ? `https://${h.get("host")}` : "");
  if (!origin) return { ok: false, error: "認不出這個頁面的網域，沒辦法開上傳" };

  return startYoutubeUpload({
    title,
    description: clean(input.description, 5000),
    privacy,
    size: input.size,
    mime: input.mime,
    origin,
  });
}

export async function finishYoutubePublishAction(input: {
  videoId: string;
  title: string;
  summary: string;
  category: string;
  /** 要不要同時在官網影音建一筆 */
  addToSite: boolean;
}): Promise<
  | { ok: true; youtubeUrl: string; privacy: string; siteAdded: boolean; siteNote: string | null }
  | { ok: false; error: string }
> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  if (!/^[\w-]{6,20}$/.test(input.videoId || "")) return { ok: false, error: "YouTube 回的影片編號不對" };

  // 不信瀏覽器：自己問 YouTube 這支是不是我們頻道的、實際是什麼公開狀態
  const got = await getUploadedYoutubeVideo(input.videoId);
  if (!got.ok) return { ok: false, error: got.error };
  if (!got.mine) return { ok: false, error: "這支影片不在綁定的頻道上，官網那筆沒有建" };

  const youtubeUrl = `https://www.youtube.com/watch?v=${input.videoId}`;
  const done = { ok: true as const, youtubeUrl, privacy: got.privacy };

  if (!input.addToSite) return { ...done, siteAdded: false, siteNote: null };

  // 私人影片放上官網，客戶看到的是「影片無法播放」—— 寧可不建，講清楚
  if (got.privacy === "private") {
    return {
      ...done,
      siteAdded: false,
      siteNote: "YouTube 上這支是「私人」，放到官網客戶也看不到，所以官網那筆先不建。到 YouTube 改成公開後，再到影音後台貼網址。",
    };
  }

  const category: VideoCategory = isVideoCategory(input.category) ? input.category : "knowledge";
  const checked = validateVideo({
    category,
    title: input.title,
    url: youtubeUrl,
    source: "youtube",
    posterUrl: "",
    bytes: null,
    summary: input.summary,
    publishedAt: "", // 空的＝今天（台北）
    status: "active",
  });
  if (!checked.ok) return { ...done, siteAdded: false, siteNote: `官網那筆沒建成：${checked.error}` };

  try {
    await createVideo(checked.value);
  } catch (e) {
    return {
      ...done,
      siteAdded: false,
      siteNote: `官網那筆沒建成：${e instanceof Error ? e.message : String(e)}。到影音後台貼上面那條網址就能補。`,
    };
  }
  revalidatePath("/");
  revalidatePath("/videos");
  revalidatePath("/admin/videos");
  return { ...done, siteAdded: true, siteNote: null };
}

// ---------------------------------------------------------------- Facebook／Instagram／TikTok（2026-12-10）
//
// FB、IG 不收瀏覽器直傳（rupload.facebook.com 預檢回 403），只能給一條公開網址讓它們自己來抓：
// 瀏覽器先把檔案直傳到 Blob 的 tmp-publish/ 底下 → 這裡把網址交給 FB／IG → 抓完就刪。
// TikTok 是瀏覽器直接 PUT 給 TikTok，不佔 Blob；直傳被擋才退回「伺服器從暫存檔一塊一塊轉交」。

type Fail = { ok: false; error: string };

/** 暫存檔留超過這麼久就當孤兒清掉（正常流程幾分鐘內就會自己刪） */
const TEMP_MAX_AGE_MS = 2 * 60 * 60 * 1000;

export async function beginFacebookPublishAction(input: {
  blobUrl: string;
  title: string;
  description: string;
  asReel: boolean;
}): Promise<{ ok: true; videoId: string } | Fail> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  if (!isPublishTempUrl(input.blobUrl)) return { ok: false, error: "暫存影片的網址不對" };
  const title = clean(input.title, 100);
  if (!title) return { ok: false, error: "標題不能空白" };
  return startFacebookVideo({
    fileUrl: input.blobUrl,
    title,
    caption: socialCaption(title, clean(input.description, 5000), 5000),
    asReel: Boolean(input.asReel),
  });
}

export async function checkFacebookPublishAction(videoId: string) {
  if (!(await isCurrentUserAdmin())) return { ok: false as const, error: "權限不足" };
  if (!/^\d{5,30}$/.test(videoId || "")) return { ok: false as const, error: "影片編號不對" };
  return getFacebookVideoStatus(videoId);
}

export async function beginInstagramPublishAction(input: {
  blobUrl: string;
  title: string;
  description: string;
}): Promise<{ ok: true; containerId: string } | Fail> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  if (!isPublishTempUrl(input.blobUrl)) return { ok: false, error: "暫存影片的網址不對" };
  const title = clean(input.title, 100);
  if (!title) return { ok: false, error: "標題不能空白" };
  return startInstagramReel({ videoUrl: input.blobUrl, caption: socialCaption(title, clean(input.description, 5000)) });
}

/** 問 IG 轉檔好了沒；好了這一步就順手發佈 */
export async function advanceInstagramPublishAction(containerId: string) {
  if (!(await isCurrentUserAdmin())) return { ok: false as const, error: "權限不足" };
  if (!/^\d{5,30}$/.test(containerId || "")) return { ok: false as const, error: "容器編號不對" };
  return advanceInstagramReel(containerId);
}

export async function beginTiktokUploadAction(input: { size: number; mime: string }) {
  if (!(await isCurrentUserAdmin())) return { ok: false as const, error: "權限不足" };
  if (!Number.isFinite(input.size) || input.size <= 0) return { ok: false as const, error: "還沒選影片檔" };
  if (!/^video\//.test(input.mime || "")) return { ok: false as const, error: "這個檔不是影片" };
  return startTiktokInboxUpload(input.size);
}

export async function checkTiktokUploadAction(publishId: string) {
  if (!(await isCurrentUserAdmin())) return { ok: false as const, error: "權限不足" };
  if (!/^[\w.~-]{4,64}$/.test(publishId || "")) return { ok: false as const, error: "上傳編號不對" };
  return getTiktokUploadStatus(publishId);
}

export async function relayTiktokChunkAction(input: {
  blobUrl: string;
  uploadUrl: string;
  start: number;
  end: number;
  total: number;
  mime: string;
}) {
  if (!(await isCurrentUserAdmin())) return { ok: false as const, error: "權限不足" };
  if (!/^video\/(mp4|quicktime|webm)$/.test(input.mime || "")) return { ok: false as const, error: "這個檔不是影片" };
  return relayTiktokChunk(input);
}

/**
 * 刪暫存影片。url 給了就刪那一支；不管有沒有給，都順手把 tmp-publish/ 底下放超過兩小時的孤兒清掉
 * （他傳到一半關掉分頁的那種）。🔴 只准動 tmp-publish/ 前綴 —— 同一個 Blob 裡還有精選好案的照片。
 */
export async function cleanupPublishTempAction(url: string | null): Promise<{ ok: true; removed: number } | Fail> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    const { del, list } = await import("@vercel/blob");
    const targets = new Set<string>();
    if (url && isPublishTempUrl(url)) targets.add(url);
    const old = await list({ prefix: PUBLISH_TEMP_PREFIX, limit: 100 });
    for (const b of old.blobs) {
      if (isPublishTempUrl(b.url) && Date.now() - new Date(b.uploadedAt).getTime() > TEMP_MAX_AGE_MS) targets.add(b.url);
    }
    if (targets.size > 0) await del([...targets]);
    return { ok: true, removed: targets.size };
  } catch (e) {
    console.error("[video-publish] 清暫存影片失敗:", e);
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
