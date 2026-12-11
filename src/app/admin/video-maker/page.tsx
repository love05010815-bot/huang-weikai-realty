/**
 * /admin/video-maker —— 短影音製作（2026-12-11）
 *
 * 開一個專案 → 上傳影片範本／影片素材／背景音樂（瀏覽器直傳 Blob）＋寫需求
 * → 到 Claude 對話說一聲 → Claude 在這台電腦上剪好，影片與封面傳回這一頁（歷次版本都留著）。
 *
 * 規則與流程：`src/lib/video-maker-plan.ts` 檔頭。資料：表 `vmaker_project`／`vmaker_file`／`vmaker_version`
 * （`lib/video-maker-store.ts`）。檔案在 Blob 的 `video-maker/<編號>/`。
 * Claude 那一側：`npm run video-maker -- list|pull|push`（scripts/video-maker.mjs）。
 */
import { redirect } from "next/navigation";
import { getAdminCheckArgs, isCurrentUserAdmin } from "@/lib/admin-check";
import { adminEmails } from "@/auth";
import { Icon } from "@/app/admin/_ui/icons";
import AdminGateNotice from "@/app/admin/appointments/AdminGateNotice";
import { listMakerProjects } from "@/lib/video-maker-store";
import type { MakerProject } from "@/lib/video-maker-plan";
import VideoMakerManager from "./VideoMakerManager";
import styles from "./videoMaker.module.css";

export const dynamic = "force-dynamic";

export default async function VideoMakerPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  if (!process.env.AUTH_GOOGLE_ID || !process.env.AUTH_GOOGLE_SECRET) {
    return <AdminGateNotice kind="no_provider" />;
  }
  if (adminEmails().length === 0) return <AdminGateNotice kind="no_whitelist" />;
  const { email } = await getAdminCheckArgs();
  if (!email) redirect(`/api/auth/signin?callbackUrl=${encodeURIComponent("/admin/video-maker")}`);
  if (!(await isCurrentUserAdmin())) return <AdminGateNotice kind="not_allowed" email={email} />;

  const { p } = await searchParams;
  let projects: MakerProject[] = [];
  let loadError = "";
  try {
    projects = await listMakerProjects();
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
  }

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.h1}>
          <Icon name="video" size={22} /> 短影音製作
        </h1>
        <p className={styles.lede}>
          把<b>影片範本、影片素材、背景音樂</b>傳上來、寫下需求，到 Claude 對話說一聲，做好的<b>影片與封面</b>會回到這一頁，可以預覽、下載、帶去上架。
          影片是在電腦上剪的，<b>不是按了就自動開始</b>，一定要到 Claude 對話貼那句話。
        </p>
      </header>
      {loadError ? <p className={styles.err}>讀不到資料：{loadError}</p> : null}
      <VideoMakerManager initial={projects} initialId={typeof p === "string" ? p : ""} />
    </div>
  );
}
