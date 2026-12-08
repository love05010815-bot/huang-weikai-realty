/**
 * /admin/yield —— 套房投報率試算
 *
 * 隔成套房的透天：填每間月租金＋開價 → 投報率（月租合計 × 12 ÷ 開價），
 * 排成一張 A4 給買方，按「列印／存成 PDF」輸出。每一棟存成一張、可以切換。
 *
 * ⚠️ **純前端、不進資料庫**：存在瀏覽器 localStorage（`suite-yield-v1`）。
 *    算法在 `src/lib/suite-yield.ts`，改完跑 `npm run check:yield`。
 * ⚠️ 備註（雜支費用明細）只照印、不從投報率扣 —— 見 lib 檔頭。
 */
import { redirect } from "next/navigation";
import { getAdminCheckArgs, isCurrentUserAdmin } from "@/lib/admin-check";
import { adminEmails } from "@/auth";
import { Icon } from "@/app/admin/_ui/icons";
import AdminGateNotice from "@/app/admin/appointments/AdminGateNotice";
import YieldManager from "./YieldManager";
import styles from "./yield.module.css";

export const dynamic = "force-dynamic";

export default async function YieldPage() {
  if (!process.env.AUTH_GOOGLE_ID || !process.env.AUTH_GOOGLE_SECRET) {
    return <AdminGateNotice kind="no_provider" />;
  }
  if (adminEmails().length === 0) return <AdminGateNotice kind="no_whitelist" />;
  const { email } = await getAdminCheckArgs();
  if (!email) redirect(`/api/auth/signin?callbackUrl=${encodeURIComponent("/admin/yield")}`);
  if (!(await isCurrentUserAdmin())) return <AdminGateNotice kind="not_allowed" email={email} />;

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.h1}>
          <Icon name="chart" size={22} /> 套房投報率試算
        </h1>
        <p className={styles.lede}>
          填每間套房的月租金和房屋開價，算出投報率，排成一張 A4 存成 PDF 給客戶。
          算法：<b>每月租金合計 × 12 ÷ 開價</b>。
        </p>
      </header>
      <YieldManager />
    </div>
  );
}
