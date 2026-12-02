/**
 * 🏅 對外的實績數字 —— 純函式（首頁 hero 底下那排、/about「我的戰績」的歷年件數）
 *
 * 2026-12-01 系統擁有者：比對全台房仲個人站後的第一項——全站只有「連續三年千萬經紀人」一句，
 * 把有口徑的數字放上首頁與關於我。
 *
 * ## 數字從哪來
 *
 * 後台「成交紀錄」那兩張表：`deal_record`（115 年起一筆一筆建檔）＋`deal_legacy_count`
 * （109～114 年只有每月件數）。**每月取兩者較大的、不相加**，跟後台統計分頁同一條規則
 * （`deals-text.ts` 的 `monthCounts`），所以前台的累計件數永遠等於他在後台看到的那個數字。
 *
 * ## 為什麼只放件數
 *
 * 109～114 年沒有金額明細，「成交總金額」只算得到 115 年，放出來會比實際小一大截；
 * 而且他 2026-11-23 拍板「加總的地方不列成交總金額」。所以對外只有件數與起訖年月。
 *
 * ## 口徑一定跟著數字走
 *
 * 有起訖年月的數字才有說服力，也才不會被當成灌水：每一個數字旁邊都印它涵蓋的期間，
 * 還沒過完的那一年要標「至 N 月」。
 *
 * ⚠️ 這支沒有 Prisma，客戶端與檢查腳本都能 import；查資料庫的在 `track-record.ts`。
 */
import type { LegacyCount } from "@/lib/deals-text";

export type TrackYear = {
  /** 民國年 */
  roc: number;
  count: number;
  /** 這一年不是整年：從幾月起（第一年）／統計到幾月（今年）。整年就是 null。 */
  fromMonth: number | null;
  untilMonth: number | null;
};

export type TrackRecord = {
  /** 累計件數 */
  total: number;
  /** 第一筆、最後一筆所在的年月（民國） */
  since: { roc: number; month: number };
  until: { roc: number; month: number };
  /** 每年一列，舊到新 */
  years: TrackYear[];
  /** 整年的年份裡件數最高的那一年（沒有任何整年就是 null） */
  best: TrackYear | null;
};

const DAY_RE = /^(\d{4})-(\d{2})-\d{2}$/;
const YM_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/**
 * @param days   deal_record 的成交日（YYYY-MM-DD），只要日期、不帶任何個資
 * @param legacy deal_legacy_count
 * @param today  台北時間的今天（YYYY-MM-DD）；未來日期的資料不算（打錯年份的那種）
 */
export function buildTrackRecord(days: readonly string[], legacy: readonly LegacyCount[], today: string): TrackRecord | null {
  const todayYm = today.slice(0, 7);
  if (!YM_RE.test(todayYm)) return null;

  const recorded = new Map<string, number>();
  for (const d of days) {
    const m = DAY_RE.exec(d ?? "");
    if (!m) continue;
    const ym = `${m[1]}-${m[2]}`;
    if (ym > todayYm) continue;
    recorded.set(ym, (recorded.get(ym) ?? 0) + 1);
  }
  // 每月取較大的，不相加（他哪天把舊年份的明細補建進來，同一個月才不會被算兩次）
  const byMonth = new Map(recorded);
  for (const l of legacy) {
    if (!YM_RE.test(l.ym) || l.ym > todayYm) continue;
    if (!Number.isFinite(l.count) || l.count <= 0) continue;
    if (l.count > (byMonth.get(l.ym) ?? 0)) byMonth.set(l.ym, l.count);
  }

  const months = [...byMonth.entries()].filter(([, c]) => c > 0).sort(([a], [b]) => a.localeCompare(b));
  if (months.length === 0) return null;

  const first = months[0][0];
  const last = months[months.length - 1][0];
  const currentYear = todayYm.slice(0, 4);

  const perYear = new Map<string, number>();
  for (const [ym, c] of months) perYear.set(ym.slice(0, 4), (perYear.get(ym.slice(0, 4)) ?? 0) + c);

  const years: TrackYear[] = [...perYear.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([y, count]) => {
      const firstMonth = y === first.slice(0, 4) ? Number(first.slice(5, 7)) : 1;
      return {
        roc: Number(y) - 1911,
        count,
        fromMonth: firstMonth > 1 ? firstMonth : null,
        // 今年：統計到「最後一筆成交」那個月，不是到今天（這個月還沒成交就不該寫到這個月）；12 月有成交才算整年
        untilMonth: y === currentYear && Number(last.slice(5, 7)) < 12 ? Number(last.slice(5, 7)) : null,
      };
    });

  const full = years.filter((y) => y.fromMonth === null && y.untilMonth === null);
  const best = full.length ? full.reduce((a, b) => (b.count > a.count ? b : a)) : null;

  return {
    total: years.reduce((s, y) => s + y.count, 0),
    since: { roc: Number(first.slice(0, 4)) - 1911, month: Number(first.slice(5, 7)) },
    until: { roc: Number(last.slice(0, 4)) - 1911, month: Number(last.slice(5, 7)) },
    years,
    best,
  };
}

/** 「民國 109 年 10 月～115 年 11 月」 */
export function trackPeriodText(r: TrackRecord): string {
  return `民國 ${r.since.roc} 年 ${r.since.month} 月～${r.until.roc} 年 ${r.until.month} 月`;
}

/** 年份旁邊的小註：「10 月起」「至 11 月」，整年回空字串 */
export function trackYearNote(y: TrackYear): string {
  if (y.fromMonth !== null && y.untilMonth !== null) return `${y.fromMonth}～${y.untilMonth} 月`;
  if (y.fromMonth !== null) return `${y.fromMonth} 月起`;
  if (y.untilMonth !== null) return `至 ${y.untilMonth} 月`;
  return "";
}

export type TrackTileKey = "career" | "total" | "award" | "best" | "community" | "detail";

/** value 是數字本身（畫面做跳數字動畫要用），key 決定那一格的圖示 */
export type TrackTile = { key: TrackTileKey; value: number; unit: string; label: string; note: string };

/**
 * 首頁那一排數字。年資與獲獎年度是他自己寫在文案裡的（config/profile.ts），不靠資料庫；
 * 件數那兩格要資料庫讀得到才出現 —— 讀不到就少兩格，不畫 0、也不拿舊數字充數。
 */
export function trackTiles(r: TrackRecord | null, careerYears: number, awardYears: readonly string[]): TrackTile[] {
  const tiles: TrackTile[] = [{ key: "career", value: careerYears, unit: "年", label: "不動產經驗", note: "二十歲入行，至今只做這一行" }];
  if (r) tiles.push({ key: "total", value: r.total, unit: "件", label: "累計成交", note: trackPeriodText(r) });
  if (awardYears.length) {
    tiles.push({ key: "award", value: awardYears.length, unit: "年", label: "連續千萬經紀人", note: `民國 ${awardYears.join("・")} 年` });
  }
  if (r?.best) tiles.push({ key: "best", value: r.best.count, unit: "件", label: "單年最高成交", note: `民國 ${r.best.roc} 年` });
  return tiles;
}
