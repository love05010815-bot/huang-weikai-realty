/**
 * 🤝 對外的「成交實績」（/deals）—— 讀資料庫的那一半（去識別化規則在 public-deals-text.ts）
 *
 * 🔴 只 SELECT 成交日／成交方式／社區／地址／成交金額五欄，**買賣雙方的欄位完全不讀**；
 *    地址只拿來取行政區、金額只拿來遮成「12XX 萬」，兩個都在 `toPublicDeal` 裡用完就丟，
 *    進快取、進頁面的只有 PublicDeal（沒有門牌與精確金額的欄位）。
 *
 * 快取：unstable_cache 一小時、只存成功的（同 track-record.ts，共用同一個 tag）。
 *
 * ⚠️ 有 Prisma：客戶端元件不能 import 這支。
 */
import { unstable_cache } from "next/cache";
import { DEAL_METHODS, type DealMethod } from "@/config/deals";
import { PROJECTS } from "@/data/port-projects";
import { db } from "@/lib/db";
import { ensureDealTable } from "@/lib/deals";
import { buildProjectLookup, toPublicDeal, type PublicDeal } from "@/lib/public-deals-text";
import { TRACK_RECORD_TAG } from "@/lib/track-record";

const LOOKUP = buildProjectLookup(PROJECTS);

type Row = { deal_date: string; method: string; community: string | null; address: string | null; price_wan: number | null };

const loadCached = unstable_cache(
  async (): Promise<PublicDeal[]> => {
    await ensureDealTable();
    const rows = await db.$queryRawUnsafe<Row[]>(
      `SELECT deal_date, method, community, address, price_wan FROM deal_record ORDER BY deal_date DESC, created_at DESC`,
    );
    const out: PublicDeal[] = [];
    for (const r of rows) {
      const method = (DEAL_METHODS as readonly string[]).includes(r.method) ? (r.method as DealMethod) : "dev";
      const d = toPublicDeal(
        { dealDate: r.deal_date, method, community: r.community, address: r.address, priceWan: r.price_wan === null ? null : Number(r.price_wan) },
        LOOKUP,
      );
      if (d) out.push(d);
    }
    return out;
  },
  ["public-deals-v1"],
  { revalidate: 3600, tags: [TRACK_RECORD_TAG] },
);

/** 新到舊。讀不到回空陣列（頁面照樣出來，只是沒有明細）。 */
export async function getPublicDeals(): Promise<PublicDeal[]> {
  try {
    return await loadCached();
  } catch (e) {
    console.error("[public-deals] 讀不到成交紀錄", e);
    return [];
  }
}
