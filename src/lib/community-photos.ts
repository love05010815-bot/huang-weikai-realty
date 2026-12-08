/**
 * 🏢 成交過的社區 —— 社區大樓外觀照（/deals 的社區卡片上面那張）
 *
 * 2026-12-08 系統擁有者：「115 年成交的社區我要放上社區大樓外觀照」→ 站上沒有任何社區外觀照
 * （建案總表只有案名與座標、物件照是單一戶的室內），所以做成他在後台自己上傳：
 * /admin/deals 的「社區外觀照」分頁，一個社區一張。
 *
 * 一個社區一列（表 `community_photo`，自動建）：
 *   name_key ＝ normalizeName(社區名)，跟 /deals 把成交併成社區卡片用的是同一個正規化，
 *              所以「聯悦馥／聯悅馥」是同一張照片；name 留他填的原字只給人看。
 *   url      ＝ Vercel Blob 網址（上傳走精選好案那支 `/api/admin/listings/photo`，同一個 store）。
 *
 * 🔴 這張表沒有個資（社區名＋一張大樓外觀照），但**刪除一律只刪指定的那一個 name_key**。
 * 🔴 換照片／移除時舊的 Blob 檔會一起刪；只刪 Blob 網域的（`deleteListingPhoto` 自己會擋）。
 *
 * ⚠️ 有 Prisma：客戶端元件不能 import 這支。
 */
import { unstable_cache } from "next/cache";
import { db } from "@/lib/db";
import { deleteListingPhoto } from "@/lib/listing-photos";
import { isBlobUrl } from "@/lib/photo-src";
import { normalizeName } from "@/lib/project-match";
import { TRACK_RECORD_TAG } from "@/lib/track-record";

let ensured = false;

export async function ensureCommunityPhotoTable(): Promise<void> {
  if (ensured) return;
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS community_photo (
      name_key   VARCHAR(120) NOT NULL,
      name       VARCHAR(80)  NOT NULL,
      url        VARCHAR(500) NOT NULL,
      updated_at DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (name_key)
    )
  `);
  ensured = true;
}

type Row = { name_key: string; url: string };

/** name_key → 照片網址（後台用，不快取） */
export async function listCommunityPhotos(): Promise<Record<string, string>> {
  await ensureCommunityPhotoTable();
  const rows = await db.$queryRawUnsafe<Row[]>(`SELECT name_key, url FROM community_photo`);
  const out: Record<string, string> = {};
  for (const r of rows) out[r.name_key] = r.url;
  return out;
}

const loadCached = unstable_cache(listCommunityPhotos, ["community-photos-v1"], { revalidate: 3600, tags: [TRACK_RECORD_TAG] });

/** 前台用：快取一小時、只存成功的；讀不到回空物件（卡片照樣出來，只是沒有照片）。 */
export async function getCommunityPhotos(): Promise<Record<string, string>> {
  try {
    return await loadCached();
  } catch (e) {
    console.error("[community-photos] 讀不到社區外觀照", e);
    return {};
  }
}

/** 設定（或換掉）一個社區的外觀照。只收 Blob 網址——別的網址我們管不到它哪天消失。 */
export async function setCommunityPhoto(name: string, url: string): Promise<void> {
  const clean = name.trim();
  const key = normalizeName(clean);
  if (!key) throw new Error("社區名稱是空的");
  if (!isBlobUrl(url)) throw new Error("照片網址不是這個網站上傳的");
  await ensureCommunityPhotoTable();
  const old = await db.$queryRaw<Row[]>`SELECT name_key, url FROM community_photo WHERE name_key = ${key}`;
  await db.$executeRaw`
    INSERT INTO community_photo (name_key, name, url) VALUES (${key}, ${clean.slice(0, 80)}, ${url})
    ON DUPLICATE KEY UPDATE name = VALUES(name), url = VALUES(url)`;
  if (old[0] && old[0].url !== url) await deleteListingPhoto(old[0].url);
}

/** 移除一個社區的外觀照（只刪這一個 name_key）。回傳有沒有刪到。 */
export async function removeCommunityPhoto(name: string): Promise<boolean> {
  const key = normalizeName(name);
  if (!key) return false;
  await ensureCommunityPhotoTable();
  const old = await db.$queryRaw<Row[]>`SELECT name_key, url FROM community_photo WHERE name_key = ${key}`;
  if (old.length === 0) return false;
  await db.$executeRaw`DELETE FROM community_photo WHERE name_key = ${key}`;
  await deleteListingPhoto(old[0].url);
  return true;
}
