/**
 * 💰 開價速算（/admin/pricing）—— 資料庫那一端
 *
 * 規則與計算在 `pricing.ts`（純函式，客戶端可 import）；**這個檔有 Prisma，客戶端不能 import**。
 *
 * ## lvr_geo：每一筆實價登錄成交的座標
 *
 * 實價登錄沒有座標，「周邊 300 公尺」要靠門牌換座標（民政局門牌，`public/data/garbage/geo/<區>.json`）。
 * 換好的存 `lvr_geo`（id 對 `lvr_deal.id`），之後查周邊就是一個座標範圍的 JOIN。
 *   ・表首次用到自動 CREATE TABLE IF NOT EXISTS（跟 lvr_deal 同一套，沒有 prisma model）。
 *   ・`fillLvrGeo()` 只補「還沒有列」的成交；定不到的也寫一列（lat NULL），才不會每次重試。
 *   ・只 INSERT，不 UPDATE、不 DELETE。門牌資料換版後想重算：把 `GEO_VER` 加 1（舊版的列會被當成沒算過、用 upsert 蓋掉）。
 *   ・每次查詢前都會呼叫一次：沒有缺的只花一個 COUNT；每天同步進來的新成交第一次有人查時順手補上。
 *     首次全量（約一萬筆）用 `npm run build:lvr-geo` 在本機跑，不要留給線上第一次查詢。
 */
import { COORDS, PROJECTS } from "@/data/port-projects";
import { db } from "@/lib/db";
import { latestSuccessfulSync, monthsAgoIso, toNumber, withSchema } from "@/lib/lvr";
import { LVR_DISTRICTS, periodTextForDisplay } from "@/lib/lvr-parse";
import { taipeiDay } from "@/lib/site-visits";
import type { EstimateType } from "@/lib/lvr-estimate";
import type { GeoFile, LatLng } from "@/lib/garbage-truck";
import { distanceM } from "@/lib/garbage-truck";
import { FETCH_MONTHS, FETCH_RADIUS_M, geocodeDeal, marketTrends, toNearDeal, type MarketRow, type MarketTrend, type NearDeal, type NearRow } from "@/lib/pricing";

/** 門牌資料換版、或定位規則改了要全部重算時加 1 */
export const GEO_VER = 1;
/** 線上一次查詢最多順手補幾筆（補不完的下次再補，畫面會講還有幾筆沒定位） */
const FILL_LIMIT_ONLINE = 1500;

type Row = Record<string, unknown>;
const s = (r: Row, k: string): string => (r[k] == null ? "" : String(r[k]));

let geoTableReady = false;

export async function ensureGeoTable(): Promise<void> {
  if (geoTableReady) return;
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS lvr_geo (
      id   VARCHAR(48)  NOT NULL,
      lat  DOUBLE       NULL,
      lng  DOUBLE       NULL,
      door VARCHAR(160) NOT NULL DEFAULT '',
      ver  SMALLINT     NOT NULL DEFAULT 1,
      PRIMARY KEY (id),
      KEY idx_lvr_geo_lat (lat)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  geoTableReady = true;
}

export type GeoLoader = (district: string) => Promise<GeoFile>;

/** 線上用：從自己網域抓靜態檔（public/ 的檔不在 function bundle 裡，不能用 fs 讀） */
export function httpGeoLoader(origin: string): GeoLoader {
  const cache = new Map<string, Promise<GeoFile>>();
  return (district) => {
    let p = cache.get(district);
    if (!p) {
      p = fetch(`${origin}/data/garbage/geo/${encodeURIComponent(district)}.json`).then((res) => {
        if (!res.ok) throw new Error(`門牌座標檔讀不到：${district} ${res.status}`);
        return res.json() as Promise<GeoFile>;
      });
      cache.set(district, p);
    }
    return p;
  };
}

export type FillResult = { missing: number; located: number; failed: number; left: number };

const MISSING_WHERE = `d.kind = 'sale' AND d.target <> '土地' AND d.target <> '車位' AND (g.id IS NULL OR g.ver < ${GEO_VER})`;

/** 還沒定位的成屋成交補進 lvr_geo。回補了幾筆、還剩幾筆 */
export async function fillLvrGeo(loadGeo: GeoLoader, limit: number = FILL_LIMIT_ONLINE): Promise<FillResult> {
  await ensureGeoTable();
  const countRows = await withSchema(() =>
    db.$queryRawUnsafe<{ n: unknown }[]>(`SELECT COUNT(*) AS n FROM lvr_deal d LEFT JOIN lvr_geo g ON g.id = d.id WHERE ${MISSING_WHERE}`),
  );
  const missing = toNumber(countRows[0]?.n);
  if (missing === 0) return { missing: 0, located: 0, failed: 0, left: 0 };

  const rows = await db.$queryRawUnsafe<Row[]>(
    `SELECT d.id, d.district, d.address FROM lvr_deal d LEFT JOIN lvr_geo g ON g.id = d.id WHERE ${MISSING_WHERE} ORDER BY d.deal_date DESC LIMIT ${Math.max(1, Math.floor(limit))}`,
  );
  let located = 0;
  let failed = 0;
  const values: unknown[][] = [];
  for (const r of rows) {
    const district = s(r, "district");
    let geo = null;
    if ((LVR_DISTRICTS as readonly string[]).includes(district)) geo = geocodeDeal(await loadGeo(district), district, s(r, "address"));
    if (geo) located++;
    else failed++;
    values.push([s(r, "id"), geo?.lat ?? null, geo?.lng ?? null, geo?.door ?? "", GEO_VER]);
  }
  for (let i = 0; i < values.length; i += 500) {
    const chunk = values.slice(i, i + 500);
    await db.$executeRawUnsafe(
      `INSERT INTO lvr_geo (id, lat, lng, door, ver) VALUES ${chunk.map(() => "(?,?,?,?,?)").join(",")}
       ON DUPLICATE KEY UPDATE lat = VALUES(lat), lng = VALUES(lng), door = VALUES(door), ver = VALUES(ver)`,
      ...chunk.flat(),
    );
  }
  return { missing, located, failed, left: missing - rows.length };
}

const DEAL_COLS = `d.id, d.district, d.address, d.deal_date, d.built_ym, d.floor, d.total_floors, d.building_type,
  d.building_area_m2, d.parking_area_m2, d.land_area_m2, d.rooms, d.halls, d.baths,
  d.total_price, d.unit_price_m2, d.parking_type, d.parking_price, d.note`;

function toRow(r: Row, lat: number, lng: number, door: string): NearRow {
  return {
    id: s(r, "id"),
    address: s(r, "address"),
    dealDate: s(r, "deal_date"),
    builtYm: r.built_ym == null ? null : s(r, "built_ym"),
    floor: s(r, "floor"),
    totalFloors: s(r, "total_floors"),
    buildingType: s(r, "building_type"),
    buildingAreaM2: toNumber(r.building_area_m2),
    parkingAreaM2: toNumber(r.parking_area_m2),
    landAreaM2: toNumber(r.land_area_m2),
    rooms: toNumber(r.rooms),
    halls: toNumber(r.halls),
    baths: toNumber(r.baths),
    totalPrice: toNumber(r.total_price),
    unitPriceM2: r.unit_price_m2 == null ? null : toNumber(r.unit_price_m2),
    parkingType: s(r, "parking_type"),
    parkingPrice: toNumber(r.parking_price),
    note: s(r, "note"),
    lat,
    lng,
    door,
  };
}

/** origin 周邊 FETCH_RADIUS_M 公尺、近 FETCH_MONTHS 個月的成屋成交（沒解約、不是純土地純車位），近到遠 */
export async function getNearbySales(origin: LatLng, today: string): Promise<{ deals: NearDeal[]; districts: Record<string, number> }> {
  await ensureGeoTable();
  const dLat = FETCH_RADIUS_M / 111_000;
  const dLng = FETCH_RADIUS_M / (111_000 * Math.cos((origin.lat * Math.PI) / 180));
  const rows = await withSchema(() =>
    db.$queryRawUnsafe<Row[]>(
      `SELECT ${DEAL_COLS}, g.lat, g.lng, g.door
         FROM lvr_geo g JOIN lvr_deal d ON d.id = g.id
        WHERE g.lat BETWEEN ? AND ? AND g.lng BETWEEN ? AND ?
          AND d.kind = 'sale' AND d.target <> '土地' AND d.target <> '車位' AND d.cancelled = ''
          AND d.deal_date >= ?`,
      origin.lat - dLat,
      origin.lat + dLat,
      origin.lng - dLng,
      origin.lng + dLng,
      monthsAgoIso(FETCH_MONTHS, today),
    ),
  );
  const deals: NearDeal[] = [];
  const districts: Record<string, number> = {};
  for (const r of rows) {
    const lat = toNumber(r.lat);
    const lng = toNumber(r.lng);
    if (distanceM(origin, { lat, lng }) > FETCH_RADIUS_M) continue;
    deals.push(toNearDeal(toRow(r, lat, lng, s(r, "door")), origin));
    const d = s(r, "district");
    districts[d] = (districts[d] ?? 0) + 1;
  }
  deals.sort((a, b) => a.dist - b.dist || b.dealDate.localeCompare(a.dealDate));
  return { deals, districts };
}

export type ProjectPoint = { names: string[]; label: string; lat: number; lng: number };

/**
 * 周邊的預售屋成交。預售屋沒有門牌，只有建案名 —— 用建案地圖那份（名稱＋座標）對，
 * 名稱完全一樣（去空白）才算；對不到的預售案不會出現（2026-12-01：852 筆裡對得到 603 筆）。
 */
export async function getNearbyPresales(origin: LatLng, today: string, projects: readonly ProjectPoint[]): Promise<NearDeal[]> {
  const near = projects
    .map((p) => ({ p, dist: distanceM(origin, p) }))
    .filter((x) => x.dist <= FETCH_RADIUS_M);
  if (near.length === 0) return [];
  const norm = (v: string) => v.replace(/\s+/g, "");
  const byName = new Map<string, { p: ProjectPoint; dist: number }>();
  for (const x of near) for (const n of x.p.names) if (n) byName.set(norm(n), x);
  const names = [...byName.keys()];
  const rows = await withSchema(() =>
    db.$queryRawUnsafe<Row[]>(
      `SELECT ${DEAL_COLS}, d.project_name
         FROM lvr_deal d
        WHERE d.kind = 'presale' AND d.cancelled = '' AND d.deal_date >= ?
          AND REPLACE(d.project_name, ' ', '') IN (${names.map(() => "?").join(",")})`,
      monthsAgoIso(FETCH_MONTHS, today),
      ...names,
    ),
  );
  const out: NearDeal[] = [];
  for (const r of rows) {
    const hit = byName.get(norm(s(r, "project_name")));
    if (!hit) continue;
    const deal = toNearDeal(toRow(r, hit.p.lat, hit.p.lng, ""), origin);
    out.push({ ...deal, type: "presale", project: hit.p.label, address: `${hit.p.label}${s(r, "floor") ? ` ${s(r, "floor")}` : ""}` });
  }
  return out;
}

/** 這一區近 27 個月的成屋成交（算 8 季趨勢＋近一年對前一年；多抓 3 個月讓最舊那一季是完整的） */
export async function getMarketRows(district: string, today: string): Promise<MarketRow[]> {
  if (!(LVR_DISTRICTS as readonly string[]).includes(district)) return [];
  const rows = await withSchema(() =>
    db.$queryRawUnsafe<Row[]>(
      `SELECT deal_date, building_type, unit_price_m2, parking_area_m2, parking_price, note
         FROM lvr_deal
        WHERE kind = 'sale' AND district = ? AND deal_date >= ?
          AND target <> '土地' AND target <> '車位' AND cancelled = ''`,
      district,
      monthsAgoIso(27, today),
    ),
  );
  return rows.map((r) => ({
    dealDate: s(r, "deal_date"),
    buildingType: s(r, "building_type"),
    unitPriceM2: r.unit_price_m2 == null ? null : toNumber(r.unit_price_m2),
    parkingAreaM2: toNumber(r.parking_area_m2),
    parkingPrice: toNumber(r.parking_price),
    note: s(r, "note"),
  }));
}

function projectPoints(): ProjectPoint[] {
  const out: ProjectPoint[] = [];
  for (const p of PROJECTS) {
    const c = COORDS[p.id];
    if (!c) continue;
    out.push({ names: [p.name, p.alias ?? "", ...(p.aliases ?? [])].filter(Boolean), label: p.name, lat: c.lat, lng: c.lng });
  }
  return out;
}

export type PricingPayload = {
  today: string;
  /** 區域趨勢算的是哪一區 */
  district: string;
  deals: NearDeal[];
  market: Record<EstimateType, MarketTrend> | null;
  /** 實價登錄目前到哪一期 */
  period: string;
  /** 還有幾筆成交沒換成座標 */
  geoLeft: number;
  geoError: string;
};

/** /api/admin/pricing 回的整包。`siteOrigin` 是自己網域（抓門牌座標靜態檔用） */
export async function buildPricingPayload(origin: LatLng, askedDistrict: string, siteOrigin: string): Promise<PricingPayload> {
  const today = taipeiDay();
  // 新進來還沒定位的成交先補上（沒有缺的只花一個 COUNT）。補失敗不擋查詢，但要讓畫面知道
  let geoLeft = 0;
  let geoError = "";
  try {
    geoLeft = (await fillLvrGeo(httpGeoLoader(siteOrigin))).left;
  } catch (error) {
    geoError = error instanceof Error ? error.message : "定位失敗";
    console.error("[pricing] lvr_geo 補定位失敗:", error);
  }
  const [{ deals, districts }, presales, sync] = await Promise.all([
    getNearbySales(origin, today),
    getNearbyPresales(origin, today, projectPoints()),
    latestSuccessfulSync().catch(() => null),
  ]);
  // 算哪一區的趨勢：畫面有給（用地址查的）就用它；否則看最近的 15 筆成交多半在哪一區
  // （不用 800 公尺內的總數：站在區界旁邊時，隔壁區的大社區會把票數蓋過去）
  let district = askedDistrict;
  if (!(LVR_DISTRICTS as readonly string[]).includes(district)) {
    const votes: Record<string, number> = {};
    for (const d of deals.slice(0, 15)) {
      const name = LVR_DISTRICTS.find((x) => d.address.startsWith(x));
      if (name) votes[name] = (votes[name] ?? 0) + 1;
    }
    district = Object.entries(votes).sort((a, b) => b[1] - a[1])[0]?.[0] ?? Object.entries(districts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  }
  const market = district ? marketTrends(await getMarketRows(district, today), today) : null;
  return {
    today,
    district,
    deals: [...deals, ...presales],
    market,
    period: sync?.periodText ? periodTextForDisplay(sync.periodText) : "",
    geoLeft,
    geoError,
  };
}
