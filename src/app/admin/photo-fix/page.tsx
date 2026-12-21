/**
 * /admin/photo-fix —— 照片美化
 *
 * 房屋照片兩種處理：
 *  ① 去雜物：AI 重畫才做得到，他選免費路線（2026-12-21）→ 這頁出固定指令，他貼進自己的 ChatGPT。
 *  ② 調亮：瀏覽器裡直接算（亮度／對比／白平衡），可一次多張。
 *
 * ⚠️ 純前端：照片不上傳、不進資料庫。規則在 `src/lib/photo-fix.ts`，改完跑 `npm run check:photo-fix`。
 */
import { redirect } from "next/navigation";
import { getAdminCheckArgs, isCurrentUserAdmin } from "@/lib/admin-check";
import { adminEmails } from "@/auth";
import { Icon } from "@/app/admin/_ui/icons";
import AdminGateNotice from "@/app/admin/appointments/AdminGateNotice";
import PhotoFixManager from "./PhotoFixManager";
import styles from "./photoFix.module.css";

export const dynamic = "force-dynamic";

export default async function PhotoFixPage() {
  if (!process.env.AUTH_GOOGLE_ID || !process.env.AUTH_GOOGLE_SECRET) {
    return <AdminGateNotice kind="no_provider" />;
  }
  if (adminEmails().length === 0) return <AdminGateNotice kind="no_whitelist" />;
  const { email } = await getAdminCheckArgs();
  if (!email) redirect(`/api/auth/signin?callbackUrl=${encodeURIComponent("/admin/photo-fix")}`);
  if (!(await isCurrentUserAdmin())) return <AdminGateNotice kind="not_allowed" email={email} />;

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.h1}>
          <Icon name="image" size={22} /> 照片美化
        </h1>
        <p className={styles.lede}>
          房屋照片去雜物、調亮。調亮在這頁直接完成；去雜物用下面的指令交給你自己的 ChatGPT。照片<b>不會上傳</b>到官網。
        </p>
      </header>
      <PhotoFixManager />
    </div>
  );
}
