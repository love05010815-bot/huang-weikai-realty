/**
 * 同事工具入口（/team）的純邏輯：個人連結怎麼認、外掛檔案清單怎麼讀。
 *
 * 2026-12-28 他要的：同事的工具散在好幾條連結（買方建檔、租件排版、591、FB…），改成**一條連結**，
 * 以後要分享新工具只要加進清單，同事不用再收新連結。
 *
 * 同日第二版（他的原話：「我的授權碼要使用個人的…同仁離職後我一樣要收回這位同仁的使用權」）：
 * 第一版的「全店共用授權碼」拿掉，**改成一人一條個人連結**。個人金鑰＝買方建檔 /intake 的那一把
 * （match_colleague.intake_key），所以：
 *   - 不限裝置、不限台數（手機電腦都能開；只有 591／FB 外掛另外綁電腦，那是外掛自己的授權碼）
 *   - 離職 → 後台「買方資料建檔 → 同事」按停用 → 入口、買方建檔、自售認領、租件排版一次全部收回
 *
 * 這個檔不碰資料庫、不碰 cookie（那些在 lib/team-hub.ts），check 腳本可以直接跑：npm run check:team-hub
 */

/** cookie 裡放的就是那把個人金鑰（httpOnly）。每一次請求都重新查這把金鑰還有沒有效，停用立刻生效。 */
export const TEAM_COOKIE = "team_hub";
/** 記多久：半年。停用同事會提早失效（不是靠 cookie 過期）。 */
export const TEAM_COOKIE_MAX_AGE = 60 * 60 * 24 * 180;

const KEY_RE = /^[A-Za-z0-9_-]{20,80}$/;

/** 長得像不像個人金鑰（base64url、20–80 字；見 lib/match/intake-key.ts）。只看長相，有沒有效要查資料庫。 */
export const looksLikeKey = (v: unknown): v is string => typeof v === "string" && KEY_RE.test(v);

/**
 * 同事貼進來的可能是整條連結（https://…/team?key=xxxx、舊的 /intake?key=xxxx）也可能只有金鑰。
 * 拿出金鑰；看不懂回空字串。
 */
export function personalKeyFrom(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const s = raw.trim();
  const m = /[?&]key=([A-Za-z0-9_-]{20,80})(?:[&#\s]|$)/.exec(s);
  if (m) return m[1];
  return KEY_RE.test(s) ? s : "";
}

// ---------------------------------------------------------------- 外掛的下載檔

/** 哪一格（591／FB）放哪一版。存在 appointment_config 的 team_hub_files。 */
export const FILE_SLOTS = ["post591", "fb"] as const;
export type FileSlot = (typeof FILE_SLOTS)[number];
export type HubFile = { version: string; zipUrl: string; zipName: string; manualUrl: string; at: string };
export type HubFiles = Partial<Record<FileSlot, HubFile>>;

export const isFileSlot = (v: unknown): v is FileSlot => typeof v === "string" && (FILE_SLOTS as readonly string[]).includes(v);

/** 只收 Vercel Blob 的網址 —— 下載那條路會替同事去抓這個網址，不能讓它變成任意網址的代抓器 */
export const isBlobUrl = (u: unknown): u is string =>
  typeof u === "string" && /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/[^\s]+$/i.test(u);

export function parseFiles(raw: string | null | undefined): HubFiles {
  if (!raw) return {};
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!o || typeof o !== "object") return {};
  const out: HubFiles = {};
  for (const slot of FILE_SLOTS) {
    const f = (o as Record<string, Partial<HubFile> | undefined>)[slot];
    if (!f || !isBlobUrl(f.zipUrl) || !isBlobUrl(f.manualUrl)) continue;
    if (typeof f.version !== "string" || typeof f.zipName !== "string") continue;
    out[slot] = { version: f.version, zipUrl: f.zipUrl, zipName: f.zipName, manualUrl: f.manualUrl, at: typeof f.at === "string" ? f.at : "" };
  }
  return out;
}
