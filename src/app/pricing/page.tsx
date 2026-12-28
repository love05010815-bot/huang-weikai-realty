/**
 * /pricing —— 開價速算（給店裡同事用的版本，2026-12-28）
 *
 * 他說「把後台的開價試算工具也給同事使用」。跟後台 /admin/pricing 是**同一個元件**（PricingTool），
 * 改版兩邊一起變；差別只有資料從 /api/team/pricing 拿（認同事的個人入口，不是 Google 登入）。
 *
 * 要先從個人的入口連結 /team 進來過（認入口的 cookie，lib/team-hub.ts）；停用的同事開不了。
 * 資料全是內政部公開的實價登錄；議價空間、服務費這些偏好只記在各人自己的瀏覽器。
 *
 * ⚠️ 不放進任何選單、不進 sitemap、noindex —— 給客戶自己查的是 /estimate。
 * ⚠️ 元件的顏色吃後台的 `--adm-*` 變數，這裡在最外層補一份明亮版（teamPricing.module.css）；
 *    元件用到新的 --adm-* 變數時那裡也要補（變數沒定義不會報錯，顏色會整個不見）。
 */
import type { Metadata } from "next";
import Link from "next/link";
import PricingTool from "@/app/admin/pricing/PricingTool";
import tool from "@/app/admin/pricing/pricing.module.css";
import { OWNER } from "@/config/owner";
import { TEAM_HUB_SHORT_NAME } from "@/config/team-tools";
import { pricingCommunities } from "@/lib/pricing-communities";
import { currentTeamMember } from "@/lib/team-hub";
import styles from "./teamPricing.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "開價速算",
  applicationName: "開價速算",
  description: "打地址或社區名，看周邊 300 公尺同類型的實價登錄，算開價與屋主實拿。",
  robots: { index: false, follow: false },
};

export default async function TeamPricingPage() {
  let allowed = false;
  let down = false;
  try {
    allowed = Boolean(await currentTeamMember());
  } catch {
    down = true;
  }
  if (!allowed) {
    return (
      <div className={styles.page}>
        <div className={styles.locked}>
          <h1 className={styles.lockedTitle}>開價速算</h1>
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
      <div className={`${tool.page} ${styles.inner}`}>
        <header className={tool.head}>
          <h1 className={tool.h1}>開價速算</h1>
          <p className={tool.lede}>打地址或社區名，看周邊 300 公尺同類型的實價登錄，直接給開價數字與屋主實拿。</p>
        </header>
        <PricingTool communities={pricingCommunities()} endpoint="/api/team/pricing" />
      </div>
    </div>
  );
}
