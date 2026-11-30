/**
 * 行情試算 →「請瑋凱本人看一次」的文字與驗證（純函式，客戶端元件也能 import）
 *
 * 2026-11-30 系統擁有者看完全台房仲個人站的比較後說「先做第四點」：
 * /estimate 算完就結束了，要接一步讓屋主留下稱呼 → 產生編號 → 跳官方 LINE 帶入編號。
 * 跟買方預約看屋的 BK-XXXXXX 是同一套做法（lib/match/webhook.ts），編號開頭換成 EV-。
 *
 * ⚠️ 這個檔不能 import 有 Prisma 的東西（lib/estimate-request.ts、lib/dev-leads.ts）——
 *    AskAgent.tsx 是客戶端元件。改規則跑 `npm run check:estimate-request`。
 * ⚠️ 文案不寫「估價」（估價師的執業範圍），寫「看行情」「行情諮詢」。
 */
import { estimateTypeDef, fmtWan, type EstimateInput, type EstimateResult } from "@/lib/lvr-estimate";

export const REQUEST_CODE_PREFIX = "EV-";
/** 訊息裡找編號用（買方那邊是 BK-，兩個不會互撞） */
export const REQUEST_CODE_RE = /EV-[A-Z0-9]{6}/i;
/** 屋主在官方 LINE 送出的那一句 */
export const requestConfirmText = (code: string): string => `行情諮詢 ${code}`;

export const NAME_MAX = 40;
export const PLACE_MAX = 60;
export const NOTE_MAX = 500;

/** 不會把表情符號切成一半的截字（見 learning_emoji_slice_surrogate） */
export function cutText(s: string, n: number): string {
  return Array.from(s).slice(0, n).join("");
}

export type RequestContact = {
  name: string;
  /** 只留數字與開頭的 +；沒填是空字串 */
  phone: string;
  /** 社區名稱或路段 */
  place: string;
  note: string;
};

export function validateRequestContact(raw: {
  name?: unknown;
  phone?: unknown;
  place?: unknown;
  note?: unknown;
}): { ok: true; value: RequestContact } | { ok: false; error: string } {
  const str = (v: unknown): string => (typeof v === "string" ? v : "").trim();
  const name = cutText(str(raw.name), NAME_MAX);
  if (!name) return { ok: false, error: "請填怎麼稱呼您" };

  const phoneRaw = str(raw.phone);
  const phone = phoneRaw.replace(/[^\d+]/g, "").slice(0, 20);
  // 電話是選填 —— 屋主還沒決定要不要賣，硬要電話會直接關掉頁面；但有填就要像電話
  if (phoneRaw && phone.replace(/\D/g, "").length < 8) return { ok: false, error: "電話號碼好像少了幾碼，不留也可以" };

  return {
    ok: true,
    value: { name, phone, place: cutText(str(raw.place), PLACE_MAX), note: cutText(str(raw.note), NOTE_MAX) },
  };
}

/** 「沙鹿區 住宅大樓 35 坪・屋齡 3 年」 */
export function houseLine(input: EstimateInput): string {
  const def = estimateTypeDef(input.type);
  return `${input.district} ${def.label} ${input.ping} 坪・${input.age < 1 ? "新成屋" : `屋齡 ${input.age} 年`}`;
}

export type RequestSnapshot = {
  /** 站上算得出數字嗎（樣本不足就是 false，三個金額都是 null） */
  ok: boolean;
  sample: number;
  medianWan: number | null;
  lowWan: number | null;
  highWan: number | null;
};

/** 屋主按送出當下，站上給他看的是什麼數字 —— 存起來，瑋凱回覆時才知道他看到了什麼 */
export function snapshotOf(result: EstimateResult): RequestSnapshot {
  if (!result.ok) return { ok: false, sample: result.sample, medianWan: null, lowWan: null, highWan: null };
  const s = result.stats;
  return { ok: true, sample: s.sample, medianWan: s.totalMedian, lowWan: s.totalLow, highWan: s.totalHigh };
}

export function snapshotLine(snap: RequestSnapshot): string {
  if (!snap.ok || snap.medianWan === null || snap.lowWan === null || snap.highWan === null) {
    return `樣本不足，站上沒有給數字（條件相近的成交只有 ${snap.sample} 筆）`;
  }
  return `中價位約 ${fmtWan(snap.medianWan)} 萬（最低 ${fmtWan(snap.lowWan)}～最高 ${fmtWan(snap.highWan)} 萬，比對 ${snap.sample} 筆，不含車位）`;
}

export type RequestSummary = {
  code: string;
  input: EstimateInput;
  contact: RequestContact;
  snapshot: RequestSnapshot;
};

/** 開發追蹤那張卡的「地址」：行政區＋他填的社區或路段；沒填就照實寫沒填 */
export function leadAddress(r: Pick<RequestSummary, "input" | "contact">): string {
  return r.contact.place ? `${r.input.district}${r.contact.place}` : `${r.input.district}（屋主沒填社區或路段）`;
}

/** 開發追蹤那張卡的「物件描述」 */
export function leadNote(r: RequestSummary): string {
  return [
    `官網行情試算 ${r.code}`,
    `房子：${houseLine(r.input)}`,
    `站上試算：${snapshotLine(r.snapshot)}`,
    r.contact.note ? `屋主補充：${r.contact.note}` : null,
  ]
    .filter((l): l is string => l !== null)
    .join("\n");
}

/**
 * 通知瑋凱的那一則（LINE 推播、Email、admin 群共用同一份字）。
 * 後台網址帶 openExternalBrowser=1：他都從 LINE 點，內建瀏覽器會卡在 Google 登入。
 */
export function requestNotifyText(r: RequestSummary, opts: { siteUrl: string; leadCreated: boolean }): string {
  const leads = `${opts.siteUrl}/admin/leads?area=${encodeURIComponent(r.input.district)}&openExternalBrowser=1`;
  return [
    `🏠 屋主想請你看行情 ${r.code}`,
    `房子：${houseLine(r.input)}`,
    `社區／路段：${r.contact.place || "（沒填）"}`,
    `站上試算：${snapshotLine(r.snapshot)}`,
    `稱呼：${r.contact.name}`,
    `電話：${r.contact.phone || "（沒留）"}`,
    r.contact.note ? `補充：${r.contact.note}` : null,
    "",
    r.contact.phone
      ? `💬 他到官方 LINE 送出編號後，聊天室會出現他，直接在那裡回；沒出現就打 ${r.contact.phone}。`
      : "💬 他沒留電話。要等他到官方 LINE 送出編號，聊天室出現他才聯絡得到（綁好會再通知你一次）。",
    opts.leadCreated ? `📋 已放進開發追蹤：${leads}` : "📋 沒有放進開發追蹤（寫入失敗），請自己補一筆。",
  ]
    .filter((l): l is string => l !== null)
    .join("\n");
}

/** 屋主在 LINE 送出編號後回他的那一則（reply，不計費） */
export function requestConfirmReply(r: Pick<RequestSummary, "code" | "input">, alias: string): string {
  return [
    `已收到您的行情諮詢 ${r.code} ✅`,
    houseLine(r.input),
    "",
    `${alias}會親自看過同社區、同路段的成交，再在這個聊天室回覆您。`,
    "方便的話可以直接在這裡補充：社區名稱、樓層、有沒有車位、屋況（有沒有裝潢），看得會更準。",
    "",
    "這不是委託，也不收費；您留的資料不會公開。",
  ].join("\n");
}
