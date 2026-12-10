/**
 * /admin/storyboard —— 開箱介紹詞（2026-12-09 同日由「拍攝分鏡」改主軸，路由沒改名）
 *
 * 開一個案子 → 上傳全室的照片／影片（影片在瀏覽器裡截畫面，影片本身不上傳）
 * → 到 Claude 對話說一聲 → 每個場景五種介紹詞（各 50 字上下，12/10 他從 30–50 改的）寫回這一頁。
 *
 * 規則與流程：`src/lib/shoot-plan.ts` 檔頭。資料：表 `shoot_project`／`shoot_frame`（`lib/shoot-store.ts`）。
 * Claude 那一側：`npm run storyboard -- list|pull|push`（scripts/storyboard.mjs）。
 */
import { redirect } from "next/navigation";
import { getAdminCheckArgs, isCurrentUserAdmin } from "@/lib/admin-check";
import { adminEmails } from "@/auth";
import { Icon } from "@/app/admin/_ui/icons";
import AdminGateNotice from "@/app/admin/appointments/AdminGateNotice";
import { listShootProjects } from "@/lib/shoot-store";
import type { ProjectView } from "@/lib/shoot-plan";
import StoryboardManager from "./StoryboardManager";
import styles from "./storyboard.module.css";

export const dynamic = "force-dynamic";

export default async function StoryboardPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  if (!process.env.AUTH_GOOGLE_ID || !process.env.AUTH_GOOGLE_SECRET) {
    return <AdminGateNotice kind="no_provider" />;
  }
  if (adminEmails().length === 0) return <AdminGateNotice kind="no_whitelist" />;
  const { email } = await getAdminCheckArgs();
  if (!email) redirect(`/api/auth/signin?callbackUrl=${encodeURIComponent("/admin/storyboard")}`);
  if (!(await isCurrentUserAdmin())) return <AdminGateNotice kind="not_allowed" email={email} />;

  const { p } = await searchParams;
  let projects: ProjectView[] = [];
  let loadError = "";
  try {
    projects = await listShootProjects();
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
  }

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.h1}>
          <Icon name="camera" size={22} /> 開箱介紹詞
        </h1>
        <p className={styles.lede}>
          把房子全室的照片或影片一次傳上來，回來每個場景都有 <b>五種版本的介紹詞</b>（兩句口語、三句專業，每句 50 字上下），挑順口的念。
          影片只會在你的手機裡截幾張畫面傳上來，<b>影片本身不上傳</b>。
        </p>
      </header>
      {loadError ? <p className={styles.err}>讀不到資料：{loadError}</p> : null}
      <StoryboardManager initial={projects} initialId={typeof p === "string" ? p : ""} />
    </div>
  );
}
