/**
 * /admin/storyboard —— 開箱拍攝分鏡
 *
 * 拍 1 分鐘房屋開箱短影音之前：開一個案子 → 上傳空景（影片在瀏覽器裡截畫面，影片本身不上傳）
 * → 到 Claude 對話說一聲 → 2～3 組拍攝分鏡＋逐字口播稿寫回這一頁，手機拿著照拍。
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
          <Icon name="camera" size={22} /> 開箱拍攝分鏡
        </h1>
        <p className={styles.lede}>
          拍之前先把房子的空景傳上來，回來就有 <b>2～3 組拍攝分鏡＋逐字口播稿</b>，現場拿著手機照拍。
          影片只會在你的手機裡截幾張畫面傳上來，<b>影片本身不上傳</b>。
        </p>
      </header>
      {loadError ? <p className={styles.err}>讀不到資料：{loadError}</p> : null}
      <StoryboardManager initial={projects} initialId={typeof p === "string" ? p : ""} />
    </div>
  );
}
