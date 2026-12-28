/**
 * /rental-sheet —— 租件圖片排版（給店裡同事用的公開版，2026-12-28）
 *
 * 跟後台 /admin/rental-sheet 是**同一個元件**（RentalSheetManager），改版兩邊一起變。
 * 唯一差別：這一頁多一個「16 張照片」版面（2026-12-28 他指定「同事版改 16 張，我的不變動」）。
 * 他拍板「公開不設限、店裡共用一條連結」：不登入、不用金鑰（金鑰是一人一條，他不要）。
 * 可以公開的原因：這個工具純前端，照片不上傳、不碰資料庫，每個人的草稿只在自己的瀏覽器。
 *
 * ⚠️ 不放進任何選單、不進 sitemap、noindex —— 是給同事的工具，不是給客戶的頁面。
 * ⚠️ 元件的顏色吃後台的 `--adm-*` 變數，而那組變數只在 /admin 底下才有（adminShell.module.css）。
 *    這裡在最外層補一份明亮版（見 publicSheet.module.css）；元件用到新的 --adm-* 變數時這裡也要補，
 *    不然那個顏色在這一頁會整個不見（變數沒定義不會報錯）。
 */
import type { Metadata } from "next";
import RentalSheetManager from "@/app/admin/rental-sheet/RentalSheetManager";
import { TEAM_LAYOUTS } from "@/lib/rental-sheet";
import styles from "./publicSheet.module.css";

export const metadata: Metadata = {
  title: "租件圖片排版",
  applicationName: "租件圖片排版",
  description: "租約附件「房屋內部傢俱項目」排版工具：放照片、勾傢俱，列印或存成 PDF。",
  robots: { index: false, follow: false },
};

export default function PublicRentalSheetPage() {
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.h1}>租件圖片排版</h1>
        <p className={styles.lede}>
          放照片、勾傢俱，排成租約附件「房屋內部傢俱項目」，再列印或存成 PDF。
          照片只留在你這台裝置的這個分頁，<b>不會上傳</b>；重新整理後照片要重放，文字會記得。
        </p>
      </header>
      {/* 同事版多一個 16 張（兩頁各 8 張）；後台那頁不傳、維持 6／8。草稿分開存，見元件註解。 */}
      <RentalSheetManager layouts={TEAM_LAYOUTS} storeKey="rental-sheet-team-v1" />
    </div>
  );
}
