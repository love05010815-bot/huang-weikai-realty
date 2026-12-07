/**
 * /admin/videos —— 影音後台
 *
 * 這一頁改的東西會立刻反映到首頁的影音區塊與 /videos（server action 會 revalidate），
 * **不用重新部署**。
 *
 * 跟精選好案不同的是：影片沒有照片要上傳，貼一條網址就好。
 * YouTube 的網址系統會自己抓出影片 ID，縮圖與播放器都自動有。
 */
import { redirect } from "next/navigation";
import Link from "next/link";
import { getAdminCheckArgs, isCurrentUserAdmin } from "@/lib/admin-check";
import { adminEmails } from "@/auth";
import { CIS } from "@/app/admin/_components/cis";
import { Icon } from "@/app/admin/_ui/icons";
import AdminGateNotice from "@/app/admin/appointments/AdminGateNotice";
import { CATEGORY_META, VIDEO_CATEGORIES, listAllVideos, type VideoRecord } from "@/lib/videos";
import { getVideoViewStats, type VideoViewStats } from "@/lib/video-views";
import VideosManager from "./VideosManager";
import styles from "@/app/admin/listings/listings-admin.module.css";

export const dynamic = "force-dynamic";

export default async function VideosAdminPage() {
  if (!process.env.AUTH_GOOGLE_ID || !process.env.AUTH_GOOGLE_SECRET) {
    return <AdminGateNotice kind="no_provider" />;
  }
  if (adminEmails().length === 0) return <AdminGateNotice kind="no_whitelist" />;
  const { email } = await getAdminCheckArgs();
  if (!email) redirect(`/api/auth/signin?callbackUrl=${encodeURIComponent("/admin/videos")}`);
  if (!(await isCurrentUserAdmin())) return <AdminGateNotice kind="not_allowed" email={email} />;

  // 資料庫連不上不要丟 500 白畫面 —— 講清楚是資料庫的問題，你才知道要去看哪裡。
  let rows: VideoRecord[] = [];
  let loadError: string | null = null;
  try {
    rows = await listAllVideos();
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
  }

  // 👁 播放次數。`getVideoViewStats()` 自己就會吞掉錯誤回空物件 ——
  //    統計是附加資訊，它壞掉不該讓整個後台打不開（跟前台同一個原則）。
  //    所以這裡不用再包 try，拿到空物件時每一列顯示 0，不會是白畫面。
  const viewStats: VideoViewStats = await getVideoViewStats();
  const totalViews = Object.values(viewStats).reduce((sum, s) => sum + s.total, 0);

  const activeCount = rows.filter((r) => r.status === "active").length;
  // ⚠️ 照 VIDEO_CATEGORIES 跑，不要一類一行手寫 —— 以後加一個分類，
  //    手寫的版本會默默少一格統計，而且不會有人告訴你。
  const perCategory: [string, number, string][] = VIDEO_CATEGORIES.map((c) => [
    CATEGORY_META[c].label,
    rows.filter((r) => r.status === "active" && r.category === c).length,
    CIS.textSub,
  ]);
  // 認不出 YouTube ID 的：卡片不能內嵌播放，只能連出去。不是錯誤，但值得知道有幾支。
  const externalCount = rows.filter((r) => r.status === "active" && !r.videoId).length;
  const pinnedCount = rows.filter((r) => r.status === "active" && r.pinned).length;

  return (
    <main className={styles.page} style={{ background: CIS.bg, color: CIS.text, fontFamily: CIS.font }}>
      <div className={styles.shell}>
        <div className={styles.titleRow}>
          <div>
            <h1 className={styles.title}>
              <Icon name="video" size={25} />
              影音
            </h1>
            <p className={styles.subtitle} style={{ color: CIS.textMute }}>
              改完立刻生效，不用部署。影音是獨立的一頁（/videos），首頁導覽列直接連過去。
              <b>清單照「影片日期」由新到舊排，最新的在最上面</b>；按「置頂」可以把某一支釘在最前面，不受日期影響。
            </p>
          </div>
          <Link
            className={styles.btn}
            style={{ borderColor: CIS.blue, color: CIS.text, background: "rgba(var(--adm-brand-rgb), 0.12)" }}
            href="/admin/videos/publish"
          >
            <Icon name="video" size={15} />
            上架新影片（傳到 YouTube）
          </Link>
          <Link
            className={styles.btn}
            style={{ borderColor: CIS.cardBorder, color: CIS.textSub }}
            href="/videos"
            target="_blank"
            rel="noopener noreferrer"
          >
            <Icon name="externalLink" size={15} />
            看對外的樣子
          </Link>
        </div>

        {loadError ? (
          <div
            className={styles.notice}
            style={{ background: "rgba(var(--adm-danger-rgb), .1)", borderColor: "rgba(var(--adm-danger-rgb), .35)", color: "var(--adm-danger)" }}
          >
            <b>讀不到資料庫，這一頁現在是空的（不是影片被刪光了）。</b>
            <br />
            {loadError}
          </div>
        ) : null}

        <div className={styles.summaryRow}>
          {([
            ["上架中", activeCount, "var(--adm-success)"],
            ...perCategory,
            ["置頂中", pinnedCount, pinnedCount > 0 ? "var(--adm-warn)" : CIS.textMute],
            ["總播放", totalViews, totalViews > 0 ? "var(--adm-info-blue)" : CIS.textMute],
          ] as [string, number, string][]).map(([label, value, color]) => (
            <div
              key={String(label)}
              className={styles.summary}
              style={{ background: CIS.card, borderColor: CIS.cardBorder }}
            >
              <div className={styles.summaryLabel} style={{ color: CIS.textMute }}>
                {label}
              </div>
              <div className={styles.summaryValue} style={{ color: String(color) }}>
                {value}
              </div>
            </div>
          ))}
        </div>

        <div
          className={styles.notice}
          style={{ background: "rgba(148,163,184,.08)", borderColor: CIS.cardBorder, color: CIS.textSub }}
        >
          <b>貼 YouTube 網址就好，縮圖跟播放器會自動有。</b>
          watch、youtu.be、Shorts 三種寫法都認得。
          FB 或 IG 的影片也可以貼，只是嵌不進來，卡片會變成「點了開新分頁」。
        </div>

        <VideosManager initial={rows} viewStats={viewStats} />
      </div>
    </main>
  );
}
