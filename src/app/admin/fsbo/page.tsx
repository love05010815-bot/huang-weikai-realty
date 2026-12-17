/**
 * /admin/fsbo —— 屋主自售開發
 *
 * 每天早上他打開 591 的屋主自售列表，整頁複製貼進來：沒看過的自動變成「今天新增」，
 * 一筆一列可以直接開 591、看電話、按「我聯繫了」。按了就從「還沒人聯繫」跳到「有人在聯繫」。
 *
 * 🔴 591 禁止程式自動抓取 —— 這頁沒有、也不准加「排程去抓」「貼網址自動帶入」。
 *
 * 這一頁只有管理員（他本人）進得來，負責「貼資料」與總覽。
 * 同事用的是另一頁 /fsbo?key=…（卡片牆、只能認領與處理自己的），連結在這頁的「給同事的認領頁連結」。
 */
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { adminEmails } from "@/auth";
import { CIS } from "@/app/admin/_components/cis";
import { Icon } from "@/app/admin/_ui/icons";
import AdminGateNotice from "@/app/admin/appointments/AdminGateNotice";
import { getAdminCheckArgs, isCurrentUserAdmin } from "@/lib/admin-check";
import { FSBO_OWNER, listFsbo } from "@/lib/fsbo";
import { listColleagues } from "@/lib/match/colleagues";
import { getIntakeKey } from "@/lib/match/intake-key";
import { taipeiDay } from "@/lib/site-visits";
import { SITE_URL } from "@/config/owner";
import TeamLinks, { type TeamLink } from "./TeamLinks";
import FsboBoard, { type BoardItem } from "./FsboBoard";
import styles from "./fsbo.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "屋主自售開發" };

export default async function FsboAdminPage() {
  if (!process.env.AUTH_GOOGLE_ID || !process.env.AUTH_GOOGLE_SECRET) {
    return <AdminGateNotice kind="no_provider" />;
  }
  if (adminEmails().length === 0) return <AdminGateNotice kind="no_whitelist" />;
  const { email } = await getAdminCheckArgs();
  if (!email) redirect(`/api/auth/signin?callbackUrl=${encodeURIComponent("/admin/fsbo")}`);
  if (!(await isCurrentUserAdmin())) return <AdminGateNotice kind="not_allowed" email={email} />;

  const today = taipeiDay();
  let items: BoardItem[] = [];
  let loadError: string | null = null;
  try {
    const rows = await listFsbo();
    items = rows.map((r) => ({
      id: r.id,
      url: r.url,
      title: r.title,
      area: r.area,
      priceWan: r.priceWan,
      ping: r.ping,
      summary: r.summary,
      imageUrl: r.imageUrl,
      ownerPhone: r.ownerPhone,
      note: r.note ?? "",
      status: r.status,
      claimedName: r.claimedName,
      mine: r.claimedBy === FSBO_OWNER,
      claimedDay: r.claimedAt ? taipeiDay(r.claimedAt) : null,
      firstSeenDay: r.firstSeenDay,
      lastSeenDay: r.lastSeenDay,
    }));
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
  }

  // 同事版 /fsbo 的連結：金鑰跟買方建檔同一把。拿不到不影響主畫面，那一塊就不顯示。
  let links: TeamLink[] = [];
  try {
    const teamUrl = (k: string) => `${SITE_URL}/fsbo?key=${encodeURIComponent(k)}`;
    links = [{ id: "owner", name: "我", url: teamUrl(await getIntakeKey()), mine: true }];
    for (const c of await listColleagues()) {
      if (c.active) links.push({ id: c.id, name: c.name, url: teamUrl(c.intakeKey), mine: false });
    }
  } catch (e) {
    console.error("[admin/fsbo] 拿不到同事連結:", e);
  }

  return (
    <main className={styles.page} style={{ background: CIS.bg, color: CIS.text, fontFamily: CIS.font }}>
      <header className={styles.head}>
        <h1 className={styles.h1}>
          <Icon name="search" /> 屋主自售開發
        </h1>
        <p className={styles.lede}>
          每天早上打開 591 的屋主自售列表，<b>整頁複製、貼進來</b>：沒看過的會標「今天新增」。
          打了電話就按「我聯繫了」，那一件會從「還沒人聯繫」移到「有人在聯繫」。
        </p>
      </header>

      {loadError ? (
        <p className={styles.error}>
          讀不到資料庫：{loadError}
          <br />
          先確認 <code className={styles.code}>DATABASE_URL</code> 有沒有設，以及 TiDB 是不是在睡。
        </p>
      ) : (
        <>
          {links.length > 0 && <TeamLinks links={links} />}
          <FsboBoard items={items} today={today} />
        </>
      )}
    </main>
  );
}
