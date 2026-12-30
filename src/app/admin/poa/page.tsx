/**
 * /admin/poa —— 不動產買賣授權書（現場線上簽名）
 *
 * 照店裡的制式表單（授權書.pdf）：填好內容、勾授權事項 → 授權人、代理人各自先簽
 * 「電子文件及電子簽名使用同意聲明書」再簽授權書 → 存成圖片或 PDF。
 *
 * ⚠️ **純前端：授權人、代理人的個資與簽名不上傳、不進資料庫、不存在瀏覽器**。
 *    規則與聲明書文字在 `src/lib/poa.ts`，改完跑 `npm run check:poa`。同事版是 /poa（同一個元件）。
 */
import { redirect } from "next/navigation";
import { getAdminCheckArgs, isCurrentUserAdmin } from "@/lib/admin-check";
import { adminEmails } from "@/auth";
import { Icon } from "@/app/admin/_ui/icons";
import AdminGateNotice from "@/app/admin/appointments/AdminGateNotice";
import styles from "@/app/admin/deposit-receipt/depositReceipt.module.css";
import PoaManager from "./PoaManager";

export const dynamic = "force-dynamic";

export default async function PoaPage() {
  if (!process.env.AUTH_GOOGLE_ID || !process.env.AUTH_GOOGLE_SECRET) {
    return <AdminGateNotice kind="no_provider" />;
  }
  if (adminEmails().length === 0) return <AdminGateNotice kind="no_whitelist" />;
  const { email } = await getAdminCheckArgs();
  if (!email) redirect(`/api/auth/signin?callbackUrl=${encodeURIComponent("/admin/poa")}`);
  if (!(await isCurrentUserAdmin())) return <AdminGateNotice kind="not_allowed" email={email} />;

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.h1}>
          <Icon name="file" size={22} /> 授權書（線上簽名）
        </h1>
        <p className={styles.lede}>
          不動產買賣授權書：現場填好，授權人與代理人在螢幕上簽名，存成圖片或 PDF。雙方的資料與簽名只留在這個分頁，<b>不會上傳、不會儲存</b>
          ——存檔之前不要關掉或重新整理。
        </p>
      </header>
      <PoaManager />
    </div>
  );
}
