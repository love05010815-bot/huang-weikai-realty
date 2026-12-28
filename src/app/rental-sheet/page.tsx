/**
 * /rental-sheet —— 租件圖片排版（給店裡同事用的公開版，2026-12-28）
 *
 * 跟後台 /admin/rental-sheet 是**同一個元件**（RentalSheetManager），改版兩邊一起變。
 * 唯一差別：這一頁多一個「16 張照片」版面（2026-12-28 他指定「同事版改 16 張，我的不變動」）。
 * 2026-12-28 早上他拍板「公開不設限」；**同一天晚上改了**：有了同事工具入口 /team 之後，他要
 * 「授權碼使用個人的…同仁離職後要收回使用權」。所以這一頁現在**要先從個人的入口連結進來過**
 * （認入口的 cookie，lib/team-hub.ts）；沒進來過、或同事已被停用 → 只看到一句「請從同事工具入口進來」。
 * 不限裝置台數。工具本身還是純前端：照片不上傳、不碰資料庫，每個人的草稿只在自己的瀏覽器。
 *
 * ⚠️ 不放進任何選單、不進 sitemap、noindex —— 是給同事的工具，不是給客戶的頁面。
 * ⚠️ 元件的顏色吃後台的 `--adm-*` 變數，而那組變數只在 /admin 底下才有（adminShell.module.css）。
 *    這裡在最外層補一份明亮版（見 publicSheet.module.css）；元件用到新的 --adm-* 變數時這裡也要補，
 *    不然那個顏色在這一頁會整個不見（變數沒定義不會報錯）。
 */
import type { Metadata } from "next";
import Link from "next/link";
import RentalSheetManager from "@/app/admin/rental-sheet/RentalSheetManager";
import { OWNER } from "@/config/owner";
import { RENTAL_SHEET_OPEN_DURING_TEST, TEAM_HUB_SHORT_NAME } from "@/config/team-tools";
import { currentTeamMember } from "@/lib/team-hub";
import { TEAM_LAYOUTS } from "@/lib/rental-sheet";
import styles from "./publicSheet.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "租件圖片排版",
  applicationName: "租件圖片排版",
  description: "租約附件「房屋內部傢俱項目」排版工具：放照片、勾傢俱，列印或存成 PDF。",
  robots: { index: false, follow: false },
};

export default async function PublicRentalSheetPage() {
  let allowed = false;
  let down = false;
  try {
    // 測試期間先公開（config/team-tools.ts 的開關）；關掉後才認入口的 cookie
    allowed = RENTAL_SHEET_OPEN_DURING_TEST || Boolean(await currentTeamMember());
  } catch {
    down = true;
  }
  if (!allowed) {
    return (
      <div className={styles.page}>
        <div className={styles.locked}>
          <h1 className={styles.h1}>租件圖片排版</h1>
          {down ? (
            <p>系統暫時連不上，請稍後再開一次。</p>
          ) : (
            <>
              <p>
                這是店內工具，請從你的<b>「{TEAM_HUB_SHORT_NAME}」入口</b>進來（{OWNER.alias}傳給你的那條個人連結）。這台裝置開過一次入口，之後這一頁就能直接開。
              </p>
              <Link className={styles.lockedBtn} href="/team">
                到{TEAM_HUB_SHORT_NAME}入口
              </Link>
            </>
          )}
        </div>
      </div>
    );
  }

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
