/**
 * /map/listing/[id] —— 已退役（2026-12-27 系統擁有者拍板「一起刪」）
 *
 * 這裡原本是他在後台「建案地圖物件」手動建的物件的單戶頁。地圖的在售物件 2026-10-20 起改成官網自動同步
 * （單戶頁是 /map/unit/<S 編號>），後台那一頁 12/27 移除後，這些頁面沒人能改價、下架，所以一起收掉。
 *
 * 留這支只為了不讓舊連結（FB／LINE 貼過的、Google 收過的、舊的比較頁）撞到 404：一律永久轉到 /map。
 * 🔴 `map_listing` 資料表沒刪 —— 他指定過的「這戶屬於哪個建案」仍是在售物件對照的依據。
 */
import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function RetiredMapListingPage(): never {
  permanentRedirect("/map");
}
