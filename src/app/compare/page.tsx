/**
 * /compare —— 競品分析（給店裡同事用的版本，2026-12-30）
 *
 * 他說「後台競品分析也做到同事工具內」。跟後台 /admin/compare 是**同一個元件**（CompareManager），
 * 改版兩邊一起變。唯一差別：存成 PDF 時表頭那一行印的是**同事自己的名字**，不是他的姓名電話。
 *
 * 要先從個人的入口連結 /team 進來過（認入口的 cookie，lib/team-hub.ts）；停用的同事開不了。
 *
 * 🔴 **這一頁不會去 591 抓資料，也不該加那種功能**（服務條款禁止，每筆求償 3,000 元）。
 *    資料一律由使用者自己複製貼上；全部在瀏覽器裡算，不上傳、不進資料庫，關掉分頁就沒了。
 *
 * ⚠️ 不放進任何選單、不進 sitemap、noindex。
 * ⚠️ 元件的顏色最後都吃後台的 `--adm-*` 變數（經 admin/_components/cis.ts → compare/theme.ts），
 *    這裡在最外層補一份明亮版（teamCompare.module.css）；cis.ts 用到新變數時那裡也要補。
 */
import type { Metadata } from "next";
import Link from "next/link";
import CompareManager from "@/app/admin/compare/CompareManager";
import tool from "@/app/admin/compare/compare.module.css";
import { COMPARE_THEME } from "@/app/admin/compare/theme";
import { OWNER } from "@/config/owner";
import { TEAM_HUB_SHORT_NAME } from "@/config/team-tools";
import { currentTeamMember, type TeamMember } from "@/lib/team-hub";
import styles from "./teamCompare.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "競品分析",
  applicationName: "競品分析",
  description: "貼上同社區在賣的 591 物件，產出可以傳給屋主的四段分析。",
  robots: { index: false, follow: false },
};

export default async function TeamComparePage() {
  let member: TeamMember | null = null;
  let down = false;
  try {
    member = await currentTeamMember();
  } catch {
    down = true;
  }
  if (!member) {
    return (
      <div className={styles.page}>
        <div className={styles.locked}>
          <h1 className={styles.lockedTitle}>競品分析</h1>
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

  // 他本人從入口進來 → 照後台印他的姓名電話；同事 → 只印自己的名字與公司（名單上沒有可公開的電話）
  const signature = member.owner ? undefined : `${member.name}｜${OWNER.company}`;

  return (
    <div className={styles.page}>
      <div className={`${tool.page} ${styles.inner}`} style={COMPARE_THEME}>
        <header className={tool.head}>
          <h1 className={tool.h1}>競品分析</h1>
          <p className={tool.lede}>
            貼上同社區在賣的 591 物件，產出可以直接傳給屋主的四段分析。
            資料只留在這個瀏覽器分頁，<b>不會上傳、不會存檔</b>。
          </p>
        </header>
        <CompareManager signature={signature} />
      </div>
    </div>
  );
}
