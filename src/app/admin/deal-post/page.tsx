/**
 * /admin/deal-post —— 成交文
 *
 * 每次成交後要在 FB 粉專發一篇成交文（2026-12-21 他要的）：
 *  ① 他打一段敘述 → 這頁出固定指令，他貼進自己的 ChatGPT 拿文案（免費路線，同照片美化）。
 *  ② 他傳跟客戶的合照 → 瀏覽器畫一張 1080×1080 的海報，只印「區域／社區名／成交年月」。
 *
 * ⚠️ 純前端：合照不上傳、不進資料庫（照片裡有客戶的臉）。規則在 `src/lib/deal-post.ts`，改完跑 `npm run check:deal-post`。
 */
import { redirect } from "next/navigation";
import { getAdminCheckArgs, isCurrentUserAdmin } from "@/lib/admin-check";
import { adminEmails } from "@/auth";
import { Icon } from "@/app/admin/_ui/icons";
import AdminGateNotice from "@/app/admin/appointments/AdminGateNotice";
import { OWNER, SOCIAL } from "@/config/owner";
import type { OwnerInfo } from "@/lib/deal-post";
import DealPostManager from "./DealPostManager";
import styles from "./dealPost.module.css";

export const dynamic = "force-dynamic";

export default async function DealPostPage() {
  if (!process.env.AUTH_GOOGLE_ID || !process.env.AUTH_GOOGLE_SECRET) {
    return <AdminGateNotice kind="no_provider" />;
  }
  if (adminEmails().length === 0) return <AdminGateNotice kind="no_whitelist" />;
  const { email } = await getAdminCheckArgs();
  if (!email) redirect(`/api/auth/signin?callbackUrl=${encodeURIComponent("/admin/deal-post")}`);
  if (!(await isCurrentUserAdmin())) return <AdminGateNotice kind="not_allowed" email={email} />;

  const owner: OwnerInfo = {
    name: OWNER.name,
    alias: OWNER.alias,
    title: OWNER.title,
    company: OWNER.company,
    phone: OWNER.phone,
    // 官方帳號 ID 就是加好友網址的最後一段（@a8865）。
    lineId: SOCIAL.line.split("/").pop() ?? "",
  };

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.h1}>
          <Icon name="celebrate" size={22} /> 成交文
        </h1>
        <p className={styles.lede}>
          成交後發粉專用：打一段敘述拿 FB 文案，傳一張合照出正方形海報。合照<b>不會上傳</b>到官網，海報在你的瀏覽器裡直接畫好。
        </p>
      </header>
      <DealPostManager owner={owner} />
    </div>
  );
}
