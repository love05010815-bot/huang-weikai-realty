/**
 * 影片上架（/admin/videos/publish）裡「不碰資料庫、不碰金鑰」的規則 —— 畫面與伺服器共用。
 * 客戶端元件只能 import 這個檔（lib/meta.ts、lib/tiktok.ts 有 Prisma）。
 *
 * 改完跑 `npm run check:video-publish`。
 */

/** 頁面一打開，伺服器算好每一家「現在能不能勾」交給表單 */
export type PublishTarget = {
  /** 權限到位、可以勾 */
  ready: boolean;
  /** 印在那一列底下的說明（能勾時是帳號名稱與注意事項，不能勾時是還差什麼） */
  note: string;
  /** 不能勾時的下一步（重新綁定的連結） */
  action?: { href: string; label: string };
};

export type PublishTargets = { facebook: PublishTarget; instagram: PublishTarget; tiktok: PublishTarget };

/** 暫存影片在 Blob 裡的資料夾。清理只准動這個前綴底下的東西 */
export const PUBLISH_TEMP_PREFIX = "tmp-publish/";

/** 這條網址是不是我們自己放的暫存影片（不是的話伺服器一律不碰、不轉交給任何平台） */
export function isPublishTempUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (
      u.protocol === "https:" &&
      u.hostname.endsWith(".public.blob.vercel-storage.com") &&
      u.pathname.startsWith(`/${PUBLISH_TEMP_PREFIX}`)
    );
  } catch {
    return false;
  }
}

/** TikTok 給的上傳網址只准是它自己的網域（伺服器代傳時用，免得被拿來打別的地方） */
export function isTiktokUploadUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname.endsWith(".tiktokapis.com");
  } catch {
    return false;
  }
}

const MB = 1024 * 1024;
/** TikTok 規定每塊 5～64MB、最後一塊可以到 128MB。抓 10MB：伺服器代傳時記憶體也吃得下 */
export const TIKTOK_CHUNK_BYTES = 10 * MB;

export type TiktokChunkPlan = {
  chunkSize: number;
  totalChunkCount: number;
  /** 每一塊的起訖位元組（含頭含尾），照順序傳 */
  ranges: Array<{ start: number; end: number }>;
};

/**
 * 照 TikTok 的規則切塊：塊數＝檔案大小÷塊大小**無條件捨去**，尾巴併進最後一塊。
 * 不到兩塊的量就整支一次傳（塊大小＝檔案大小）。
 */
export function planTiktokChunks(size: number, chunk = TIKTOK_CHUNK_BYTES): TiktokChunkPlan {
  if (!Number.isFinite(size) || size <= 0) throw new Error("檔案大小不對");
  if (size < chunk * 2) {
    return { chunkSize: size, totalChunkCount: 1, ranges: [{ start: 0, end: size - 1 }] };
  }
  const count = Math.floor(size / chunk);
  const ranges: TiktokChunkPlan["ranges"] = [];
  for (let i = 0; i < count; i++) {
    ranges.push({ start: i * chunk, end: i === count - 1 ? size - 1 : (i + 1) * chunk - 1 });
  }
  return { chunkSize: chunk, totalChunkCount: count, ranges };
}

/** 檔案的長寬秒數（瀏覽器讀得出來才有） */
export type VideoMeta = { width: number; height: number; seconds: number };

/**
 * Facebook 的 Reels 只收直式、3～90 秒。不符合就改發成粉專的一般影片 ——
 * 寧可換個形式發出去，也不要送過去才被退。讀不到長寬秒數時當成 Reels 送（他的成品幾乎都是）。
 */
export function facebookAsReel(meta: VideoMeta | null): boolean {
  if (!meta) return true;
  return meta.height > meta.width && meta.seconds >= 3 && meta.seconds <= 90;
}

/** Instagram Reels：3 秒～15 分鐘、300MB 以內。回 null＝可以發，回字串＝為什麼不行 */
export function instagramBlocker(meta: VideoMeta | null, bytes: number): string | null {
  if (bytes > 300 * MB) return "Instagram 只收 300MB 以內的影片";
  if (meta && meta.seconds < 3) return "Instagram 的 Reels 至少要 3 秒";
  if (meta && meta.seconds > 15 * 60) return "Instagram 的 Reels 最長 15 分鐘";
  return null;
}

/** FB／IG 的貼文文字：標題一行、空一行、說明。IG 上限 2200 字 */
export function socialCaption(title: string, description: string, max = 2200): string {
  const t = (title ?? "").trim();
  const d = (description ?? "").trim();
  // 說明的第一行如果就是標題，不要重複印兩次
  const text = d && d.split("\n")[0].trim() !== t ? `${t}\n\n${d}` : d || t;
  return Array.from(text).slice(0, max).join("");
}

/** TikTok 退件原因（status/fetch 的 fail_reason）翻成人話 */
export function tiktokFailReason(code: string | undefined): string {
  switch (code) {
    case "file_format_check_failed":
      return "TikTok 不收這個檔案格式（用 MP4／H.264 最保險）";
    case "duration_check_failed":
      return "影片長度不符合 TikTok 的規定";
    case "frame_rate_check_failed":
      return "影片的幀率不符合 TikTok 的規定（要 23～60）";
    case "picture_size_check_failed":
      return "影片的長寬不符合 TikTok 的規定（每邊 360～4096）";
    case "auth_removed":
      return "TikTok 的授權被取消了，要重新綁定";
    case "spam_risk_too_many_posts":
      return "TikTok 說今天發太多了，明天再試";
    case "spam_risk_user_banned_from_posting":
      return "TikTok 說這個帳號目前被限制發文";
    case "publish_cancelled":
      return "這次上傳被取消了";
    default:
      return code ? `TikTok 退件：${code}` : "TikTok 退件，沒有說原因";
  }
}
