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
import { normalizeName } from "@/lib/project-match";
import { ensureDealTable } from "@/lib/deals";
import { buildProjectLookup, toPublicDeal, type PublicDeal } from "@/lib/public-deals-text";
import { TRACK_RECORD_TAG } from "@/lib/track-record";

/**
 * 他在成交紀錄填的社區名（不帶建商的口語寫法）→ 建案總表的 id。
 *
 * 2026-12-08 他一個一個確認的：柏斯市＝佳福柏斯市、好好窩＝和築好好窩、隱富＝采磐隱富、藏富＝采磐藏富、時間之旅＝時間之旅透天區。
 * 🔴 **只收他點過頭的**，不要自己看名字像就加（「藏富」另有一案金邦藏富在清水）。
 * 🔴 刻意放這裡、不寫進建案的 `aliases`：aliases 會被在售物件對照、行情比對拿去比標題，
 *    「藏富」「隱富」這種短字進去會把別案的物件掛錯；這張表只影響 /deals 卡片連不連地圖。
 */
const DEAL_COMMUNITY_TO_PROJECT: Record<string, string> = {
  柏斯市: "jiafu-bosishi",
  好好窩: "hezhu-haohaowo",
  隱富: "caipan-yinfu",
  藏富: "caipan-cangfu",
  // 時間之旅在建案總表有華廈區、透天區兩案；他成交的那戶是透天區
  時間之旅: "shijian-zhilv-toutian",
};

const LOOKUP = (() => {
  const map = new Map(buildProjectLookup(PROJECTS));
  const ids = new Set(PROJECTS.map((p) => p.id));
  for (const [name, id] of Object.entries(DEAL_COMMUNITY_TO_PROJECT)) {
    // 建案被改 id 或移除了就不連（連到不存在的建案比不連更糟）
    if (ids.has(id)) map.set(normalizeName(name), id);
  }
  return map;
})();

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
  ["public-deals-v3"],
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
