/**
 * /admin/deposit-receipt —— 房屋租賃定金收據（現場線上簽名）
 *
 * 照他的 Word 範本（太平洋房屋梧棲店房屋租賃定金收據.docx）：填好內容 → 承租人先簽
 * 「電子文件及電子簽名使用同意聲明書」→ 承租人、仲介方在螢幕上簽收據 → 存成三張圖給雙方留底。
 *
 * ⚠️ **純前端：承租人的個資與簽名不上傳、不進資料庫**，只有仲介方三格記在這台瀏覽器。
 *    規則與聲明書文字在 `src/lib/deposit-receipt.ts`，改完跑 `npm run check:deposit-receipt`。
 */
import { redirect } from "next/navigation";
import { getAdminCheckArgs, isCurrentUserAdmin } from "@/lib/admin-check";
import { adminEmails } from "@/auth";
import { Icon } from "@/app/admin/_ui/icons";
import AdminGateNotice from "@/app/admin/appointments/AdminGateNotice";
import DepositReceiptManager from "./DepositReceiptManager";
import styles from "./depositReceipt.module.css";

export const dynamic = "force-dynamic";

export default async function DepositReceiptPage() {
  if (!process.env.AUTH_GOOGLE_ID || !process.env.AUTH_GOOGLE_SECRET) {
    return <AdminGateNotice kind="no_provider" />;
  }
  if (adminEmails().length === 0) return <AdminGateNotice kind="no_whitelist" />;
  const { email } = await getAdminCheckArgs();
  if (!email) redirect(`/api/auth/signin?callbackUrl=${encodeURIComponent("/admin/deposit-receipt")}`);
  if (!(await isCurrentUserAdmin())) return <AdminGateNotice kind="not_allowed" email={email} />;

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.h1}>
          <Icon name="file" size={22} /> 定金收據（線上簽名）
        </h1>
        <p className={styles.lede}>
          現場填好、承租人在螢幕上簽名，存成圖片雙方各留一份。承租人的資料與簽名只留在這個分頁，<b>不會上傳、不會儲存</b>
          ——存成圖片之前不要關掉或重新整理。
        </p>
      </header>
      <DepositReceiptManager />
    </div>
  );
}
