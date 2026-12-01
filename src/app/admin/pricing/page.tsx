/**
 * /admin/pricing —— 開價速算
 *
 * 2026-12-01 系統擁有者：「賣方問我這間房子的成交行情多少，我輸入地址後可以知道周邊 300 公尺同類型的實價登錄，
 * 次要才是近年周邊 300 公尺其他類型的成交行情，搭配整體市場買賣及稅費計算，我要開出多少價格給他參考。
 * 我需要一個快速產出開價數字的工具，未來要存在手機桌面，客戶問我可以透過地址或社區名稱得到答案。」
 *
 * 這是他自己的工作工具（給客戶自己查的是前台 /estimate）。資料＝內政部實價登錄（lvr_deal）＋民政局門牌座標（lvr_geo）。
 * 規則在 `lib/pricing.ts`（`npm run check:pricing`）、資料庫在 `lib/pricing-data.ts`、畫面在 PricingTool.tsx。
 *
 * 社區名：建案地圖那份建案（名稱＋他親手點的座標），只有梧棲、清水、沙鹿、龍井 —— 跟成交資料的範圍一樣。
 */
import { redirect } from "next/navigation";
import { getAdminCheckArgs, isCurrentUserAdmin } from "@/lib/admin-check";
import { adminEmails } from "@/auth";
import { AREA_LABEL, COORDS, PROJECTS } from "@/data/port-projects";
import type { Community } from "@/lib/garbage-truck";
import { Icon } from "@/app/admin/_ui/icons";
import AdminGateNotice from "@/app/admin/appointments/AdminGateNotice";
import PricingTool from "./PricingTool";
import styles from "./pricing.module.css";

export const dynamic = "force-dynamic";

/** 建案地圖的建案 → 可以搜的社區（有座標的才收；別名另外算一筆） */
function communities(): Community[] {
  const out: Community[] = [];
  const seen = new Set<string>();
  for (const p of PROJECTS) {
    const c = COORDS[p.id];
    if (!c) continue;
    for (const name of [p.name, p.alias]) {
      if (!name || seen.has(`${name}|${p.area}`)) continue;
      seen.add(`${name}|${p.area}`);
      out.push({ name, area: AREA_LABEL[p.area], lat: c.lat, lng: c.lng });
    }
  }
  return out;
}

export default async function PricingPage() {
  if (!process.env.AUTH_GOOGLE_ID || !process.env.AUTH_GOOGLE_SECRET) {
    return <AdminGateNotice kind="no_provider" />;
  }
  if (adminEmails().length === 0) return <AdminGateNotice kind="no_whitelist" />;
  const { email } = await getAdminCheckArgs();
  if (!email) redirect(`/api/auth/signin?callbackUrl=${encodeURIComponent("/admin/pricing")}`);
  if (!(await isCurrentUserAdmin())) return <AdminGateNotice kind="not_allowed" email={email} />;

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.h1}>
          <Icon name="money" size={22} /> 開價速算
        </h1>
        <p className={styles.lede}>打地址或社區名，看周邊 300 公尺同類型的實價登錄，直接給開價數字與屋主實拿。</p>
      </header>
      <PricingTool communities={communities()} />
    </div>
  );
}
