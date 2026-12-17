/**
 * /fsbo?key=… —— 自售屋主認領（給同事用的那一頁，2026-12-17）
 *
 * 資料是本人在後台 /admin/fsbo 貼進來的 591 屋主自售物件。同事在這裡：
 * 先按「我來打」再打電話 → 那一件就從「還沒人打」移到自己名下，其他人只看得到「○○在打」。
 *
 * 不用登入：金鑰在網址上，**跟買方建檔 /intake 是同一把**（同事不用多記一條、離職停用一次兩邊都失效）。
 * 金鑰不對只給一句「連結無效」。不給搜尋引擎收錄、不放進任何選單。
 *
 * 🔴 送到瀏覽器的資料在這裡就裁好：
 *    - 別人認領的：只給物件本身＋誰在打，**不給電話、不給備註**。
 *    - 別人已經結束的（簽了／婉拒／仲介／下架）：整筆不給。
 *    - 還沒人打的：不給電話（先按「我來打」才看得到，免得兩個人同時打給同一位屋主）。
 */
import type { Metadata } from "next";
import { OWNER } from "@/config/owner";
import { FSBO_OWNER, fsboColleagueId, listFsbo } from "@/lib/fsbo";
import { stripPhones } from "@/lib/fsbo-text";
import { resolveIntakeActor, type IntakeActor } from "@/lib/match/intake-key";
import { taipeiDay } from "@/lib/site-visits";
import TeamBoard, { type TeamItem } from "./TeamBoard";
import styles from "./fsbo-team.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "自售屋主認領",
  applicationName: "自售屋主認領",
  robots: { index: false, follow: false },
  appleWebApp: { title: "自售屋主認領" },
};

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className={styles.page}>
      <div className={styles.invalid}>
        <strong>{title}</strong>
        <br />
        {children}
      </div>
    </div>
  );
}

export default async function FsboTeamPage({ searchParams }: { searchParams: Promise<{ key?: string }> }) {
  const { key } = await searchParams;

  let actor: IntakeActor | null = null;
  try {
    actor = await resolveIntakeActor(key);
  } catch {
    return <Notice title="資料庫暫時連不上">請稍後再開一次。</Notice>;
  }
  if (!actor || !key) {
    return <Notice title="這個連結無效">請跟{OWNER.alias}拿你自己的那一條連結。</Notice>;
  }

  const me = actor.kind === "owner" ? FSBO_OWNER : fsboColleagueId(actor.colleague.id);
  const myName = actor.kind === "owner" ? OWNER.alias : actor.colleague.name;

  let items: TeamItem[] = [];
  let updatedDay = "";
  try {
    const rows = await listFsbo();
    for (const r of rows) {
      if (r.lastSeenDay > updatedDay) updatedDay = r.lastSeenDay;
      const mine = r.status !== "open" && r.claimedBy === me;
      const bucket = r.status === "open" ? "open" : mine ? "mine" : r.status === "contacting" ? "others" : null;
      if (!bucket) continue;
      items.push({
        id: r.id,
        url: r.url,
        // 電話只待在 ownerPhone（認領的人才拿得到）；標題與摘要一律再遮一次 —— 2026-12-17 貼物件頁時電話混進過摘要
        title: stripPhones(r.title),
        area: r.area,
        priceWan: r.priceWan,
        ping: r.ping,
        summary: stripPhones(r.summary),
        imageUrl: r.imageUrl,
        bucket,
        status: r.status,
        firstSeenDay: r.firstSeenDay,
        claimedName: bucket === "open" ? null : mine ? myName : r.claimedName || "同事",
        claimedDay: bucket !== "open" && r.claimedAt ? taipeiDay(r.claimedAt) : null,
        hasPhone: Boolean(r.ownerPhone),
        ownerPhone: mine ? r.ownerPhone : null,
        note: mine ? (r.note ?? "") : "",
      });
    }
  } catch {
    items = [];
    return <Notice title="資料庫暫時連不上">請稍後再開一次。</Notice>;
  }

  return (
    <div className={styles.page}>
      <TeamBoard items={items} teamKey={key} myName={myName} today={taipeiDay()} updatedDay={updatedDay} />
      <p className={styles.foot}>
        {myName}（{OWNER.company}）｜內部工具，請勿外傳這條連結
      </p>
    </div>
  );
}
