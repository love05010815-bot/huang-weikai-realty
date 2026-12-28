/**
 * /admin/team —— 同事工具入口的後台：每位同事的個人入口連結（複製了傳給他）、入口上現在列了什麼。
 *
 * 同事看到的頁面在 /team。一人一條個人連結，金鑰就是買方建檔的那一把 ——
 * **新增同事、停用（離職）、重新產生連結都在這一頁**（2026-12-28 他要求從「買方資料建檔 → 同事」搬過來，元件是同一個 ColleaguesAdmin）。
 * 清單在 config/team-tools.ts（加工具改那個檔），外掛的安裝檔與手冊用 `npm run team:publish` 傳上去。
 */
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminCheckArgs, isCurrentUserAdmin } from "@/lib/admin-check";
import { adminEmails } from "@/auth";
import { Icon } from "@/app/admin/_ui/icons";
import AdminGateNotice from "@/app/admin/appointments/AdminGateNotice";
import { TEAM_GROUPS, TEAM_HUB_NAME, TEAM_PUBLIC_LINKS } from "@/config/team-tools";
import { OWNER } from "@/config/owner";
import ColleaguesAdmin from "@/app/admin/match/ColleaguesAdmin";
import { listColleagueRows } from "@/lib/match/colleague-ops";
import { getIntakeKey } from "@/lib/match/intake-key";
import { readFiles, teamUrlFor } from "@/lib/team-hub";
import TeamAdmin, { type TeamLinkRow } from "./TeamAdmin";
import styles from "./teamAdmin.module.css";

export const dynamic = "force-dynamic";

const KIND_LABEL = { open: "直接開", personal: "認人（各人自己的資料）", extension: "Chrome 外掛" } as const;

export default async function TeamAdminPage() {
  if (!process.env.AUTH_GOOGLE_ID || !process.env.AUTH_GOOGLE_SECRET) {
    return <AdminGateNotice kind="no_provider" />;
  }
  if (adminEmails().length === 0) return <AdminGateNotice kind="no_whitelist" />;
  const { email } = await getAdminCheckArgs();
  if (!email) redirect(`/api/auth/signin?callbackUrl=${encodeURIComponent("/admin/team")}`);
  if (!(await isCurrentUserAdmin())) return <AdminGateNotice kind="not_allowed" email={email} />;

  // 連線池只有 3 條：循序問
  const colleagues = await listColleagueRows();
  const ownerKey = await getIntakeKey();
  const files = await readFiles();

  const rows: TeamLinkRow[] = [{ id: "owner", name: `${OWNER.alias}（你自己）`, active: true, url: teamUrlFor(ownerKey), self: true }];

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.h1}>
          <Icon name="users" size={22} /> 同事工具入口
        </h1>
        <p className={styles.lede}>
          每位同事<b>一條個人連結</b>，點開就看得到你分享的工具，手機、電腦都能開、不限台數。以後要多分享一個工具，加進清單就好，同事不用再收新連結。
        </p>
      </header>

      <TeamAdmin rows={rows} />

      {/* 同事名單：新增／編輯／停用（離職）／重新產生連結／刪除。2026-12-28 從「買方資料建檔 → 同事」搬過來，元件是同一個。 */}
      <section className={styles.box}>
        <h2 className={styles.h2}>同事名單與個人連結</h2>
        <ColleaguesAdmin initial={colleagues} linkMode="team" hubName={TEAM_HUB_NAME} />
      </section>

      <section className={styles.box}>
        <h2 className={styles.h2}>同事離職、換人</h2>
        <ul className={styles.plain}>
          <li>
            在上面那位同事的那一列按<b>「停用（離職）」</b>：他的入口連結立刻失效，買方建檔、租件圖片排版、外掛安裝檔一次全部收回，他所有的手機電腦下一次打開就進不來。
          </li>
          <li>連結外流了：按那一列的「重新產生連結」，舊的立刻失效，再複製新的給他。</li>
          <li>
            591、FB 外掛另外有<b>外掛自己的授權碼</b>（一人一組、綁一台電腦），離職時到
            <Link className={styles.inlineLink} href="/admin/post591/keys">591廣告刊登助手 → 授權碼</Link> 停用。
          </li>
        </ul>
      </section>

      <section className={styles.box}>
        <h2 className={styles.h2}>入口上現在列的工具</h2>
        <p className={styles.note}>要加、要拿掉、要改說明，跟 Claude 說一聲就好（清單在 config/team-tools.ts）。</p>
        {TEAM_GROUPS.map((g) => (
          <div key={g.title} className={styles.listGroup}>
            <h3 className={styles.h3}>{g.title}</h3>
            <ul className={styles.list}>
              {g.tools.map((t) => {
                const f = t.kind === "extension" ? files[t.slot] : undefined;
                return (
                  <li key={t.id} className={styles.row}>
                    <span className={styles.rowTitle}>
                      {t.emoji} {t.title}
                    </span>
                    <span className={styles.tag}>{KIND_LABEL[t.kind]}</span>
                    {t.kind === "extension" ? (
                      <span className={f ? styles.rowOk : styles.rowWarn}>
                        {f ? `安裝檔 v${f.version}（${f.at.slice(0, 10)} 放上去）` : "安裝檔還沒放上去，同事會看到「請先跟瑋凱拿」"}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        <div className={styles.listGroup}>
          <h3 className={styles.h3}>官網上的工具（本來就公開）</h3>
          <p className={styles.note}>{TEAM_PUBLIC_LINKS.map((l) => l.title).join("、")}</p>
        </div>
      </section>
    </div>
  );
}
