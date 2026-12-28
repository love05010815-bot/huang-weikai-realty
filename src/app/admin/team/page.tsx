/**
 * /admin/team —— 同事工具入口的後台：看／換共用授權碼、複製要丟到店群組的那條連結、看入口上現在列了什麼。
 *
 * 同事看到的頁面在 /team。清單在 config/team-tools.ts（加工具改那個檔），
 * 外掛的安裝檔與手冊用 `npm run team:publish` 傳上去。
 */
import { redirect } from "next/navigation";
import { getAdminCheckArgs, isCurrentUserAdmin } from "@/lib/admin-check";
import { adminEmails } from "@/auth";
import { Icon } from "@/app/admin/_ui/icons";
import AdminGateNotice from "@/app/admin/appointments/AdminGateNotice";
import { TEAM_GROUPS, TEAM_PUBLIC_LINKS } from "@/config/team-tools";
import { ensureSecret, readFiles, teamUrl, teamUrlWithCode } from "@/lib/team-hub";
import TeamAdmin from "./TeamAdmin";
import styles from "./teamAdmin.module.css";

export const dynamic = "force-dynamic";

const KIND_LABEL = { open: "直接開", personal: "各人自己的連結", extension: "Chrome 外掛" } as const;

export default async function TeamAdminPage() {
  if (!process.env.AUTH_GOOGLE_ID || !process.env.AUTH_GOOGLE_SECRET) {
    return <AdminGateNotice kind="no_provider" />;
  }
  if (adminEmails().length === 0) return <AdminGateNotice kind="no_whitelist" />;
  const { email } = await getAdminCheckArgs();
  if (!email) redirect(`/api/auth/signin?callbackUrl=${encodeURIComponent("/admin/team")}`);
  if (!(await isCurrentUserAdmin())) return <AdminGateNotice kind="not_allowed" email={email} />;

  const secret = await ensureSecret();
  const files = await readFiles();

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.h1}>
          <Icon name="users" size={22} /> 同事工具入口
        </h1>
        <p className={styles.lede}>
          同事只要記一條連結。打對<b>全店共用的授權碼</b>就看得到你分享的工具；以後要多分享一個，加進清單就好，同事不用再收新連結。
        </p>
      </header>

      <TeamAdmin code={secret.code} updatedDay={secret.updatedAt.slice(0, 10)} url={teamUrl()} urlWithCode={teamUrlWithCode(secret.code)} />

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

      <section className={styles.box}>
        <h2 className={styles.h2}>授權碼管得到什麼、管不到什麼</h2>
        <ul className={styles.plain}>
          <li>授權碼只管「看不看得到這份清單、拿不拿得到外掛安裝檔」。</li>
          <li>買方建檔、自售屋主認領仍然認<b>每個人自己的連結</b>：同事在入口貼一次自己的連結，那台裝置就記得。</li>
          <li>591、FB 外掛仍然要<b>一人一組的授權碼</b>（在「591廣告刊登助手 → 授權碼」發）。</li>
          <li>有人離職：在這裡換一組授權碼、把新的丟到店群組；他個人的連結到「買方資料建檔 → 同事」停用。</li>
        </ul>
      </section>
    </div>
  );
}
