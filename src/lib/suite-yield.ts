/**
 * 套房投報率試算（/admin/yield）的純邏輯 —— 沒有 React、沒有 DOM，客戶端與檢查腳本共用。
 *
 * 用途：他接到隔成套房的透天，要給買方一張「每間租金＋開價 → 投報率」的表。
 *
 * 算法（只有這一條，紙上也把算式印出來）：
 *   投報率 ＝ 每月租金合計 × 12 ÷ 開價
 *
 * 規則：
 *  - 租金單位「元／月」、開價單位「萬」。
 *  - **雜支不進算式**：他說備註是拿來「註記雜支費用明細」的，所以這裡算的是沒扣任何支出的毛投報率，
 *    紙上的小字也照實寫「未扣除」。要改成扣掉雜支的淨投報率，得先問他雜支怎麼算（月／年、哪幾項）。
 *  - 租金空白的房間（空房）算 0，但仍列在表上、也算進「共幾間」。
 *  - 金額打了卻看不懂（例如「八千」）→ 不猜，那一間當 0 並回報是哪一間，畫面在那一列標出來。
 *  - 開價沒填或 0 → 投報率是 null（畫面印「—」），不印 0% 也不印 Infinity。
 *
 * 改完跑 `npm run check:yield`。
 */

export type YieldRoom = { id: string; name: string; rent: string; note: string };

export type YieldSheet = {
  id: string;
  /** 案名（印在紙上，也是 PDF 檔名） */
  name: string;
  address: string;
  /** 開價，單位萬，使用者打的原字串 */
  price: string;
  rooms: YieldRoom[];
  /** 整張表的備註（雜支費用明細） */
  note: string;
  /** 製表日期，印在紙上，可以自己改 */
  date: string;
  updatedAt: number;
};

export type YieldStore = { sheets: YieldSheet[]; currentId: string };

export const MAX_SHEETS = 200;
export const MAX_ROOMS = 60;

let seq = 0;
export function newId(prefix: string): string {
  seq += 1;
  return `${prefix}${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * 把使用者打的金額變成數字。吃千分位、全形數字、尾巴的「元」「萬」；
 * 空白回 `{ value: 0, blank: true }`；看不懂回 `{ value: null }`（不猜）。
 */
export function parseAmount(raw: string): { value: number | null; blank: boolean } {
  const s = raw
    .replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))
    .replace(/．/g, ".")
    .replace(/[,，\s]/g, "")
    .replace(/[元萬]$/, "");
  if (s === "") return { value: 0, blank: true };
  if (!/^\d+(\.\d+)?$/.test(s)) return { value: null, blank: false };
  return { value: Number(s), blank: false };
}

export type YieldResult = {
  roomCount: number;
  /** 有填租金（且大於 0）的間數 */
  rentedCount: number;
  monthly: number;
  annual: number;
  /** 開價（萬）；沒填或看不懂是 null */
  priceWan: number | null;
  /** 投報率（％）；算不出來是 null */
  yieldPct: number | null;
  /** 租金看不懂的房間 id */
  badRentIds: string[];
  /** 開價打了但看不懂 */
  badPrice: boolean;
};

export function calcYield(sheet: Pick<YieldSheet, "rooms" | "price">): YieldResult {
  let monthly = 0;
  let rentedCount = 0;
  const badRentIds: string[] = [];
  for (const r of sheet.rooms) {
    const { value } = parseAmount(r.rent);
    if (value == null) {
      badRentIds.push(r.id);
      continue;
    }
    if (value > 0) rentedCount += 1;
    monthly += value;
  }
  const annual = monthly * 12;
  const p = parseAmount(sheet.price);
  const priceWan = p.value != null && p.value > 0 ? p.value : null;
  const yieldPct = priceWan != null && monthly > 0 ? (annual / (priceWan * 10000)) * 100 : null;
  return {
    roomCount: sheet.rooms.length,
    rentedCount,
    monthly,
    annual,
    priceWan,
    yieldPct,
    badRentIds,
    badPrice: p.value == null,
  };
}

/** 12345.6 → "12,346"（四捨五入到整數） */
export function fmtInt(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}
/** 開價（萬）：整數不帶小數、有小數最多留兩位。1980 → "1,980"、1688.5 → "1,688.5" */
export function fmtWan(n: number): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}
/** 元 → 「約 X 萬」用的數字，留一位小數：1,056,000 → "105.6" */
export function fmtYuanAsWan(n: number): string {
  return (n / 10000).toLocaleString("en-US", { maximumFractionDigits: 1 });
}
/** 投報率固定兩位小數：5.3333 → "5.33" */
export function fmtPct(n: number): string {
  return n.toFixed(2);
}

/** 民國年日期字串：2026-12-08 → "115 年 12 月 8 日" */
export function rocDate(d: Date): string {
  return `${d.getFullYear() - 1911} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

export function emptyRoom(index: number): YieldRoom {
  return { id: newId("r"), name: `套房 ${index + 1}`, rent: "", note: "" };
}

export function emptySheet(now: Date = new Date()): YieldSheet {
  return {
    id: newId("s"),
    name: "",
    address: "",
    price: "",
    rooms: [0, 1, 2, 3, 4].map(emptyRoom),
    note: "",
    date: rocDate(now),
    updatedAt: now.getTime(),
  };
}

/** 複製一張（同一棟換個開價再算一次用）：新 id、案名加「（複製）」。 */
export function cloneSheet(src: YieldSheet, now: Date = new Date()): YieldSheet {
  return {
    ...src,
    id: newId("s"),
    name: src.name ? `${src.name}（複製）` : "",
    rooms: src.rooms.map((r) => ({ ...r, id: newId("r") })),
    updatedAt: now.getTime(),
  };
}

/** localStorage 讀回來的東西不能信：欄位缺了、型別不對一律補回預設，不讓畫面炸掉。 */
export function reviveStore(raw: unknown, now: Date = new Date()): YieldStore {
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const sheets: YieldSheet[] = [];
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if (Array.isArray(o.sheets)) {
    const seen = new Set<string>();
    for (const item of o.sheets.slice(0, MAX_SHEETS)) {
      if (!item || typeof item !== "object") continue;
      const s = item as Record<string, unknown>;
      let id = str(s.id) || newId("s");
      if (seen.has(id)) id = newId("s");
      seen.add(id);
      const rooms: YieldRoom[] = Array.isArray(s.rooms)
        ? s.rooms
            .slice(0, MAX_ROOMS)
            .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
            .map((r) => ({ id: str(r.id) || newId("r"), name: str(r.name), rent: str(r.rent), note: str(r.note) }))
        : [];
      sheets.push({
        id,
        name: str(s.name),
        address: str(s.address),
        price: str(s.price),
        rooms,
        note: str(s.note),
        date: str(s.date),
        updatedAt: typeof s.updatedAt === "number" && Number.isFinite(s.updatedAt) ? s.updatedAt : now.getTime(),
      });
    }
  }
  if (sheets.length === 0) sheets.push(emptySheet(now));
  const currentId = sheets.some((s) => s.id === o.currentId) ? (o.currentId as string) : sheets[0].id;
  return { sheets, currentId };
}
