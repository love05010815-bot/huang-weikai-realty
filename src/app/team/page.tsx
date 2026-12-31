/**
 * /team —— 同事工具入口（2026-12-28）
 *
 * 他要的：同事的工具散在好幾條連結，改成**一條連結**。以後要分享新工具，只要加進 config/team-tools.ts，
 * 同事那條連結就多一張卡片。
 *
 * 身分＝**一人一條個人連結** /team?key=…（同日第二版，他說「授權碼要使用個人的…離職後要收回使用權」）。
 * 金鑰跟買方建檔 /intake 是同一把：不限裝置台數；後台「買方資料建檔 → 同事」停用那個人，
 * 入口與裡面的工具（買方建檔、自售認領、租件排版、外掛安裝檔）一次全部收回。
 * 用個人連結進來一次，這台裝置之後直接開 /team 就認得（cookie），網址上的金鑰會被拿掉。
 *
 * ⚠️ 591／FB 外掛另外有自己的授權碼（一人一組、綁一台電腦），不歸這裡管。
 * ⚠️ noindex、不進選單與 sitemap。
 */
import type { Metadata } from "next";
import { OWNER } from "@/config/owner";
import { TEAM_GROUPS, TEAM_HUB_NAME, TEAM_HUB_SHORT_NAME, TEAM_PUBLIC_LINKS } from "@/config/team-tools";
import { currentTeamMember, readFiles, type TeamMember } from "@/lib/team-hub";
import { personalKeyFrom, type HubFiles } from "@/lib/team-hub-core";
import TeamGate from "./TeamGate";
import TeamHub, { type ExtInfo } from "./TeamHub";
import styles from "./team.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: TEAM_HUB_NAME,
  applicationName: TEAM_HUB_SHORT_NAME,
  // 2026-12-31 他選的桌面圖示（紅底、有笑臉的工具箱）。沒指定的話會沿用他個人的凱心成家商標，同事桌面上不該出現那個。
  icons: { icon: "/team-icon.png", apple: "/team-icon.png" },
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: TEAM_HUB_SHORT_NAME, statusBarStyle: "default" },
};

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ key?: string }> }) {
  const { key } = await searchParams;
  const linkKey = personalKeyFrom(typeof key === "string" ? key : "");

  let member: TeamMember | null = null;
  try {
    member = await currentTeamMember();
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

  // 沒認出人、或這台裝置記的是別人而他拿了另一條個人連結進來 → 交給 TeamGate 用連結上的金鑰重新認一次
  if (!member || (linkKey && linkKey !== member.key)) {
    return (
      <div className={styles.page}>
        <TeamGate initialKey={linkKey} ownerAlias={OWNER.alias} />
      </div>
    );
  }

  let files: HubFiles = {};
  try {
    files = await readFiles();
  } catch {
    files = {};
  }
  // 送到瀏覽器的只有版本與日期；檔案網址留在伺服器，下載一律走 /team/file/…（那裡會再認一次人）
  const ext: Record<string, ExtInfo> = {};
  for (const [slot, f] of Object.entries(files)) if (f) ext[slot] = { version: f.version, day: f.at.slice(0, 10) };

  return (
    <div className={styles.page}>
      <TeamHub
        groups={TEAM_GROUPS}
        publicLinks={TEAM_PUBLIC_LINKS}
        ext={ext}
        ownerAlias={OWNER.alias}
        myName={member.name}
        myKey={member.key}
        stripKey={Boolean(key)}
      />
      <p className={styles.foot}>
        {member.name}（{OWNER.company}）｜店內工具，請勿外傳這條連結
      </p>
    </div>
  );
}
