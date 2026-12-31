/**
 * /leads —— 開發物件追蹤（給店裡同事用的版本，2026-12-31）
 *
 * 他說「開發物件追蹤也幫我做到同事手冊」。跟後台 /admin/leads 是**同一個元件**（LeadsManager），改版兩邊一起變。
 *
 * 🔴 **各看各的**（他當場選的）：每位同事只看得到自己丟進來的物件；他的物件同事看不到，他也看不到同事的。
 *    歸屬存在 dev_lead.colleague_id（NULL＝他本人），讀寫都由 lib/dev-leads.ts 依 scope 擋。
 *    存檔走 actions/team-leads.ts（認個人入口），不是後台那組（認 Google 登入）。
 *
 * 要先從個人的入口連結 /team 進來過；停用的同事開不了，他的資料留在資料庫不刪。
 *
 * ⚠️ 不放進任何選單、不進 sitemap、noindex。
 * ⚠️ 元件的顏色吃後台的 `--adm-*` 變數，這裡在最外層補一份明亮版（teamLeads.module.css）。
 */
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import LeadsManager, { type LeadActions } from "@/app/admin/leads/LeadsManager";
import tool from "@/app/admin/leads/leads-admin.module.css";
import { loadLeadsView } from "@/app/admin/leads/view";
import { FOLLOW_UP_SOON_DAYS } from "@/config/dev-leads";
import { OWNER } from "@/config/owner";
import { TEAM_HUB_SHORT_NAME } from "@/config/team-tools";
import {
  teamAddContactAction,
  teamDeleteContactAction,
  teamDeleteLeadAction,
  teamSaveLeadAction,
  teamSetOwnerFoundAction,
} from "@/lib/actions/team-leads";
import { currentTeamMember, type TeamMember } from "@/lib/team-hub";
import styles from "./teamLeads.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "開發追蹤",
  applicationName: "開發追蹤",
  robots: { index: false, follow: false },
  appleWebApp: { title: "開發追蹤" },
};

const ACTIONS: LeadActions = {
  save: teamSaveLeadAction,
  setOwnerFound: teamSetOwnerFoundAction,
  remove: teamDeleteLeadAction,
  addContact: teamAddContactAction,
  removeContact: teamDeleteContactAction,
};

export default async function TeamLeadsPage() {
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
          <h1 className={styles.lockedTitle}>開發物件追蹤</h1>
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

  const view = await loadLeadsView(member.colleagueId);

  return (
    <div className={styles.page}>
      <main className={tool.page}>
        <header className={tool.head}>
          <div>
            <h1 className={tool.title}>開發物件追蹤</h1>
            <p className={`${tool.sub} ${styles.sub}`}>
              看到的連結或地址直接丟進來，自動分區。每張卡看得到丟進來的日期、第一次聯繫、找到屋主沒、進度到哪。
              <b>這裡的物件只有{member.name}你自己看得到</b>，其他同事看不到。
            </p>
          </div>
        </header>

        {view.loadError ? (
          <p className={tool.error}>資料暫時讀不到，請稍後再開一次。</p>
        ) : (
          <>
            <ul className={tool.stats}>
              <li>
                <b>{view.stats.total}</b>
                <span>筆物件</span>
              </li>
              <li>
                <b>{view.stats.untouched}</b>
                <span>還沒聯繫</span>
              </li>
              <li>
                <b>{view.stats.dueSoon}</b>
                <span>{FOLLOW_UP_SOON_DAYS} 天內待追蹤</span>
              </li>
              <li>
                <b>{view.stats.ownerFound}</b>
                <span>找到屋主</span>
              </li>
              <li>
                <b>{view.stats.signedUs}</b>
                <span>已簽約</span>
              </li>
            </ul>

            {/* useSearchParams（?area=）要包 Suspense，不然 build 會嫌 */}
            <Suspense fallback={null}>
              <LeadsManager leads={view.leads} today={view.today} dueSoonBy={view.dueSoonBy} actions={ACTIONS} />
            </Suspense>
          </>
        )}
      </main>
    </div>
  );
}
