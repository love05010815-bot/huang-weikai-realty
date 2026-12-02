/**
 * 🤝 對外的「成交實績」（/deals）—— 純函式：把後台一筆成交去識別化成對外能看的樣子
 *
 * 2026-12-02 系統擁有者：比對全台房仲個人站的第三項——屋主在乎的是「你賣過我那個社區沒有」。
 * 後台 /admin/deals 已經每成交一件記一筆，這裡把它轉成對外的版本。
 *
 * ## 🔴 去識別化規則（改之前先想清楚，這頁是公開的）
 *
 * 後台一筆成交有買賣雙方姓名、電話、身分證字號、門牌、實際成交價、服務費。對外**只留**：
 *
 *   ・成交年月（不到日）
 *   ・行政區（從地址取，取完地址就丟）
 *   ・社區名（他自己填的那一欄；沒填就是「非社區物件」，**不拿路名補**——透天＋路名＋月份幾乎等於門牌）
 *   ・總價只到百萬位：1,288 萬 →「12XX 萬」
 *   ・我的角色：屋主委託售出／陪買方成交／買賣雙方都由我服務
 *
 * `toPublicDeal` 是**唯一入口**：回傳的型別沒有姓名、電話、門牌、精確金額的欄位，
 * 資料層（public-deals.ts）也只 SELECT 這幾欄，所以個資進不了前台。
 *
 * ## 社區 → 建案地圖
 *
 * 社區名跟建案總表（data/port-projects.ts）的案名／別名**正規化後一模一樣**才連過去
 * （聯悦／聯悅這種異體字會收斂）。對不上就不連，不猜——掛錯建案比不連更糟。
 *
 * ⚠️ 這支沒有 Prisma，客戶端與檢查腳本都能 import。
 */
import type { DealMethod } from "@/config/deals";
import { districtOf, normalizeName } from "@/lib/project-match";

/** 資料層撈出來的原始列。只有這五欄，其他欄位根本不讀。 */
export type RawDeal = {
  /** YYYY-MM-DD */
  dealDate: string;
  method: DealMethod;
  community: string | null;
  address: string | null;
  priceWan: number | null;
};

export type PublicDeal = {
  /** 民國年、月 */
  roc: number;
  month: number;
  /** 行政區（「梧棲區」）；讀不出來是空字串 */
  district: string;
  /** 社區名（他填的原字）；沒填是 null */
  community: string | null;
  /** 「12XX 萬」；沒填金額是空字串 */
  priceText: string;
  method: DealMethod;
  /** 對得上建案總表的話，建案 id（連到 /map?project=） */
  projectId: string | null;
};

export type ProjectName = { id: string; name: string; alias?: string; aliases?: string[] };

/** 我的角色，對客戶講的話（後台叫開發／銷售／獨得，那是行內話） */
export const ROLE_TEXT: Record<DealMethod, string> = {
  dev: "屋主委託售出",
  sale: "陪買方成交",
  both: "買賣雙方都由我服務",
};

/**
 * 總價只講到百萬位：650 →「6XX 萬」、1288 →「12XX 萬」、98 →「近百萬」、12500 →「1.2 億」。
 * 不四捨五入（1,288 不會變 13XX）——寫出來的級距一定包含實際成交價。
 */
export function maskPrice(wan: number | null | undefined): string {
  if (wan === null || wan === undefined || !Number.isFinite(wan) || wan <= 0) return "";
  if (wan >= 10000) return `${Math.floor(wan / 1000) / 10} 億`;
  if (wan < 100) return "近百萬";
  return `${Math.floor(wan / 100)}XX 萬`;
}

/** 案名／別名（正規化後）→ 建案 id。同一個寫法對到兩個建案就整個不收（不猜）。 */
export function buildProjectLookup(projects: readonly ProjectName[]): Map<string, string> {
  const seen = new Map<string, string | null>();
  for (const p of projects) {
    for (const raw of [p.name, p.alias, ...(p.aliases ?? [])]) {
      const key = normalizeName(raw);
      if (!key) continue;
      const had = seen.get(key);
      seen.set(key, had === undefined || had === p.id ? p.id : null);
    }
  }
  const out = new Map<string, string>();
  for (const [k, v] of seen) if (v) out.set(k, v);
  return out;
}

const DATE_RE = /^(\d{4})-(\d{2})-\d{2}$/;

/** 唯一入口：一筆後台成交 → 對外的樣子。日期格式不對回 null（不顯示）。 */
export function toPublicDeal(raw: RawDeal, lookup: ReadonlyMap<string, string>): PublicDeal | null {
  const m = DATE_RE.exec(raw.dealDate ?? "");
  if (!m) return null;
  const community = (raw.community ?? "").trim() || null;
  return {
    roc: Number(m[1]) - 1911,
    month: Number(m[2]),
    district: districtOf(raw.address),
    community,
    priceText: maskPrice(raw.priceWan),
    method: raw.method,
    projectId: community ? (lookup.get(normalizeName(community)) ?? null) : null,
  };
}

export type CommunityStat = {
  name: string;
  district: string;
  count: number;
  projectId: string | null;
  /** 最近一次成交 */
  lastRoc: number;
  lastMonth: number;
  /** 這個社區裡，屋主委託我賣掉的有幾戶（含買賣雙方都是我的） */
  sellerSide: number;
};

/** 每個社區成交幾戶：件數多的在前，同件數看誰最近。沒填社區的不算。 */
export function communityStats(deals: readonly PublicDeal[]): CommunityStat[] {
  const map = new Map<string, CommunityStat>();
  for (const d of deals) {
    if (!d.community) continue;
    const key = normalizeName(d.community);
    const cur = map.get(key);
    const newer = !cur || d.roc * 100 + d.month > cur.lastRoc * 100 + cur.lastMonth;
    const seller = d.method === "dev" || d.method === "both" ? 1 : 0;
    if (!cur) {
      map.set(key, { name: d.community, district: d.district, count: 1, projectId: d.projectId, lastRoc: d.roc, lastMonth: d.month, sellerSide: seller });
    } else {
      cur.count += 1;
      cur.sellerSide += seller;
      if (newer) {
        cur.lastRoc = d.roc;
        cur.lastMonth = d.month;
      }
      if (!cur.district) cur.district = d.district;
      if (!cur.projectId) cur.projectId = d.projectId;
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || b.lastRoc * 100 + b.lastMonth - (a.lastRoc * 100 + a.lastMonth) || a.name.localeCompare(b.name, "zh-Hant"));
}

export type DealMonth = { roc: number; month: number; deals: PublicDeal[] };

/** 明細照年月分組，新到舊 */
export function groupByMonth(deals: readonly PublicDeal[]): DealMonth[] {
  const map = new Map<number, DealMonth>();
  for (const d of deals) {
    const key = d.roc * 100 + d.month;
    const g = map.get(key) ?? { roc: d.roc, month: d.month, deals: [] };
    g.deals.push(d);
    map.set(key, g);
  }
  return [...map.entries()].sort(([a], [b]) => b - a).map(([, g]) => g);
}

/** 各行政區幾件（件數多的在前）；讀不出行政區的不列 */
export function districtCounts(deals: readonly PublicDeal[]): { district: string; count: number }[] {
  const map = new Map<string, number>();
  for (const d of deals) if (d.district) map.set(d.district, (map.get(d.district) ?? 0) + 1);
  return [...map.entries()].map(([district, count]) => ({ district, count })).sort((a, b) => b.count - a.count);
}

/** 明細那一列的物件名稱：有社區講社區，沒有就只講「非社區物件」 */
export function dealPlaceText(d: PublicDeal): string {
  return d.community ?? "非社區物件";
}
