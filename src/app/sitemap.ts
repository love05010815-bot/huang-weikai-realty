/**
 * sitemap.xml —— 把「希望被搜到的頁」主動送給 Google
 *
 * ⚠️ 鐵律：只能放「可被索引」的頁。放了 noindex 的頁，
 *    Search Console 會直接報「已提交的網址標示為 noindex」錯誤。
 *
 * 目前刻意不收：
 *   /card                 名片頁，隱私考量維持 noindex
 *   /card/booking/manage  網址帶 token，robots.txt 也擋掉了
 *   /listings/<已下架>     那頁是 noindex（見 listings/[slug]/page.tsx），只列上架中的
 *
 * 2026-09-08 起每一戶的單一物件頁（/listings/<slug>）也列進來。
 * 後台上下架時 server action 會 revalidatePath("/sitemap.xml")，名單跟著變。
 * 讀資料庫失敗就只回固定那幾頁 —— sitemap 不能因為資料庫抽風就整個 500。
 *
 * 之後新增文章頁，記得回來補一筆，不然 Google 要靠自己爬、慢很多。
 */
import type { MetadataRoute } from "next";
import { SITE_URL } from "@/config/owner";
import { listAllListings } from "@/lib/listings";
import { listAllMapListings } from "@/lib/map-listings";
import { getPublicPosts } from "@/lib/posts";
import { listPublishedReports } from "@/lib/project-reports";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const lastModified = new Date();
  const fixed: MetadataRoute.Sitemap = [
    { url: SITE_URL, lastModified, changeFrequency: "monthly", priority: 1 },
    { url: SITE_URL + "/card/booking", lastModified, changeFrequency: "monthly", priority: 0.9 },
    { url: SITE_URL + "/about", lastModified, changeFrequency: "monthly", priority: 0.8 },
    // 2026-12-02 成交實績（成交過的社區＋逐筆明細，去識別化）。屋主會搜「○○社區 房仲」
    { url: SITE_URL + "/deals", lastModified, changeFrequency: "weekly", priority: 0.8 },
    // 2026-09-29 買房流程與費用。「買房流程」「過戶流程」是買方族群常搜的字
    { url: SITE_URL + "/buy", lastModified, changeFrequency: "monthly", priority: 0.8 },
    // 2026-09-29 賣房流程與費用。「賣房要繳什麼稅」「土地增值稅」是賣方族群常搜的字
    { url: SITE_URL + "/sell", lastModified, changeFrequency: "monthly", priority: 0.8 },
    // 2026-10-20 常見問題（買方流程、賣方流程兩題問答）
    { url: SITE_URL + "/faq", lastModified, changeFrequency: "monthly", priority: 0.7 },
    { url: SITE_URL + "/listings", lastModified, changeFrequency: "weekly", priority: 0.8 },
    // 稅費試算是很強的搜尋入口（「房地合一稅試算」搜尋量高），優先度給高一點
    { url: SITE_URL + "/tax", lastModified, changeFrequency: "monthly", priority: 0.9 },
    // 2026-11-11 免費小工具總覽（七個工具＋五個政府查詢系統連結），原本是首頁的一個區塊、做成分頁
    { url: SITE_URL + "/tools", lastModified, changeFrequency: "monthly", priority: 0.8 },
    // 2026-11-11 賣方實拿速算。「賣房實拿多少」「賣房要繳多少稅」是屋主族群常搜的字；含贈與稅、遺產稅
    { url: SITE_URL + "/seller-net", lastModified, changeFrequency: "monthly", priority: 0.9 },
    // 2026-09-24 學區查詢。「台中學區查詢」「○○國小學區」是買房族常搜的字
    { url: SITE_URL + "/school", lastModified, changeFrequency: "monthly", priority: 0.9 },
    // 2026-09-30 海線實價登錄。「梧棲實價登錄」「沙鹿房價」是買賣雙方都會搜的字；資料每旬更新
    { url: SITE_URL + "/lvr", lastModified, changeFrequency: "weekly", priority: 0.9 },
    // 2026-10-01 坪數換算。「坪數換算」「一甲幾坪」是土地買賣族群常搜的字；內容是定義值不會變
    { url: SITE_URL + "/area", lastModified, changeFrequency: "yearly", priority: 0.8 },
    // 2026-10-26 房屋行情試算。「沙鹿房價」「梧棲大樓一坪多少」是屋主與買方都會搜的字；資料每旬更新
    { url: SITE_URL + "/estimate", lastModified, changeFrequency: "weekly", priority: 0.9 },
    // 2026-11-19 統一發票兌獎。「統一發票對獎」「發票中獎號碼」每逢單月 25 日開獎前後搜尋量很大；號碼每兩個月換一次
    { url: SITE_URL + "/invoice", lastModified, changeFrequency: "weekly", priority: 0.8 },
    { url: SITE_URL + "/garbage", lastModified, changeFrequency: "monthly", priority: 0.8 },
    // 2026-10-26 首頁 hero「我是屋主／我是買方」分流頁，各放兩顆工具入口（內容在 config/roles.ts）
    { url: SITE_URL + "/owner", lastModified, changeFrequency: "monthly", priority: 0.6 },
    { url: SITE_URL + "/buyer", lastModified, changeFrequency: "monthly", priority: 0.6 },
    // 2026-08-21 恢復。未核對的「土地使用分區」層已從該頁移除，
    // 現在是系統擁有者確認過的 39 個建案，可以收錄。
    { url: SITE_URL + "/map", lastModified, changeFrequency: "weekly", priority: 0.8 },
    // 影音。內容是系統擁有者自己拍的，Google 對「有原創影音的在地商家」評價較好
    { url: SITE_URL + "/videos", lastModified, changeFrequency: "weekly", priority: 0.8 },
    // 2026-09-18 房產消息。原創文章是這個網站最容易長出搜尋流量的一塊，更新也最頻繁
    { url: SITE_URL + "/news", lastModified, changeFrequency: "weekly", priority: 0.8 },
    // 2026-09-25 補漏：這頁早就是 index:true 卻沒被收錄，之前純粹漏加
    { url: SITE_URL + "/match", lastModified, changeFrequency: "weekly", priority: 0.7 },
  ];

  let listings: MetadataRoute.Sitemap = [];
  try {
    const rows = await listAllListings();
    listings = rows
      .filter((row) => row.status === "active")
      .map((row) => ({
        url: SITE_URL + "/listings/" + row.slug,
        lastModified: row.updatedAt ?? lastModified,
        changeFrequency: "weekly" as const,
        priority: 0.7,
      }));
  } catch {
    listings = [];
  }

  // 2026-10-20 建案地圖的每一戶也有自己的單戶頁 /map/listing/<id>（上架中的才列；已下架那頁是 noindex）。
  // ⚠️ 一樣不跟上面並行 —— 連線池只有 3 條。
  let mapListings: MetadataRoute.Sitemap = [];
  try {
    const rows = await listAllMapListings();
    mapListings = rows
      .filter((row) => row.status === "active")
      .map((row) => ({
        url: SITE_URL + "/map/listing/" + row.id,
        lastModified: row.updatedAt ?? lastModified,
        changeFrequency: "weekly" as const,
        priority: 0.6,
      }));
  } catch {
    mapListings = [];
  }

  // 房產消息的每一篇。⚠️ 只有已發佈的會進來（`getPublicPosts()` 自己過濾），
  // 草稿列進 sitemap 的話 Google 會報「已提交的網址回傳 404」。
  // ⚠️ 刻意不跟上面的 listAllListings() 並行 —— 這個專案的連線池只有 3 條（P2024）。
  let posts: MetadataRoute.Sitemap = [];
  try {
    posts = (await getPublicPosts(200)).map((p) => ({
      url: SITE_URL + "/news/" + p.slug,
      lastModified: new Date(`${p.publishedAt.slice(0, 10)}T00:00:00+08:00`),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    }));
  } catch {
    posts = [];
  }

  // 社區銷售報告書（2026-10-02）。只有已發佈的（`listPublishedReports()` 自己過濾、讀不到回空陣列），
  // 草稿那頁是 404。一樣不並行，連線池只有 3 條。
  const reports: MetadataRoute.Sitemap = (await listPublishedReports()).map((r) => ({
    url: SITE_URL + "/map/report/" + r.projectId,
    lastModified: r.updatedAt ?? lastModified,
    changeFrequency: "monthly" as const,
    priority: 0.7,
  }));

  return [...fixed, ...listings, ...mapListings, ...posts, ...reports];
}
