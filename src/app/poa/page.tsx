/**
 * /poa —— 授權書（線上簽名）（給店裡同事用的版本，2026-12-30）
 *
 * 他說「這份檔案也做到後台跟同事工具裡，一樣要可以線上簽名」。跟後台 /admin/poa 是**同一個元件**（PoaManager），
 * 改版、改聲明書文字兩邊一起變。
 *
 * 要先從個人的入口連結 /team 進來過（認入口的 cookie，lib/team-hub.ts）；停用的同事開不了。
 * 工具本身純前端：授權人、代理人的個資與簽名不上傳、不碰資料庫、不存在瀏覽器。
 *
 * ⚠️ 不放進任何選單、不進 sitemap、noindex —— 是給同事的工具，不是給客戶的頁面。
 * ⚠️ 元件的顏色吃後台的 `--adm-*` 變數，這裡沿用定金收據同事版補的那一份（deposit-receipt/teamReceipt.module.css）；
 *    元件用到新的 --adm-* 變數時那裡也要補（變數沒定義不會報錯，顏色會整個不見）。
 */
import type { Metadata } from "next";
import Link from "next/link";
import PoaManager from "@/app/admin/poa/PoaManager";
import styles from "@/app/deposit-receipt/teamReceipt.module.css";
import { OWNER } from "@/config/owner";
import { TEAM_HUB_SHORT_NAME } from "@/config/team-tools";
import { currentTeamMember } from "@/lib/team-hub";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "授權書（線上簽名）",
  applicationName: "授權書",
  description: "不動產買賣授權書：現場填好，授權人與代理人在螢幕上簽名，存成圖片或 PDF。",
  robots: { index: false, follow: false },
};

export default async function TeamPoaPage() {
  let allowed = false;
  let down = false;
  try {
    allowed = Boolean(await currentTeamMember());
  } catch {
    down = true;
  }
  if (!allowed) {
    return (
      <div className={styles.page}>
        <div className={styles.locked}>
          <h1 className={styles.h1}>授權書（線上簽名）</h1>
          {down ? (
            <p>系統暫時連不上，請稍後再開一次。</p>
          ) : (
            <>
              <p>
                這是店內工具，請從你的<b>「{TEAM_HUB_SHORT_NAME}」入口</b>進來（{OWNER.alias}傳給你的那條個人連結）。這台裝置開過一次入口，之後這一頁就能直接開。
              </p>
              <Link className={styles.lockedBtn} href="/team">
                到{TEAM_HUB_SHORT_NAME}入口
              </Link>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.h1}>授權書（線上簽名）</h1>
        <p className={styles.lede}>
          不動產買賣授權書：現場填好，授權人與代理人在螢幕上簽名，存成圖片或 PDF。雙方的資料與簽名只留在你這台裝置的這個分頁，<b>不會上傳、不會儲存</b>
          ——存檔之前不要關掉或重新整理。
        </p>
      </header>
      <PoaManager />
    </div>
  );
}
