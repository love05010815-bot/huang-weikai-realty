/**
 * 行情試算 →「請瑋凱本人看一次」：資料庫那一半（表 estimate_request）
 *
 * 一筆 ＝ 屋主在 /estimate 結果底下按了一次送出。存：編號、他填的稱呼／電話／社區、
 * 當時的試算條件與站上給他看的數字、之後在官方 LINE 綁到的 userId。
 * 同時在「開發追蹤」（dev_lead）開一張卡 —— 那是瑋凱每天在看的地方，不另外做一頁後台。
 *
 * 🔴 這張表有屋主的稱呼與電話，個資只在資料庫（repo 是公開的）。
 * 🔴 測試只准刪自己建的那幾筆 id，不准整表清（見 learning_destructive_db_cleanup）。
 *
 * 跟專案其他表一樣：raw SQL、CREATE TABLE IF NOT EXISTS、不進 prisma/schema.prisma。
 * 純函式（驗證、通知文字）在 estimate-request-text.ts，客戶端元件只能 import 那一支。
 */
import { randomInt, randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { createLead, ensureDevLeadTables } from "@/lib/dev-leads";
import {
  REQUEST_CODE_PREFIX,
  cutText,
  leadAddress,
  leadNote,
  type RequestContact,
  type RequestSnapshot,
  type RequestSummary,
} from "@/lib/estimate-request-text";
import type { EstimateInput, EstimateType } from "@/lib/lvr-estimate";

/** 開發追蹤「來源」欄的字；config/dev-leads.ts 的 LEAD_SOURCES 也要有這一項，編輯表單的下拉才選得到 */
export const LEAD_SOURCE_ESTIMATE = "官網試算";

/** 去掉 0／O、1／I 這種唸電話會搞混的字 */
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function makeCode(): string {
  let s = REQUEST_CODE_PREFIX;
  for (let i = 0; i < 6; i++) s += CODE_CHARS[randomInt(CODE_CHARS.length)];
  return s;
}

let ensured = false;

export async function ensureEstimateRequestTable(): Promise<void> {
  if (ensured) return;
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS estimate_request (
      id            VARCHAR(36)  NOT NULL,
      code          VARCHAR(16)  NOT NULL,
      lead_id       VARCHAR(36)  NULL,
      name          VARCHAR(80)  NOT NULL,
      phone         VARCHAR(40)  NULL,
      place         VARCHAR(120) NULL,
      note          TEXT         NULL,
      district      VARCHAR(16)  NOT NULL,
      house_type    VARCHAR(16)  NOT NULL,
      ping          DOUBLE       NOT NULL,
      age           DOUBLE       NOT NULL,
      sample        INT          NOT NULL DEFAULT 0,
      median_wan    DOUBLE       NULL,
      low_wan       DOUBLE       NULL,
      high_wan      DOUBLE       NULL,
      line_user_id  VARCHAR(64)  NULL,
      line_name     VARCHAR(120) NULL,
      linked_at     DATETIME     NULL,
      created_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY uq_estimate_request_code (code)
    ) DEFAULT CHARSET=utf8mb4
  `);
  ensured = true;
}

export type EstimateRequest = RequestSummary & {
  id: string;
  leadId: string | null;
  lineUserId: string | null;
  lineName: string | null;
};

type Row = {
  id: string;
  code: string;
  lead_id: string | null;
  name: string;
  phone: string | null;
  place: string | null;
  note: string | null;
  district: string;
  house_type: string;
  ping: number;
  age: number;
  sample: number;
  median_wan: number | null;
  low_wan: number | null;
  high_wan: number | null;
  line_user_id: string | null;
  line_name: string | null;
};

const COLS =
  "id, code, lead_id, name, phone, place, note, district, house_type, ping, age, sample, median_wan, low_wan, high_wan, line_user_id, line_name";

const num = (v: number | null): number | null => (v === null || v === undefined ? null : Number(v));

function toRequest(r: Row): EstimateRequest {
  const median = num(r.median_wan);
  return {
    id: r.id,
    code: r.code,
    leadId: r.lead_id,
    input: { district: r.district, type: r.house_type as EstimateType, ping: Number(r.ping), age: Number(r.age) },
    contact: { name: r.name, phone: r.phone ?? "", place: r.place ?? "", note: r.note ?? "" },
    snapshot: { ok: median !== null, sample: Number(r.sample), medianWan: median, lowWan: num(r.low_wan), highWan: num(r.high_wan) },
    lineUserId: r.line_user_id,
    lineName: r.line_name,
  };
}

/**
 * 建一筆諮詢，順手在開發追蹤開一張卡。
 * 開發追蹤那一步失敗不讓整筆失敗（leadId 會是 null，通知裡會照實寫沒放進去）——
 * 屋主已經按了送出，不能因為另一張表出事就讓他看到錯誤。
 */
export async function createEstimateRequest(
  input: EstimateInput,
  contact: RequestContact,
  snapshot: RequestSnapshot,
): Promise<EstimateRequest> {
  await ensureEstimateRequestTable();
  const id = randomUUID();
  let code = "";
  for (let attempt = 0; attempt < 5 && !code; attempt++) {
    const tryCode = makeCode();
    try {
      await db.$executeRawUnsafe(
        `INSERT INTO estimate_request (id, code, name, phone, place, note, district, house_type, ping, age, sample, median_wan, low_wan, high_wan)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        tryCode,
        contact.name,
        contact.phone || null,
        contact.place || null,
        contact.note || null,
        input.district,
        input.type,
        input.ping,
        input.age,
        snapshot.sample,
        snapshot.medianWan,
        snapshot.lowWan,
        snapshot.highWan,
      );
      code = tryCode;
    } catch (e) {
      // 編號撞到（UNIQUE）就換一組再試
      if (!/duplicate/i.test(e instanceof Error ? e.message : String(e))) throw e;
    }
  }
  if (!code) throw new Error("諮詢編號產生失敗");

  const summary: RequestSummary = { code, input, contact, snapshot };
  let leadId: string | null = null;
  try {
    await ensureDevLeadTables();
    leadId = await createLead({
      address: leadAddress(summary),
      area: input.district,
      // 是屋主自己來問的，不必再找屋主
      ownerFound: true,
      source: LEAD_SOURCE_ESTIMATE,
      sourceUrl: "",
      ownerName: contact.name,
      ownerPhone: contact.phone,
      note: leadNote(summary),
    }, null); // null＝他本人的開發追蹤（官網來的諮詢都歸他）
    await db.$executeRawUnsafe(`UPDATE estimate_request SET lead_id = ? WHERE id = ?`, leadId, id);
  } catch (e) {
    console.error(`[estimate-request] ${code} 放進開發追蹤失敗:`, e);
  }

  return { ...summary, id, leadId, lineUserId: null, lineName: null };
}

export async function getEstimateRequestByCode(code: string): Promise<EstimateRequest | null> {
  await ensureEstimateRequestTable();
  const rows = await db.$queryRawUnsafe<Row[]>(
    `SELECT ${COLS} FROM estimate_request WHERE code = ? LIMIT 1`,
    code.toUpperCase(),
  );
  return rows[0] ? toRequest(rows[0]) : null;
}

/**
 * 屋主在官方 LINE 送出編號 → 記下是哪一支 LINE，並在開發追蹤那張卡的描述補一行。
 * 回傳 firstLink：同一支 LINE 重送同一個編號不算第一次（不要重複通知瑋凱、不要重複補那一行）。
 */
export async function linkEstimateRequest(
  req: EstimateRequest,
  lineUserId: string,
  lineName: string | null,
): Promise<{ firstLink: boolean }> {
  const firstLink = req.lineUserId !== lineUserId;
  if (!firstLink) return { firstLink };
  await db.$executeRawUnsafe(
    `UPDATE estimate_request SET line_user_id = ?, line_name = ?, linked_at = NOW() WHERE id = ?`,
    lineUserId,
    lineName ? cutText(lineName, 120) : null,
    req.id,
  );
  if (req.leadId) {
    try {
      await db.$executeRawUnsafe(
        `UPDATE dev_lead SET note = CONCAT(IFNULL(note, ''), ?) WHERE id = ?`,
        `\n已加官方 LINE：${lineName || "（沒有顯示名稱）"}，到官方帳號聊天室找他`,
        req.leadId,
      );
    } catch (e) {
      console.error(`[estimate-request] ${req.code} 補開發追蹤描述失敗:`, e);
    }
  }
  return { firstLink };
}
