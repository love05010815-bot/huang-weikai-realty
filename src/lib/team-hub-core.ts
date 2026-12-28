/**
 * 同事工具入口（/team）的純邏輯：共用授權碼怎麼比、cookie 裡放什麼、外掛檔案清單怎麼讀。
 *
 * 2026-12-28 他要的：同事的工具散在好幾條連結（買方建檔、租件排版、591、FB…），
 * 改成**一條連結＋一組全店共用的授權碼**，以後要分享新工具只要加進清單，同事不用再收新連結。
 *
 * 這個檔不碰資料庫、不碰 cookie（那些在 lib/team-hub.ts），所以 check 腳本可以直接跑：
 *   npm run check:team-hub
 *
 * 🔴 cookie 裡放的不是授權碼本身，是 HMAC(salt, 授權碼)。他換了授權碼，舊 cookie 自動全部失效
 *    （有人離職 → 換碼 → 把新碼丟到店群組，就這樣）。
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const TEAM_COOKIE = "team_hub";
/** 解鎖後記多久：半年。他換碼會提早失效。 */
export const TEAM_COOKIE_MAX_AGE = 60 * 60 * 24 * 180;

/** 自訂授權碼的長度範圍（整理過之後算） */
export const CODE_MIN = 6;
export const CODE_MAX = 32;

/**
 * 把人打的授權碼整理成比對用的樣子：去頭尾與中間的空白、全形轉半形、英文一律大寫。
 * 同事是在手機上手打的，大小寫與多打的空白不該讓他進不來。
 */
export function normalizeCode(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .toUpperCase()
    .slice(0, 64);
}

/** 他自己訂授權碼時的檢查。回錯誤訊息；沒問題回 null。 */
export function codeProblem(raw: unknown): string | null {
  const c = normalizeCode(raw);
  if (c.length < CODE_MIN) return `授權碼至少要 ${CODE_MIN} 個字`;
  if (c.length > CODE_MAX) return `授權碼最多 ${CODE_MAX} 個字`;
  if (/^(.)\1+$/.test(c)) return "不要整組都是同一個字";
  if (/[?&#=%/\\]/.test(c)) return "不要用 ? & # = % / 這些符號（會讓連結壞掉）";
  return null;
}

/** 容易看錯的字（0 O 1 I L）不用 */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** 自動產生的授權碼：TEAM-XXXX-XXXX */
export function generateCode(): string {
  const bytes = randomBytes(8);
  let s = "";
  for (let i = 0; i < 8; i += 1) s += ALPHABET[bytes[i] % ALPHABET.length];
  return `TEAM-${s.slice(0, 4)}-${s.slice(4)}`;
}

export const newSalt = (): string => randomBytes(24).toString("hex");

/** 給的碼跟存的碼一不一樣（兩邊都先整理過）。還沒設定過 → 一律不過。 */
export function codesMatch(given: unknown, expected: string | null | undefined): boolean {
  const a = Buffer.from(normalizeCode(given));
  const b = Buffer.from(normalizeCode(expected ?? ""));
  if (a.length < CODE_MIN || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** cookie 的值 */
export function tokenFor(code: string, salt: string): string {
  return createHmac("sha256", salt).update(normalizeCode(code)).digest("hex");
}

export function tokenMatches(given: unknown, code: string | null | undefined, salt: string | null | undefined): boolean {
  if (typeof given !== "string" || !code || !salt) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(tokenFor(code, salt));
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

// ---------------------------------------------------------------- 存在 appointment_config 的那兩筆

export type HubSecret = { code: string; salt: string; updatedAt: string };

export function parseSecret(raw: string | null | undefined): HubSecret | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Partial<HubSecret>;
    if (typeof o.code !== "string" || typeof o.salt !== "string") return null;
    if (normalizeCode(o.code).length < CODE_MIN || o.salt.length < 16) return null;
    return { code: o.code, salt: o.salt, updatedAt: typeof o.updatedAt === "string" ? o.updatedAt : "" };
  } catch {
    return null;
  }
}

/** 外掛的下載檔：哪一格（591／FB）放哪一版 */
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

// ---------------------------------------------------------------- 同事自己的那條連結（買方建檔／自售認領）

/**
 * 同事貼進來的可能是整條連結（https://…/intake?key=xxxx）也可能只有金鑰。拿出金鑰；看不懂回空字串。
 * 金鑰是 base64url（英數、-、_），長度 20–80（見 lib/match/intake-key.ts）。
 */
export function personalKeyFrom(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const s = raw.trim();
  const m = /[?&]key=([A-Za-z0-9_-]{20,80})(?:[&#\s]|$)/.exec(s);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{20,80}$/.test(s) ? s : "";
}
