/**
 * 🏠 屋主自售開發（/admin/fsbo）—— 資料層
 *
 * 一張表 `fsbo_listing`，一筆＝591 上一個屋主自售的物件。raw SQL、CREATE TABLE IF NOT EXISTS、
 * 不進 prisma/schema.prisma（跟 dev_lead 同一套）。
 *
 * ## 資料怎麼進來
 * 只有「人把 591 列表整頁複製、貼進後台」這一條路（lib/fsbo-text.ts 解析）。
 * 🔴 這個檔與任何排程都**不准**拿網址去抓 591（條款禁止、每筆求償 3,000 元）。
 *
 * ## 認領（「我聯繫了」）是一條 SQL 搶的
 * `UPDATE … WHERE id = ? AND status = 'open'`，看影響幾列：1＝搶到、0＝別人先了。
 * 之後開放給同事時，兩個人同時按也只會有一個人成功，不用另外加鎖。
 *
 * ## 不做硬刪除
 * 不要的物件改狀態（已下架／其實是仲介），留著才擋得住「明天貼上又被當成新的」。
 *
 * ⚠️ 連線池只有 3 條（見 lib/db.ts），查詢一律循序。
 */
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { detectArea } from "@/lib/dev-leads-text";
import { LEAD_AREAS } from "@/config/dev-leads";
import { FSBO_STATUS, cut, extractPhone, parse591Image, stripPhones, type FsboParsed, type FsboStatus } from "@/lib/fsbo-text";

/**
 * claimed_by 存的是「誰」：本人＝"owner"（後台與本人的同事版連結都算同一個人）、同事＝"c:<match_colleague.id>"。
 * 2026-12-17 第一版存的是後台登入的 email，ensureFsboTables 會把那些改成 "owner"。
 */
export const FSBO_OWNER = "owner";
export const fsboColleagueId = (colleagueId: string): string => `c:${colleagueId}`;

export type FsboRecord = {
  id: string;
  sourceKey: string;
  url: string;
  title: string;
  /** 海線八區／其他；認不出來是空字串 */
  area: string;
  priceWan: number | null;
  ping: number | null;
  summary: string;
  /** 591 圖床上的照片網址；沒有是空字串 */
  imageUrl: string;
  ownerPhone: string | null;
  note: string | null;
  status: FsboStatus;
  claimedBy: string | null;
  claimedName: string | null;
  claimedAt: Date | null;
  /** YYYY-MM-DD（台北），第一次被貼進來那天 */
  firstSeenDay: string;
  /** YYYY-MM-DD（台北），最近一次出現在貼上的列表裡 */
  lastSeenDay: string;
};

/** 一次貼上最多收幾筆 —— 591 一頁 30 筆，貼好幾頁也夠；再多就是貼錯東西了 */
export const FSBO_IMPORT_MAX = 300;

let ensured = false;

export async function ensureFsboTables(): Promise<void> {
  if (ensured) return;
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS fsbo_listing (
      id             VARCHAR(36)  NOT NULL,
      source_key     VARCHAR(40)  NOT NULL,
      url            VARCHAR(500) NOT NULL,
      title          VARCHAR(255) NOT NULL DEFAULT '',
      area           VARCHAR(20)  NOT NULL DEFAULT '',
      price_wan      DOUBLE       NULL,
      ping           DOUBLE       NULL,
      summary        TEXT         NULL,
      owner_phone    VARCHAR(40)  NULL,
      note           TEXT         NULL,
      status         VARCHAR(16)  NOT NULL DEFAULT 'open',
      claimed_by     VARCHAR(160) NULL,
      claimed_name   VARCHAR(80)  NULL,
      claimed_at     DATETIME(3)  NULL,
      first_seen_day CHAR(10)     NOT NULL,
      last_seen_day  CHAR(10)     NOT NULL,
      created_at     DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at     DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY uq_fsbo_source_key (source_key),
      KEY idx_fsbo_status (status, first_seen_day)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  // 2026-12-17 同事版：卡片要有照片。CREATE TABLE IF NOT EXISTS 不會替既有的表補欄位，先查再 ALTER。
  const hasImage = await db.$queryRawUnsafe<unknown[]>(`SHOW COLUMNS FROM fsbo_listing LIKE 'image_url'`);
  if (hasImage.length === 0) {
    await db.$executeRawUnsafe(`ALTER TABLE fsbo_listing ADD COLUMN image_url VARCHAR(500) NULL AFTER summary`);
  }
  // 第一版把後台登入的 email 存進 claimed_by；同事版起本人一律是 "owner"（後台只有他一個人，改了不會認錯人）
  await db.$executeRawUnsafe(`UPDATE fsbo_listing SET claimed_by = ? WHERE claimed_by LIKE '%@%'`, FSBO_OWNER);
  ensured = true;
}

type Row = {
  id: string;
  source_key: string;
  url: string;
  title: string | null;
  area: string | null;
  price_wan: number | null;
  ping: number | null;
  summary: string | null;
  image_url: string | null;
  owner_phone: string | null;
  note: string | null;
  status: string | null;
  claimed_by: string | null;
  claimed_name: string | null;
  claimed_at: Date | null;
  first_seen_day: string;
  last_seen_day: string;
};

function toStatus(raw: string | null): FsboStatus {
  return (FSBO_STATUS as readonly string[]).includes(raw ?? "") ? (raw as FsboStatus) : "open";
}

const num = (v: unknown): number | null => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));

function toRecord(r: Row): FsboRecord {
  return {
    id: r.id,
    sourceKey: r.source_key,
    url: r.url,
    title: r.title ?? "",
    area: r.area ?? "",
    priceWan: num(r.price_wan),
    ping: num(r.ping),
    summary: r.summary ?? "",
    imageUrl: r.image_url ?? "",
    ownerPhone: r.owner_phone?.trim() ? r.owner_phone.trim() : null,
    note: r.note?.trim() ? r.note : null,
    status: toStatus(r.status),
    claimedBy: r.claimed_by,
    claimedName: r.claimed_name,
    claimedAt: r.claimed_at,
    firstSeenDay: r.first_seen_day,
    lastSeenDay: r.last_seen_day,
  };
}

export async function listFsbo(): Promise<FsboRecord[]> {
  await ensureFsboTables();
  const rows = await db.$queryRawUnsafe<Row[]>(
    `SELECT id, source_key, url, title, area, price_wan, ping, summary, image_url, owner_phone, note, status,
            claimed_by, claimed_name, claimed_at, first_seen_day, last_seen_day
       FROM fsbo_listing
      ORDER BY first_seen_day DESC, created_at DESC`,
  );
  return rows.map(toRecord);
}

/** 貼上的清單在進資料庫前再驗一次 —— server action 可以被直接 POST，不能信客戶端解析的結果 */
export function sanitizeImport(items: unknown): FsboParsed[] {
  if (!Array.isArray(items)) return [];
  const out = new Map<string, FsboParsed>();
  for (const it of items.slice(0, FSBO_IMPORT_MAX)) {
    const o = (it ?? {}) as Record<string, unknown>;
    const key = String(o.key ?? "");
    const url = String(o.url ?? "");
    const m = key.match(/^591:(\d{6,10})$/);
    if (!m) continue;
    let host = "";
    try {
      host = new URL(url).hostname.toLowerCase();
    } catch {
      continue;
    }
    if (!/^https:\/\//.test(url) || !(host === "591.com.tw" || host.endsWith(".591.com.tw")) || !url.includes(m[1])) continue;
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v < 1e7 ? v : null);
    out.set(key, {
      key,
      url: url.slice(0, 500),
      title: cut(stripPhones(String(o.title ?? "")), 120),
      priceWan: n(o.priceWan),
      ping: n(o.ping),
      summary: cut(stripPhones(String(o.summary ?? "")), 500),
      image: parse591Image(String(o.image ?? "")),
    });
  }
  return [...out.values()];
}

export type ImportResult = { added: number; seen: number };

/**
 * 貼上的清單寫進資料庫：沒看過的新增（status=open），看過的只更新 last_seen_day 與開價。
 * 🔴 看過的那幾筆**不動 status／電話／備註／認領人** —— 已經有人在聯繫的物件，不會因為又貼一次就跳回「還沒人聯繫」。
 */
export async function importFsbo(items: FsboParsed[], day: string): Promise<ImportResult> {
  await ensureFsboTables();
  if (items.length === 0) return { added: 0, seen: 0 };

  const keys = items.map((i) => i.key);
  const existing = await db.$queryRawUnsafe<{ source_key: string }[]>(
    `SELECT source_key FROM fsbo_listing WHERE source_key IN (${keys.map(() => "?").join(",")})`,
    ...keys,
  );
  const known = new Set(existing.map((r) => r.source_key));

  let added = 0;
  let seen = 0;
  for (const it of items) {
    if (known.has(it.key)) {
      await db.$executeRawUnsafe(
        `UPDATE fsbo_listing SET last_seen_day = ?, price_wan = COALESCE(?, price_wan), image_url = COALESCE(?, image_url) WHERE source_key = ?`,
        day,
        it.priceWan,
        it.image || null,
        it.key,
      );
      seen += 1;
      continue;
    }
    const area = detectArea(`${it.title} ${it.summary}`) ?? "";
    // 兩個人同時貼同一頁：UNIQUE 擋住第二筆，INSERT IGNORE 讓它安靜地變成「看過」
    const n = await db.$executeRawUnsafe(
      `INSERT IGNORE INTO fsbo_listing (id, source_key, url, title, area, price_wan, ping, summary, image_url, status, first_seen_day, last_seen_day)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
      randomUUID(),
      it.key,
      it.url,
      it.title,
      area,
      it.priceWan,
      it.ping,
      it.summary,
      it.image || null,
      day,
      day,
    );
    if (Number(n) > 0) added += 1;
    else seen += 1;
  }
  return { added, seen };
}

/** 「我聯繫了」：只有還是 open 的才搶得到。回 false＝已經有人在聯繫（或物件不存在） */
export async function claimFsbo(id: string, who: string, name: string): Promise<boolean> {
  await ensureFsboTables();
  const n = await db.$executeRawUnsafe(
    `UPDATE fsbo_listing SET status = 'contacting', claimed_by = ?, claimed_name = ?, claimed_at = CURRENT_TIMESTAMP(3)
      WHERE id = ? AND status = 'open'`,
    who,
    cut(name, 80),
    id,
  );
  return Number(n) > 0;
}

/*
 * 下面四個動作都有一個選填的 `onlyBy`：
 *   不傳 ＝ 後台（本人）—— 誰認領的都能改，同事按錯他要能救。
 *   有傳 ＝ 同事版連結 —— **只能動自己認領的那幾件**，條件直接寫進 WHERE，回 false＝不是你的。
 */

/** 「放回未聯繫」：清掉認領人，回到 open。電話與備註留著（下一個人用得到） */
export async function releaseFsbo(id: string, onlyBy?: string): Promise<boolean> {
  await ensureFsboTables();
  const n = await db.$executeRawUnsafe(
    `UPDATE fsbo_listing SET status = 'open', claimed_by = NULL, claimed_name = NULL, claimed_at = NULL
      WHERE id = ? AND status <> 'open' AND (? IS NULL OR claimed_by = ?)`,
    id,
    onlyBy ?? null,
    onlyBy ?? null,
  );
  return Number(n) > 0;
}

/** 改結果（聯繫中／已簽委託／婉拒／其實是仲介／已下架）。只對「已經有人認領」的物件有效 */
export async function setFsboResult(id: string, status: FsboStatus, onlyBy?: string): Promise<boolean> {
  await ensureFsboTables();
  if (status === "open") return false;
  const n = await db.$executeRawUnsafe(
    `UPDATE fsbo_listing SET status = ? WHERE id = ? AND status <> 'open' AND (? IS NULL OR claimed_by = ?)`,
    status,
    id,
    onlyBy ?? null,
    onlyBy ?? null,
  );
  // 狀態沒變時影響 0 列（MySQL 只算真的改到的），所以再確認一次「這件是不是他的」
  if (Number(n) > 0) return true;
  const rows = await db.$queryRawUnsafe<{ id: string }[]>(
    `SELECT id FROM fsbo_listing WHERE id = ? AND status = ? AND (? IS NULL OR claimed_by = ?) LIMIT 1`,
    id,
    status,
    onlyBy ?? null,
    onlyBy ?? null,
  );
  return rows.length > 0;
}

/** 這一件是不是這個人認領的（同事版存電話／備註前先問） */
export async function isFsboClaimedBy(id: string, who: string): Promise<boolean> {
  await ensureFsboTables();
  const rows = await db.$queryRawUnsafe<{ id: string }[]>(
    `SELECT id FROM fsbo_listing WHERE id = ? AND status <> 'open' AND claimed_by = ? LIMIT 1`,
    id,
    who,
  );
  return rows.length > 0;
}

/**
 * 還沒人聯繫的物件直接標「其實是仲介／已下架」—— 不用先認領再改。
 * 記下是誰標的，之後開放同事時查得到。
 */
export async function dismissFsbo(id: string, status: "agent" | "gone", who: string, name: string): Promise<boolean> {
  await ensureFsboTables();
  const n = await db.$executeRawUnsafe(
    `UPDATE fsbo_listing SET status = ?, claimed_by = ?, claimed_name = ?, claimed_at = CURRENT_TIMESTAMP(3)
      WHERE id = ? AND status = 'open'`,
    status,
    who,
    cut(name, 80),
    id,
  );
  return Number(n) > 0;
}

/** 存電話：貼什麼進來都先撈出號碼；撈不到回 null（不存垃圾）。傳空字串＝清掉 */
export async function setFsboPhone(id: string, raw: string): Promise<string | null> {
  await ensureFsboTables();
  if (!raw.trim()) {
    await db.$executeRawUnsafe(`UPDATE fsbo_listing SET owner_phone = NULL WHERE id = ?`, id);
    return "";
  }
  const phone = extractPhone(raw);
  if (!phone) return null;
  await db.$executeRawUnsafe(`UPDATE fsbo_listing SET owner_phone = ? WHERE id = ?`, phone, id);
  return phone;
}

export async function setFsboNote(id: string, note: string): Promise<void> {
  await ensureFsboTables();
  const v = cut(note.trim(), 2000);
  await db.$executeRawUnsafe(`UPDATE fsbo_listing SET note = ? WHERE id = ?`, v || null, id);
}

// ---------------------------------------------------------------- 補物件資訊（2026-12-17 他第一次真的貼之後要的）

export type FsboInfoInput = {
  title: string;
  area: string;
  priceWan: string;
  ping: string;
  summary: string;
  imageUrl: string;
};

export type FsboInfo = { title: string; area: string; priceWan: number | null; ping: number | null; summary: string; imageUrl: string };

function numOrNull(raw: string, label: string, max: number): { ok: true; value: number | null } | { ok: false; error: string } {
  const t = String(raw ?? "").replace(/[,，\s萬坪]/g, "");
  if (!t) return { ok: true, value: null };
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0 || n >= max) return { ok: false, error: `${label}要填數字` };
  return { ok: true, value: n };
}

/** 後台手動補的物件資訊：驗過才進資料庫。標題與說明裡的電話會被拿掉（電話有自己的欄位，那兩欄同事沒認領也看得到） */
export function validateFsboInfo(input: FsboInfoInput): { ok: true; value: FsboInfo } | { ok: false; error: string } {
  const area = String(input?.area ?? "").trim();
  if (area && !(LEAD_AREAS as readonly string[]).includes(area)) return { ok: false, error: "不認得的區域" };
  const price = numOrNull(input?.priceWan, "開價", 1e7);
  if (!price.ok) return price;
  const ping = numOrNull(input?.ping, "坪數", 1e5);
  if (!ping.ok) return ping;
  const rawImage = String(input?.imageUrl ?? "").trim();
  const imageUrl = rawImage ? parse591Image(rawImage) : "";
  if (rawImage && !imageUrl) return { ok: false, error: "照片網址要是 591 的圖片網址（在 591 的照片上按右鍵 →「複製圖片位址」）" };
  return {
    ok: true,
    value: {
      title: cut(stripPhones(String(input?.title ?? "")), 120),
      area,
      priceWan: price.value,
      ping: ping.value,
      summary: cut(stripPhones(String(input?.summary ?? "").replace(/\s*\n+\s*/g, " ｜ ")), 500),
      imageUrl,
    },
  };
}

export async function updateFsboInfo(id: string, info: FsboInfo): Promise<void> {
  await ensureFsboTables();
  await db.$executeRawUnsafe(
    `UPDATE fsbo_listing SET title = ?, area = ?, price_wan = ?, ping = ?, summary = ?, image_url = ? WHERE id = ?`,
    info.title,
    info.area,
    info.priceWan,
    info.ping,
    info.summary,
    info.imageUrl || null,
    id,
  );
}

/**
 * 他貼的是「單一物件頁」整頁（不是列表）：有就把讀到的欄位補上去、沒有就新增一筆。
 * 🔴 只補「這次有讀到」的欄位 —— 讀不到的不會把原本手動填好的洗成空白；狀態／認領人／備註一樣不動；
 *    電話只在原本沒有的時候才填（認領的人可能已經改成屋主的直撥號碼）。
 */
export async function upsertFsboDetail(item: FsboParsed, phone: string, day: string): Promise<"added" | "updated"> {
  await ensureFsboTables();
  const area = detectArea(`${item.title} ${item.summary}`) ?? "";
  const n = await db.$executeRawUnsafe(
    `INSERT IGNORE INTO fsbo_listing (id, source_key, url, title, area, price_wan, ping, summary, image_url, owner_phone, status, first_seen_day, last_seen_day)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
    randomUUID(),
    item.key,
    item.url,
    item.title,
    area,
    item.priceWan,
    item.ping,
    item.summary,
    item.image || null,
    phone || null,
    day,
    day,
  );
  if (Number(n) > 0) return "added";
  await db.$executeRawUnsafe(
    `UPDATE fsbo_listing
        SET last_seen_day = ?,
            title = CASE WHEN ? <> '' THEN ? ELSE title END,
            summary = CASE WHEN ? <> '' THEN ? ELSE summary END,
            area = CASE WHEN ? <> '' THEN ? ELSE area END,
            price_wan = COALESCE(?, price_wan),
            ping = COALESCE(?, ping),
            image_url = COALESCE(?, image_url),
            owner_phone = COALESCE(owner_phone, ?)
      WHERE source_key = ?`,
    day,
    item.title,
    item.title,
    item.summary,
    item.summary,
    area,
    area,
    item.priceWan,
    item.ping,
    item.image || null,
    phone || null,
    item.key,
  );
  return "updated";
}
