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
 *  - **淨投報率 ＝（每年租金收入 − 每年雜支合計）÷ 開價**（2026-12-08 他點頭加的）。
 *    雜支一項一列：名稱、金額（元）、週期（每間／每月／每年）；每月的 × 12 換成每年。
 *    **「每間」＝每間套房每月這麼多**（他 2026-12-08 要求加的，例：每間網路 200）→ 金額 × 間數 × 12。
 *    間數＝表上列出來的房間數（含空房，跟紙上「共 N 間」同一個數字），不是有租金的間數。
 *    **只扣有列金額的那幾項**；一項都沒列 → 淨投報率是 null、紙上不印那一列（不印成跟毛投報率一樣的數字）。
 *    文字備註照舊只印不算。雜支金額看不懂同樣不猜、當 0 並回報是哪一項。
 *  - 租金空白的房間（空房）算 0，但仍列在表上、也算進「共幾間」。
 *  - 金額打了卻看不懂（例如「八千」）→ 不猜，那一間當 0 並回報是哪一間，畫面在那一列標出來。
 *  - 開價沒填或 0 → 投報率是 null（畫面印「—」），不印 0% 也不印 Infinity。
 *
 * 改完跑 `npm run check:yield`。
 */

export type YieldRoom = { id: string; name: string; rent: string; note: string };

export type YieldExpense = { id: string; name: string; amount: string; per: "room" | "month" | "year" };

/** 照片：這裡只記 id 與說明文字，圖檔本身在瀏覽器的 IndexedDB（見 app/admin/yield/photoStore.ts） */
export type YieldPhoto = { id: string; caption: string };

export type YieldSheet = {
  id: string;
  /** 案名（印在紙上，也是 PDF 檔名） */
  name: string;
  address: string;
  /** 開價，單位萬，使用者打的原字串 */
  price: string;
  rooms: YieldRoom[];
  /** 雜支：有列金額的會從淨投報率扣掉 */
  expenses: YieldExpense[];
  /** 房屋照片，印在第二頁 */
  photos: YieldPhoto[];
  /** 整張表的文字備註（只印不算） */
  note: string;
  /** 製表日期，印在紙上，可以自己改 */
  date: string;
  updatedAt: number;
};

export type YieldStore = { sheets: YieldSheet[]; currentId: string };

export const MAX_SHEETS = 200;
export const MAX_ROOMS = 60;
export const MAX_EXPENSES = 30;
/** 照片最多 6 張：第二頁 2 欄 × 3 列剛好一張 A4 */
export const MAX_PHOTOS = 6;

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
  /** 每年雜支合計（元）；每月的已 × 12 */
  expenseAnnual: number;
  /** 有金額（大於 0）的雜支項數 */
  expenseCount: number;
  /** 每年租金收入 − 每年雜支 */
  netAnnual: number;
  /** 淨投報率（％）；沒列任何雜支金額、或毛投報率算不出來時是 null */
  netYieldPct: number | null;
  /** 金額看不懂的雜支 id */
  badExpenseIds: string[];
};

/** 一項雜支換成每年多少元；空白是 0、看不懂是 null。 */
export function expenseAnnualOf(e: Pick<YieldExpense, "amount" | "per">, roomCount: number): number | null {
  const { value } = parseAmount(e.amount);
  if (value == null) return null;
  if (e.per === "room") return value * roomCount * 12;
  return e.per === "month" ? value * 12 : value;
}

/**
 * 一項雜支換算成三個數字給紙上印（他 2026-12-08 指定「紙上要同時出現每間費用、每月費用、每年費用」）：
 * 每間＝每月 ÷ 間數（每間套房每月分攤多少）、每月＝每年 ÷ 12、每年。
 * 金額空白或看不懂回 null（那一列三格都留白）；間數是 0 時每間是 null。
 */
export function expenseBreakdown(
  e: Pick<YieldExpense, "amount" | "per">,
  roomCount: number,
): { perRoom: number | null; monthly: number; annual: number } | null {
  if (parseAmount(e.amount).blank) return null;
  const annual = expenseAnnualOf(e, roomCount);
  if (annual == null) return null;
  const monthly = annual / 12;
  return { perRoom: roomCount > 0 ? monthly / roomCount : null, monthly, annual };
}

/** 會列在紙上的房間：名稱、租金、備註只要有一樣有字。紙上的「共 N 間」與「每間」雜支都用這個數。 */
export function listedRooms(rooms: YieldRoom[]): YieldRoom[] {
  return rooms.filter((r) => r.name.trim() !== "" || r.rent.trim() !== "" || r.note.trim() !== "");
}

export const PER_LABEL: Record<YieldExpense["per"], string> = { room: "每間／月", month: "每月", year: "每年" };

export function calcYield(sheet: Pick<YieldSheet, "rooms" | "price"> & { expenses?: YieldExpense[] }): YieldResult {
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
  const roomCount = listedRooms(sheet.rooms).length;
  let expenseAnnual = 0;
  let expenseCount = 0;
  const badExpenseIds: string[] = [];
  for (const e of sheet.expenses ?? []) {
    const y = expenseAnnualOf(e, roomCount);
    if (y == null) {
      badExpenseIds.push(e.id);
      continue;
    }
    if (y > 0) expenseCount += 1;
    expenseAnnual += y;
  }
  const netAnnual = annual - expenseAnnual;
  const netYieldPct = yieldPct != null && priceWan != null && expenseCount > 0 ? (netAnnual / (priceWan * 10000)) * 100 : null;
  return {
    expenseAnnual,
    expenseCount,
    netAnnual,
    netYieldPct,
    badExpenseIds,
    roomCount,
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

export function emptyExpense(): YieldExpense {
  return { id: newId("e"), name: "", amount: "", per: "month" };
}

export function emptySheet(now: Date = new Date()): YieldSheet {
  return {
    id: newId("s"),
    name: "",
    address: "",
    price: "",
    rooms: [0, 1, 2, 3, 4].map(emptyRoom),
    expenses: [],
    photos: [],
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
    expenses: src.expenses.map((e) => ({ ...e, id: newId("e") })),
    // 照片換新 id、順序不變 —— 圖檔由畫面那邊照同樣順序複製一份（兩張表各有各的，刪一張不會連到另一張）
    photos: src.photos.map((p) => ({ ...p, id: newId("p") })),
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
      // 2026-12-08 以前存的表沒有 expenses 欄位 → 補成空的
      const expenses: YieldExpense[] = Array.isArray(s.expenses)
        ? s.expenses
            .slice(0, MAX_EXPENSES)
            .filter((e): e is Record<string, unknown> => !!e && typeof e === "object")
            .map((e) => ({ id: str(e.id) || newId("e"), name: str(e.name), amount: str(e.amount), per: e.per === "year" ? "year" : e.per === "room" ? "room" : "month" }))
        : [];
      // 2026-12-09 以前存的表沒有 photos 欄位 → 補成空的；沒有 id 的照片找不到圖檔，直接丟掉
      const photos: YieldPhoto[] = Array.isArray(s.photos)
        ? s.photos
            .filter((p): p is Record<string, unknown> => !!p && typeof p === "object" && typeof p.id === "string" && p.id !== "")
            .slice(0, MAX_PHOTOS)
            .map((p) => ({ id: str(p.id), caption: str(p.caption) }))
        : [];
      sheets.push({
        id,
        name: str(s.name),
        address: str(s.address),
        price: str(s.price),
        rooms,
        expenses,
        photos,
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
