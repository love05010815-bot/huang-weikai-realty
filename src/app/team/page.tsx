/**
 * /team —— 同事工具入口（2026-12-28）
 *
 * 他要的：同事的工具散在好幾條連結，改成**一條連結＋一組全店共用的授權碼**。
 * 以後要分享新工具，只要加進 config/team-tools.ts，同事那條連結就多一張卡片。
 *
 * 進得來的條件：這個瀏覽器打對過授權碼（cookie，半年；他在後台 /admin/team 換碼就全部失效）。
 * 連結可以帶碼（/team?code=…）：一按就進去，進去後網址上的碼會被拿掉。
 *
 * ⚠️ 這一頁只是「目錄」：每個工具自己原本的門檻都還在（買方建檔與自售認領仍認各人自己的金鑰、
 *    外掛仍要一人一組的授權碼）。共用碼外流，拿到的人看得到的是工具清單與外掛安裝檔，碰不到任何客戶資料。
 * ⚠️ noindex、不進選單與 sitemap。
 */
import type { Metadata } from "next";
import { OWNER } from "@/config/owner";
import { TEAM_GROUPS, TEAM_PUBLIC_LINKS } from "@/config/team-tools";
import { isTeamUnlocked, readFiles } from "@/lib/team-hub";
import type { HubFiles } from "@/lib/team-hub-core";
import TeamGate from "./TeamGate";
import TeamHub, { type ExtInfo } from "./TeamHub";
import styles from "./team.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "同事工具",
  applicationName: "同事工具",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "同事工具", statusBarStyle: "default" },
};

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;

  let unlocked = false;
  try {
    unlocked = await isTeamUnlocked();
  } catch {
    return (
      <div className={styles.page}>
        <div className={styles.gate}>
          <h1 className={styles.gateTitle}>系統暫時連不上</h1>
          <p className={styles.gateText}>請稍後再開一次。</p>
        </div>
      </div>
    );
  }

  if (!unlocked) {
    return (
      <div className={styles.page}>
        <TeamGate initialCode={typeof code === "string" ? code.slice(0, 64) : ""} ownerAlias={OWNER.alias} />
      </div>
    );
  }

  let files: HubFiles = {};
  try {
    files = await readFiles();
  } catch {
    files = {};
  }
  // 送到瀏覽器的只有版本與日期；檔案網址留在伺服器，下載一律走 /team/file/…（那裡會再認一次授權）
  const ext: Record<string, ExtInfo> = {};
  for (const [slot, f] of Object.entries(files)) if (f) ext[slot] = { version: f.version, day: f.at.slice(0, 10) };

  return (
    <div className={styles.page}>
      <TeamHub groups={TEAM_GROUPS} publicLinks={TEAM_PUBLIC_LINKS} ext={ext} ownerAlias={OWNER.alias} stripCode={Boolean(code)} />
      <p className={styles.foot}>{OWNER.company}｜店內工具，請勿外傳這條連結與授權碼</p>
    </div>
  );
}
