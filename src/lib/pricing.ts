/**
 * 💰 開價速算（後台 /admin/pricing）—— 純函式
 *
 * 2026-12-01 系統擁有者：「賣方問我這間房子的成交行情多少，我輸入地址後可以知道周邊 300 公尺同類型的實價登錄，
 * 次要才是近年周邊 300 公尺其他類型的成交行情，搭配整體市場買賣及稅費計算，我要開出多少價格給他參考。
 * 我需要一個快速產出開價數字的工具，未來要存在手機桌面，客戶問我可以透過地址或社區名稱得到答案。」
 *
 * 這個檔**不碰資料庫**（客戶端元件 PricingTool.tsx 會 import）；資料端在 `pricing-data.ts`。
 * 改規則跑 `npm run check:pricing`。
 *
 * ## 資料
 *
 * 就是 /lvr 那套內政部實價登錄（`lvr_deal`，梧棲／清水／沙鹿／龍井）。實價登錄**沒有座標**，
 * 所以每一筆成交的門牌拿民政局門牌資料（垃圾車查詢那份 `public/data/garbage/geo/<區>.json`）換成座標，
 * 存在 `lvr_geo`。2026-12-01 實測成屋 9,955 筆定位到 9,830 筆（98.7%）；定不到的多半是門牌資料還沒收的新門牌，
 * 那些不會出現在「周邊」—— 寧可少列不要錯列。
 *
 * ## 三個容易算錯的地方
 *
 *   1. **車位未拆價**：有車位面積、車位價卻是 0 的成交，官方單價＝總價 ÷（含車位的）總面積，會比實際低兩三成
 *      （2026-12-01 查梧棲八德路一段同棟：拆價的 28 萬／坪、未拆價的 18 萬／坪）。這種預設不拿來算單價，
 *      清單上照列並標「車位未拆價」，他可以自己勾回來。
 *   2. 坪數一律講**不含車位**的建物坪數；總價＝單價 × 坪數 ＋ 車位價。
 *   3. 親友／法拍／持分等註記照 /estimate 的 `EXCLUDE_FLAGS` 排除（「預售轉售」「含增建」不排，理由見 lvr-estimate.ts）。
 *
 * ## 範圍怎麼放寬（SCOPES）
 *
 * 他要的是 300 公尺。先 300 公尺近 1 年，不到 MIN_COMPS 筆就拉長期間到 2 年、3 年，再不夠才放到 500、800 公尺。
 * **用了哪一階畫面上原樣講**，他也可以自己按期間／距離的鈕蓋掉。
 */
import { calcLandTax, TaxInputError } from "@/lib/land-tax";
import { distanceM, type LatLng } from "@/lib/garbage-truck";
import { chineseOrdinals, locate, longestRoadPrefix, normAddr, splitTail, type GeoFile } from "@/lib/garbage-truck";
import { PING_PER_M2, noteFlags } from "@/lib/lvr-parse";
import { EXCLUDE_FLAGS, ageAtDeal, typeOfBuilding, unitWanPerPing, type EstimateType } from "@/lib/lvr-estimate";

// ---------------------------------------------------------------- 門牌 → 座標

/** 門牌超出資料範圍幾號以內還採用（跟垃圾車查詢同一條：超過就不定位） */
export const MAX_DOOR_GAP = 20;

export type DealGeo = { lat: number; lng: number; door: string };

/**
 * 實價登錄的門牌（「臺中市梧棲區八德路一段６８號二十二樓之１０」）→ 座標＋門牌鍵。
 * 門牌鍵＝「區|路|巷弄|號」，同一個鍵＝同一個門牌（同一棟的不同樓層）。定不到回 null。
 */
export function geocodeDeal(file: GeoFile, district: string, address: string): DealGeo | null {
  let a = normAddr(address).replace(/^台中[市縣]/, "");
  if (a.startsWith(district)) a = a.slice(district.length);
  a = chineseOrdinals(a);
  const road = longestRoadPrefix(a, Object.keys(file.roads));
  if (!road) return null;
  const { lane, no } = splitTail(file.roads[road], a.slice(road.length));
  if (no == null) return null;
  const at = locate(file, road, lane, no);
  if (!at) return null;
  if (at.how === "near" && at.gap > MAX_DOOR_GAP) return null;
  return { lat: Math.round(at.lat * 1e6) / 1e6, lng: Math.round(at.lng * 1e6) / 1e6, door: doorKey(district, road, lane, no) };
}

export function doorKey(district: string, road: string, lane: string, no: number): string {
  return `${district}|${road}|${lane}|${no}`;
}

// ---------------------------------------------------------------- 一筆成交

export const PRICING_TYPES: readonly { key: EstimateType; label: string }[] = [
  { key: "apt", label: "住宅大樓" },
  { key: "mid", label: "華廈" },
  { key: "walkup", label: "公寓" },
  { key: "house", label: "透天" },
];

export function typeLabel(t: EstimateType | "presale" | null): string {
  if (t === "presale") return "預售屋";
  return PRICING_TYPES.find((x) => x.key === t)?.label ?? "其他";
}

/** 資料端撈出來的一列（成屋） */
export type NearRow = {
  id: string;
  address: string;
  dealDate: string;
  builtYm: string | null;
  floor: string;
  totalFloors: string;
  buildingType: string;
  buildingAreaM2: number;
  parkingAreaM2: number;
  landAreaM2: number;
  rooms: number;
  halls: number;
  baths: number;
  totalPrice: number;
  unitPriceM2: number | null;
  parkingType: string;
  parkingPrice: number;
  note: string;
  lat: number;
  lng: number;
  door: string;
};

export const FLAG_PARKING_BUNDLED = "車位未拆價";

/** 畫面與計算用的一筆 */
export type NearDeal = {
  id: string;
  /** 去掉「臺中市」的門牌 */
  address: string;
  dealDate: string;
  type: EstimateType | "presale" | null;
  /** 不含車位的建物坪數 */
  ping: number;
  /** 土地坪數（透天要看） */
  landPing: number;
  /** 成交當時屋齡；沒有完成年月 null */
  ageAtDeal: number | null;
  builtYm: string | null;
  floor: string;
  totalFloors: string;
  rooms: number;
  halls: number;
  baths: number;
  /** 萬／坪（官方已扣車位）；沒有單價 null */
  unitWan: number | null;
  /** 總價 萬（含車位） */
  totalWan: number;
  parkingType: string;
  parkingWan: number;
  flags: string[];
  note: string;
  /** 離查詢位置幾公尺 */
  dist: number;
  door: string;
  /** 預設不拿來算單價的原因（親友、法拍、車位未拆價…）；null＝可以算 */
  skip: string | null;
  /** 預售屋才有：建案名 */
  project?: string;
};

export function toNearDeal(row: NearRow, origin: LatLng): NearDeal {
  const flags = noteFlags(row.note || "");
  const areaM2 = row.buildingAreaM2 - row.parkingAreaM2;
  const bundled = row.parkingAreaM2 > 0 && !(row.parkingPrice > 0);
  if (bundled) flags.push(FLAG_PARKING_BUNDLED);
  const unitWan = row.unitPriceM2 && row.unitPriceM2 > 0 ? unitWanPerPing(row.unitPriceM2) : null;
  let skip: string | null = flags.find((f) => EXCLUDE_FLAGS.includes(f)) ?? null;
  if (!skip && bundled) skip = FLAG_PARKING_BUNDLED;
  if (!skip && unitWan == null) skip = "沒有單價";
  if (!skip && !(areaM2 > 0)) skip = "面積不明";
  return {
    id: row.id,
    address: row.address.replace(/^[臺台]中市/, ""),
    dealDate: row.dealDate,
    type: typeOfBuilding(row.buildingType),
    ping: Math.round(Math.max(0, areaM2) * PING_PER_M2 * 100) / 100,
    landPing: Math.round(row.landAreaM2 * PING_PER_M2 * 100) / 100,
    ageAtDeal: ageAtDeal(row.builtYm, row.dealDate),
    builtYm: row.builtYm,
    floor: row.floor,
    totalFloors: row.totalFloors,
    rooms: row.rooms,
    halls: row.halls,
    baths: row.baths,
    unitWan,
    totalWan: Math.round(row.totalPrice / 10_000),
    parkingType: row.parkingType,
    parkingWan: Math.round(row.parkingPrice / 10_000),
    flags,
    note: (row.note || "").trim(),
    dist: Math.round(distanceM(origin, { lat: row.lat, lng: row.lng })),
    door: row.door,
    skip,
  };
}

// ---------------------------------------------------------------- 範圍

export const RADII = [300, 500, 800] as const;
export const PERIODS = [12, 24, 36, 60] as const;
/** 資料端一次撈多遠、多久（要 ≥ 上面兩張表的最大值） */
export const FETCH_RADIUS_M = 800;
export const FETCH_MONTHS = 60;
/** 樣本到這個數就不再放寬 */
export const MIN_COMPS = 5;

export type Scope = { radius: number; months: number };

/** 從嚴到寬。前三階都守在他要的 300 公尺，只拉長期間 */
export const SCOPES: readonly Scope[] = [
  { radius: 300, months: 12 },
  { radius: 300, months: 24 },
  { radius: 300, months: 36 },
  { radius: 500, months: 24 },
  { radius: 500, months: 36 },
  { radius: 800, months: 36 },
];

export function monthsBefore(todayIso: string, months: number): string {
  const d = new Date(Date.parse(`${todayIso}T00:00:00Z`));
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
}

export type Similar = {
  /** 物件屋齡（今天）；null＝不篩屋齡 */
  age: number | null;
  /** 屋齡上下幾年內 */
  ageBand: number;
  /** 物件坪數（不含車位）；null＝不篩坪數 */
  ping: number | null;
  /** 坪數上下容許比例 */
  pingPct: number;
};

export const NO_SIMILAR: Similar = { age: null, ageBand: 10, ping: null, pingPct: 0.4 };

export function inScope(d: NearDeal, scope: Scope, today: string): boolean {
  return d.dist <= scope.radius && d.dealDate >= monthsBefore(today, scope.months);
}

function similarOk(d: NearDeal, sim: Similar): boolean {
  if (sim.age != null) {
    if (d.ageAtDeal == null) return false;
    if (Math.abs(d.ageAtDeal - sim.age) > sim.ageBand) return false;
  }
  if (sim.ping != null) {
    if (d.ping < sim.ping * (1 - sim.pingPct) || d.ping > sim.ping * (1 + sim.pingPct)) return false;
  }
  return true;
}

/**
 * 這個範圍裡「同類型、條件相近」的成交（含預設不算的，畫面要列出來）。新到舊。
 */
export function sameTypeDeals(deals: readonly NearDeal[], type: EstimateType, scope: Scope, today: string, sim: Similar = NO_SIMILAR): NearDeal[] {
  return deals
    .filter((d) => d.type === type && inScope(d, scope, today) && similarOk(d, sim))
    .sort((a, b) => b.dealDate.localeCompare(a.dealDate) || a.dist - b.dist);
}

/**
 * 真的拿來算的那幾筆：預設跳過 skip 的；`overrides` 是他手動改的（true＝硬要算、false＝不要算）。
 * 沒有單價的怎麼勾都算不了。
 */
export function usable(deals: readonly NearDeal[], overrides: Readonly<Record<string, boolean>> = {}): NearDeal[] {
  return deals.filter((d) => {
    if (d.unitWan == null) return false;
    const o = overrides[d.id];
    return o === undefined ? d.skip == null : o;
  });
}

/** 自動挑範圍：第一個「算得了的」同類型成交 ≥ MIN_COMPS 的階；都不夠就用樣本最多的那一階（同數取較嚴的） */
export function autoScope(deals: readonly NearDeal[], type: EstimateType, today: string, sim: Similar = NO_SIMILAR): { scope: Scope; index: number; enough: boolean } {
  let best = { scope: SCOPES[0], index: 0, n: -1 };
  for (let i = 0; i < SCOPES.length; i++) {
    const n = usable(sameTypeDeals(deals, type, SCOPES[i], today, sim)).length;
    if (n >= MIN_COMPS) return { scope: SCOPES[i], index: i, enough: true };
    if (n > best.n) best = { scope: SCOPES[i], index: i, n };
  }
  return { scope: best.scope, index: best.index, enough: false };
}

export function scopeText(scope: Scope): string {
  const period = scope.months % 12 === 0 ? `近 ${scope.months / 12} 年` : `近 ${scope.months} 個月`;
  return `${scope.radius} 公尺內・${period}`;
}

// ---------------------------------------------------------------- 統計

export type UnitStats = { n: number; low: number; p25: number; median: number; p75: number; high: number };

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

const r1 = (n: number): number => Math.round(n * 10) / 10;

/** 單價（萬／坪）的最低、四分位、中位、最高。沒有樣本回 null */
export function unitStats(deals: readonly NearDeal[]): UnitStats | null {
  const s = deals.map((d) => d.unitWan).filter((v): v is number => v != null).sort((a, b) => a - b);
  if (s.length === 0) return null;
  return { n: s.length, low: s[0], p25: r1(quantile(s, 0.25)), median: r1(quantile(s, 0.5)), p75: r1(quantile(s, 0.75)), high: s[s.length - 1] };
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return quantile([...values].sort((a, b) => a - b), 0.5);
}

/** 其他類型（含預售屋）在這個範圍的摘要，筆數多的排前面 */
export type OtherGroup = { type: EstimateType | "presale"; label: string; deals: NearDeal[]; stats: UnitStats | null };

export function otherTypeGroups(deals: readonly NearDeal[], type: EstimateType, scope: Scope, today: string): OtherGroup[] {
  const by = new Map<EstimateType | "presale", NearDeal[]>();
  for (const d of deals) {
    if (d.type == null || d.type === type || !inScope(d, scope, today)) continue;
    const list = by.get(d.type) ?? [];
    list.push(d);
    by.set(d.type, list);
  }
  return [...by.entries()]
    .map(([t, list]) => ({
      type: t,
      label: typeLabel(t),
      deals: list.sort((a, b) => b.dealDate.localeCompare(a.dealDate) || a.dist - b.dist),
      stats: unitStats(usable(list)),
    }))
    .sort((a, b) => b.deals.length - a.deals.length);
}

// ---------------------------------------------------------------- 同社區（推定）

/** 找種子：離查詢位置這麼近的成交當作「就是這個社區」 */
export const COMMUNITY_SEED_M = 80;
/** 同社區最遠算到這裡（大社區好幾個門牌） */
export const COMMUNITY_MAX_M = 200;

export type Community = {
  /** 怎麼認的：door＝同一個門牌；built＝同完工年月＋同總樓層（推定） */
  how: "door" | "built";
  builtYm: string | null;
  totalFloors: string;
  type: EstimateType | null;
  deals: NearDeal[];
};

function mode<T>(items: readonly T[]): T | null {
  const count = new Map<T, number>();
  let best: T | null = null;
  for (const it of items) {
    const n = (count.get(it) ?? 0) + 1;
    count.set(it, n);
    if (best === null || n > (count.get(best) ?? 0)) best = it;
  }
  return best;
}

/**
 * 推定「同社區」的成交：
 *   ・有門牌鍵（用地址查）→ 種子＝同一個門牌的成交；沒有（社區名／定位）→ 種子＝ 80 公尺內的成交。
 *   ・種子裡最常見的「完成年月＋總樓層」當這個社區的指紋，200 公尺內同指紋、同型態的都算（一個社區常有好幾個門牌）。
 *   ・種子沒有完成年月 → 只算同門牌的。
 * 這是推定，畫面要講明；實價登錄本身沒有社區名。
 */
export function communityDeals(deals: readonly NearDeal[], subjectDoor: string | null): Community | null {
  const sale = deals.filter((d) => d.type !== "presale");
  const seed = subjectDoor ? sale.filter((d) => d.door === subjectDoor) : sale.filter((d) => d.dist <= COMMUNITY_SEED_M && d.type !== "house");
  if (seed.length === 0) return null;
  const type = mode(seed.map((d) => d.type)) as EstimateType | null;
  const print = mode(seed.filter((d) => d.builtYm).map((d) => `${d.builtYm}|${d.totalFloors}`));
  const sortNew = (list: NearDeal[]) => list.sort((a, b) => b.dealDate.localeCompare(a.dealDate));
  // 透天一戶一個門牌，沒有「社區」可言：只回同門牌（這一戶自己以前的成交）
  if (!print || type === "house") {
    if (!subjectDoor) return null;
    return { how: "door", builtYm: seed[0].builtYm, totalFloors: seed[0].totalFloors, type, deals: sortNew([...seed]) };
  }
  const [builtYm, totalFloors] = print.split("|");
  const list = sale.filter((d) => d.dist <= COMMUNITY_MAX_M && d.type === type && d.builtYm === builtYm && d.totalFloors === totalFloors);
  const ids = new Set(list.map((d) => d.id));
  for (const d of seed) if (subjectDoor && !ids.has(d.id)) list.push(d);
  return { how: list.every((d) => d.door === subjectDoor) ? "door" : "built", builtYm, totalFloors, type, deals: sortNew(list) };
}

/** 查到位置後替他先猜的型態與屋齡：同社區 → 300 公尺內最多的型態 → 住宅大樓 */
export function guessSubject(deals: readonly NearDeal[], community: Community | null, today: string): { type: EstimateType; age: number | null } {
  const age = community?.builtYm ? ageAtDeal(community.builtYm, today) : null;
  if (community?.type) return { type: community.type, age };
  const near = deals.filter((d) => d.dist <= 300 && d.type && d.type !== "presale").map((d) => d.type as EstimateType);
  return { type: mode(near) ?? "apt", age: null };
}

/** 周邊同類型成交的車位價中位數（萬）；沒有回 null */
export function typicalParkingWan(deals: readonly NearDeal[]): number | null {
  const m = median(deals.filter((d) => d.parkingWan > 0).map((d) => d.parkingWan));
  return m == null ? null : Math.round(m);
}

// ---------------------------------------------------------------- 區域市場

/** 資料端撈的區域成交（只要算趨勢的欄位） */
export type MarketRow = { dealDate: string; buildingType: string; unitPriceM2: number | null; parkingAreaM2: number; parkingPrice: number; note: string };

export type MarketQuarter = { label: string; n: number; median: number | null };
export type MarketTrend = {
  quarters: MarketQuarter[];
  /** 近 12 個月 vs 前 12 個月 */
  recent: { n: number; median: number | null };
  prior: { n: number; median: number | null };
  /** 中位單價年變化 %；任一邊樣本不到 MARKET_MIN_N 就 null */
  changePct: number | null;
};

export const MARKET_QUARTERS = 8;
export const MARKET_MIN_N = 8;

/** 「2026-11-03」→ 民國年季「115Q4」 */
export function rocQuarter(iso: string): string {
  const y = Number(iso.slice(0, 4)) - 1911;
  const q = Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1;
  return `${y}Q${q}`;
}

function quarterStart(iso: string, back: number): string {
  const y = Number(iso.slice(0, 4));
  const q = Math.floor((Number(iso.slice(5, 7)) - 1) / 3);
  const idx = y * 4 + q - back;
  const yy = Math.floor(idx / 4);
  const mm = (idx % 4) * 3 + 1;
  return `${yy}-${String(mm).padStart(2, "0")}-01`;
}

/**
 * 這一區各型態的單價趨勢：最近 8 季每季的筆數與中位單價、近一年對前一年的變化。
 * 成交量照實算（含親友等註記的也是成交）；單價只算能當行情的（同 toNearDeal 的 skip 規則）。
 * ⚠️ 最近一兩季的筆數一定偏少 —— 成交到登記、公布約要一到兩個月，畫面要講。
 */
export function marketTrends(rows: readonly MarketRow[], today: string): Record<EstimateType, MarketTrend> {
  const out = {} as Record<EstimateType, MarketTrend>;
  const y1 = monthsBefore(today, 12);
  const y2 = monthsBefore(today, 24);
  for (const { key } of PRICING_TYPES) {
    const mine = rows.filter((r) => typeOfBuilding(r.buildingType) === key);
    const priced = (list: MarketRow[]): number[] =>
      list
        .filter((r) => r.unitPriceM2 && r.unitPriceM2 > 0 && !(r.parkingAreaM2 > 0 && !(r.parkingPrice > 0)) && !noteFlags(r.note || "").some((f) => EXCLUDE_FLAGS.includes(f)))
        .map((r) => unitWanPerPing(r.unitPriceM2 as number));
    const quarters: MarketQuarter[] = [];
    for (let back = MARKET_QUARTERS - 1; back >= 0; back--) {
      const from = quarterStart(today, back);
      const to = quarterStart(today, back - 1);
      const list = mine.filter((r) => r.dealDate >= from && r.dealDate < to);
      const m = median(priced(list));
      quarters.push({ label: rocQuarter(from), n: list.length, median: m == null ? null : r1(m) });
    }
    const recentList = mine.filter((r) => r.dealDate >= y1);
    const priorList = mine.filter((r) => r.dealDate >= y2 && r.dealDate < y1);
    const rp = priced(recentList);
    const pp = priced(priorList);
    const rm = median(rp);
    const pm = median(pp);
    out[key] = {
      quarters,
      recent: { n: recentList.length, median: rm == null ? null : r1(rm) },
      prior: { n: priorList.length, median: pm == null ? null : r1(pm) },
      changePct: rm != null && pm != null && rp.length >= MARKET_MIN_N && pp.length >= MARKET_MIN_N ? r1(((rm - pm) / pm) * 100) : null,
    };
  }
  return out;
}

// ---------------------------------------------------------------- 開價

/** 預期成交總價（萬）＝單價 × 不含車位坪數 ＋ 車位 */
export function dealPrice(unitWan: number, ping: number, parkingWan: number): number {
  return Math.round(unitWan * ping + Math.max(0, parkingWan || 0));
}

/**
 * 開價（萬）＝預期成交價 ÷（1 − 議價空間）。議價空間的定義是「（開價 − 成交）÷ 開價」，
 * 所以是除不是乘：留 8% 的意思是開價被殺 8% 剛好落在預期成交價。四捨五入到 10 萬（不到 300 萬的到 1 萬）。
 */
export function askPrice(deal: number, roomPct: number): number {
  const room = Math.min(40, Math.max(0, roomPct || 0)) / 100;
  const raw = deal / (1 - room);
  return raw < 300 ? Math.round(raw) : Math.round(raw / 10) * 10;
}

export type NetInput = {
  /** 成交價 萬 */
  price: number;
  /** 仲介服務費 % */
  feePct: number;
  /** 代書、塗銷等雜費 萬 */
  miscWan: number;
  /** 土地增值稅 萬（他自己查了填） */
  landTaxWan: number;
  /** 貸款餘額 萬 */
  loanWan: number;
  /** 有填買入日期與買入價才算房地合一 */
  buyDate: string;
  buyPriceWan: number;
  selfUse: boolean;
  /** 出售日（今天） */
  today: string;
};

export type NetResult = {
  feeWan: number;
  /** 房地合一稅 萬；null＝沒算（沒填買入資料、或 105 年前取得走舊制） */
  incomeTaxWan: number | null;
  /** 稅那一格底下要講的話 */
  taxNote: string;
  /** 扣完仲介費、雜費、土增稅、房地合一稅（沒還貸款） */
  netWan: number;
  /** 再扣貸款餘額 */
  cashWan: number;
};

/**
 * 屋主實拿（粗估）。房地合一直接用 `calcLandTax`（跟 /tax、/seller-net 同一套）：
 * 費用取「實際仲介費＋雜費」與「成交價 3%（上限 30 萬）」較有利的；土地漲價總數額當 0，所以稅是上限。
 * 105 年以前取得的走舊制（財產交易所得併綜所稅），這裡不算，請他開 /seller-net。
 */
export function sellerNet(input: NetInput): NetResult {
  const price = Math.max(0, input.price || 0);
  const feeWan = r1((price * Math.max(0, input.feePct || 0)) / 100);
  const misc = Math.max(0, input.miscWan || 0);
  const landTax = Math.max(0, input.landTaxWan || 0);
  let incomeTaxWan: number | null = null;
  let taxNote = "沒填買入日期與買入價，還沒算房地合一稅。";
  if (/^\d{4}-\d{2}-\d{2}$/.test(input.buyDate) && input.buyPriceWan > 0) {
    try {
      const actual = (feeWan + misc) * 10_000;
      const std = Math.min(price * 10_000 * 0.03, 300_000);
      const t = calcLandTax({
        acquiredAt: input.buyDate,
        soldAt: input.today,
        price: price * 10_000,
        cost: input.buyPriceWan * 10_000,
        expense: actual >= std ? actual : null,
        landIncrement: 0,
        residency: "resident",
        selfUse: input.selfUse,
        special: false,
      });
      if (t.regime === "old") {
        taxNote = "105 年以前取得，走舊制（財產交易所得併入綜所稅），這裡不算；用「賣方實拿速算」細算。";
      } else {
        incomeTaxWan = r1(t.tax / 10_000);
        taxNote =
          t.taxableIncome <= 0
            ? `持有 ${t.holding.label}，算下來沒有獲利，房地合一稅 0。`
            : `持有 ${t.holding.label}、稅率 ${t.rateLabel}${t.ignored.selfUse ? `（自住優惠沒套用：${t.ignored.selfUse}）` : ""}。土地漲價總數額當 0 算，是上限。`;
      }
    } catch (error) {
      taxNote = error instanceof TaxInputError ? `房地合一沒算：${error.message}` : "房地合一沒算：買入資料有誤。";
    }
  }
  const netWan = r1(price - feeWan - misc - landTax - (incomeTaxWan ?? 0));
  return { feeWan, incomeTaxWan, taxNote, netWan, cashWan: r1(netWan - Math.max(0, input.loanWan || 0)) };
}

// ---------------------------------------------------------------- 文字

export function fmtWan(n: number): string {
  return Math.round(n).toLocaleString("zh-TW");
}

export function fmtUnit(n: number): string {
  return (Math.round(n * 10) / 10).toFixed(1);
}

/** 「2026-03-21」→「115/03」 */
export function rocYm(iso: string): string {
  const m = /^(\d{4})-(\d{2})/.exec(iso || "");
  return m ? `${Number(m[1]) - 1911}/${m[2]}` : iso || "";
}
