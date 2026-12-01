/**
 * 🏅 對外的實績數字 —— 讀資料庫的那一半（規則與文字在 track-record-text.ts）
 *
 * 只撈「成交日期」一欄與歷年每月件數，**買賣雙方、門牌、金額一個欄位都不碰**，
 * 所以不會有個資跑到前台。
 *
 * 快取：unstable_cache 一小時、**只存成功的**（讀不到就 throw、不進快取，外層接住回 null）。
 * 首頁與 /about 都是定時重生的靜態頁，這裡不寫 no-store（見 learning_fetch_no_store_kills_isr）。
 * 後台新增成交後最慢一小時（＋頁面自己的重生時間）前台才會跟上；要立刻更新就 revalidateTag(TRACK_RECORD_TAG)。
 *
 * ⚠️ 有 Prisma：客戶端元件不能 import 這支。
 */
import { unstable_cache } from "next/cache";
import { db } from "@/lib/db";
import { ensureDealTable, listLegacyCounts } from "@/lib/deals";
import { buildTrackRecord, type TrackRecord } from "@/lib/track-record-text";

export const TRACK_RECORD_TAG = "track-record";

/** 台北時間的今天 YYYY-MM-DD（固定 +8） */
function taipeiToday(): string {
  return new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const loadCached = unstable_cache(
  async (): Promise<TrackRecord> => {
    // 連線池只有 3 條：循序查，不要 Promise.all
    await ensureDealTable();
    const rows = await db.$queryRawUnsafe<{ deal_date: string }[]>(`SELECT deal_date FROM deal_record`);
    const legacy = await listLegacyCounts();
    const record = buildTrackRecord(
      rows.map((r) => r.deal_date),
      legacy,
      taipeiToday(),
    );
    if (!record) throw new Error("成交紀錄是空的");
    return record;
  },
  ["track-record-v1"],
  { revalidate: 3600, tags: [TRACK_RECORD_TAG] },
);

/** 讀不到（資料庫抽風、表是空的）回 null —— 畫面少兩格數字，不擋整頁。 */
export async function getTrackRecord(): Promise<TrackRecord | null> {
  try {
    return await loadCached();
  } catch (e) {
    console.error("[track-record] 讀不到成交件數", e);
    return null;
  }
}
