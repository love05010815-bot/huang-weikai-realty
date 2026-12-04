/**
 * /admin/videos/publish —— 影片上架
 *
 * 2026-12-04 系統擁有者：「我想要一個工具可以自動幫我上架影片，將做好的知識影片上傳到
 * YT、FB、抖音、IG、我的官網」。
 *
 * 第一階段（這一版）：YouTube ＋官網影音。YouTube 現有的授權就能上傳，不用他再去設定任何東西。
 * Facebook／Instagram／TikTok 都要他先到各家開發者後台加發文權限並重新綁定，表單上先灰著寫明。
 *
 * 影片檔不經過本站：瀏覽器直接傳給 YouTube（Vercel 函式 4.5MB 上限；也不佔 Blob 額度）。
 */
import { redirect } from "next/navigation";
import Link from "next/link";
import { getAdminCheckArgs, isCurrentUserAdmin } from "@/lib/admin-check";
import { adminEmails } from "@/auth";
import { CIS } from "@/app/admin/_components/cis";
import { Icon } from "@/app/admin/_ui/icons";
import AdminGateNotice from "@/app/admin/appointments/AdminGateNotice";
import { getBoundChannel } from "@/lib/youtube";
import PublishForm from "./PublishForm";
import styles from "@/app/admin/listings/listings-admin.module.css";

export const dynamic = "force-dynamic";

export default async function VideoPublishPage() {
  if (!process.env.AUTH_GOOGLE_ID || !process.env.AUTH_GOOGLE_SECRET) {
    return <AdminGateNotice kind="no_provider" />;
  }
  if (adminEmails().length === 0) return <AdminGateNotice kind="no_whitelist" />;
  const { email } = await getAdminCheckArgs();
  if (!email) redirect(`/api/auth/signin?callbackUrl=${encodeURIComponent("/admin/videos/publish")}`);
  if (!(await isCurrentUserAdmin())) return <AdminGateNotice kind="not_allowed" email={email} />;

  // 讀不到綁定狀態不要 500 —— 當成沒綁定，表單會灰掉並講下一步
  let channel: string | null = null;
  try {
    channel = (await getBoundChannel())?.title ?? null;
  } catch (e) {
    console.error("[video-publish] 讀 YouTube 綁定失敗:", e);
  }

  return (
    <main className={styles.page} style={{ background: CIS.bg, color: CIS.text, fontFamily: CIS.font }}>
      <div className={styles.shell}>
        <div className={styles.titleRow}>
          <div>
            <h1 className={styles.title}>
              <Icon name="video" size={25} />
              影片上架
            </h1>
            <p className={styles.subtitle} style={{ color: CIS.textMute }}>
              選一支剪好的影片、標題說明打一次，發到勾好的平台。每個平台的結果會印在它自己那一列。
            </p>
          </div>
          <Link className={styles.btn} style={{ borderColor: CIS.cardBorder, color: CIS.textSub }} href="/admin/videos">
            回影音後台
          </Link>
        </div>

        <PublishForm youtubeChannel={channel} />
      </div>
    </main>
  );
}
