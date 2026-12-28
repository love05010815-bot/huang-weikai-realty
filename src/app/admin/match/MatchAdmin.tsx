"use client";
/**
 * 買方配對後台的操作介面：三個分頁（預約看屋／買方／物件同步）。
 *
 * 改狀態走 server action，改完 router.refresh() 重讀 —— 畫面上看到的一律是資料庫真的有的東西。
 * 「立即同步」打 /api/match/sync?force=1&source=…，三個來源各打一次（官網買賣約 10 秒、官網出租約 10 秒、店網約 30–40 秒；那支的函式上限 60 秒，
 * 所以不能一次跑兩個），跑完也 refresh。
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CHIP, CIS, cisCard, type ChipTone } from "@/app/admin/_components/cis";
import { MATCH, PACIFIC_STORES, VIEWING_STATUS } from "@/config/match";
import { deleteBuyerAction, rotateIntakeKeyAction, setViewingStatusAction } from "@/lib/actions/match";
import { lineText, type LineVia } from "@/lib/match/line-via";
import { SOURCE_LABEL, type Source } from "@/lib/match/merge";
import type { SyncJob, SyncSummary } from "@/lib/match/sync";
import type { IntakeColleagueRow } from "@/lib/match/intake";
import styles from "./match-admin.module.css";

export type AdminViewing = {
  id: string;
  code: string;
  listingId: string;
  listingTitle: string;
  /** 這筆預約包含的全部物件標題；一次預約多間時後台要看得到是哪幾間 */
  listingTitles: string[];
  listingArea: string;
  listingPrice: number;
  /** 第一間是買賣還是出租（2026-10-26）：價格寫「萬」還是「元／月」 */
  listingDeal: "sale" | "rent";
  name: string;
  phone: string;
  preferredAt: string;
  note: string;
  status: string;
  agentNote: string;
  lineUserId: string | null;
  buyerDisplayName: string | null;
  createdAt: string | null;
};

export type AdminBuyer = {
  id: string;
  displayName: string | null;
  name: string | null;
  phone: string | null;
  linked: boolean;
  followed: boolean;
  notify: boolean;
  summary: string | null;
  /** 專員自己記的備註（代客建檔時填的） */
  note: string;
  /** 客人的 LINE 是加私人的還是官方的、他的 LINE 名稱（代客建檔時手動記的，跟 linked 無關） */
  lineVia: LineVia | "";
  lineName: string;
  updatedAt: string | null;
};

export type AdminListing = {
  id: string;
  /** 哪家店的（PACIFIC_STORES 的店名；對不到就是店碼） */
  store: string;
  title: string;
  area: string;
  price: number;
  rooms: number;
  size: number;
  type: string;
  status: "available" | "hidden";
  sourceUrl: string;
  /** 買賣／出租（2026-10-26）：出租的 price 是元／月 */
  deal: "sale" | "rent";
  syncedAt: string | null;
};

type Tab = "viewings" | "buyers" | "colleagues" | "sync";

const STATUS_TONE: Record<string, ChipTone> = {
  pending: "neutral",
  linked: "info",
  confirmed: "success",
  done: "success",
  cancelled: "danger",
};

function fmt(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("zh-TW", { hour12: false, timeZone: "Asia/Taipei", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function Chip({ tone, children }: { tone: ChipTone; children: React.ReactNode }) {
  const c = CHIP[tone];
  return (
    <span style={{ display: "inline-block", padding: "2px 8px", borderRadius: 999, fontSize: 12, fontWeight: 600, background: c.bg, color: c.color, border: `1px solid ${c.border}` }}>
      {children}
    </span>
  );
}

/** 一個來源最近一次同步的結果，濃縮成一行 */
function syncText(s: SyncSummary): string {
  if (!s.ran) return `沒有跑：${s.reason}`;
  if (!s.ok) return `上次同步失敗（${fmt(s.at ?? null)}）：${s.reason}`;
  const stores = s.stores
    ? `；各店 ${Object.entries(s.stores)
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `${PACIFIC_STORES[k]?.name ?? k} ${v}`)
        .join("、")}`
    : "";
  return (
    `上次同步 ${fmt(s.at ?? null)}：來源 ${s.total} 筆、收 ${s.fetched} 筆` +
    (s.skipped ? `（另 ${s.skipped} 筆官網已有、讓給官網）` : "") +
    `，新增 ${s.added}、更新 ${s.updated}、下架 ${s.hidden}` +
    (s.removedLegacy ? `、清掉舊格式 ${s.removedLegacy}` : "") +
    (s.priceChanged ? `、價格異動 ${s.priceChanged}` : "") +
    (s.priceChangeSkipped && s.priceChanged ? "（異動筆數異常，沒有發價格通知）" : "") +
    (s.complete === false ? "（這次沒抓完整，未做下架判斷）" : "") +
    (s.notifiedBuyers ? `，推播 ${s.notifiedBuyers} 位買方` : "") +
    (s.baseline ? "（第一次建立基準，不推播）" : "") +
    `，${Math.round((s.ms ?? 0) / 1000)} 秒` +
    stores
  );
}

export default function MatchAdmin({
  intakeUrl,
  viewings,
  buyers,
  colleagues,
  listings,
  counts,
  lastSync,
}: {
  viewings: AdminViewing[];
  buyers: AdminBuyer[];
  /** 同事名單（跟本人建檔頁的「同事」同一份；2026-10-20 他說要同步到後台） */
  colleagues: IntakeColleagueRow[];
  listings: AdminListing[];
  counts: { available: number; hidden: number; rentAvailable: number };
  /** 兩個來源與補土地類別，各自最近一次的結果 */
  lastSync: Record<SyncJob, SyncSummary | null>;
  /** 手機快速建檔連結（不用登入；見 lib/match/intake-key.ts） */
  intakeUrl: string;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("viewings");
  const [msg, setMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncingSource, setSyncingSource] = useState<SyncJob | null>(null);
  const [syncResult, setSyncResult] = useState<Partial<Record<SyncJob, SyncSummary>>>({});

  // 從買方子頁按「← 買方配對」回來要落在「買方」那一頁，不然每次都得再點一次
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t === "viewings" || t === "buyers" || t === "colleagues" || t === "sync") setTab(t);
  }, []);

  async function changeStatus(id: string, status: string) {
    setBusyId(id);
    setMsg(null);
    const r = await setViewingStatusAction(id, status);
    setBusyId(null);
    if (!r.ok) {
      setMsg(r.error ?? "更新失敗");
      return;
    }
    if (status === "confirmed" || status === "cancelled") setMsg(r.notified ? "已更新，並已推播通知買方" : "已更新（買方沒綁 LINE 或推播失敗，請自行聯繫）");
    router.refresh();
  }

  async function runSync() {
    setSyncing(true);
    setMsg(null);
    try {
      // 三個來源各跑一次（官網兩種各約 10 秒、店網 30–40 秒）；一起跑會撞到函式 60 秒的上限。最後再補一次土地類別。
      for (const source of ["pacific", "pacific_rent", "houseol"] as const) {
        setSyncingSource(source);
        const res = await fetch(`/api/match/sync?force=1&source=${source}`, { cache: "no-store" });
        const data = (await res.json()) as SyncSummary;
        setSyncResult((prev) => ({ ...prev, [source]: data }));
      }
      setSyncingSource("land");
      const landRes = await fetch("/api/match/sync?force=1&job=land", { cache: "no-store" });
      const landData = (await landRes.json()) as SyncSummary;
      setSyncResult((prev) => ({ ...prev, land: landData }));
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
      setSyncingSource(null);
    }
  }

  async function copyIntake() {
    try {
      await navigator.clipboard.writeText(intakeUrl);
      setMsg("快速建檔連結已複製。傳到自己的 LINE，用手機打開後「加入主畫面」，以後一按就能記。");
    } catch {
      setMsg("這個瀏覽器不讓我複製，請自己選取連結文字複製。");
    }
  }

  async function rotateIntake() {
    if (!window.confirm("重新產生後，舊的快速建檔連結立刻失效（手機桌面那個要重新加）。確定？")) return;
    const r = await rotateIntakeKeyAction();
    setMsg(r.ok ? "已重新產生，下面是新的連結。" : (r.error ?? "重新產生失敗"));
    router.refresh();
  }

  /** 清單上直接刪（2026-10-14 他要的）：跟買方詳情頁同一支 action，名下有預約的會被擋下來 */
  async function removeBuyer(b: AdminBuyer) {
    const who = b.name ?? b.displayName ?? b.phone ?? "這筆買方";
    if (!window.confirm(`確定刪掉「${who}」？名下有預約的話不會刪。這個動作不能復原。`)) return;
    setBusyId(b.id);
    setMsg(null);
    const r = await deleteBuyerAction(b.id);
    setBusyId(null);
    setMsg(r.ok ? `已刪掉「${who}」。` : (r.error ?? "刪除失敗"));
    if (r.ok) router.refresh();
  }

  const tabBtn = (key: Tab, label: string, count: number) => (
    <button
      type="button"
      onClick={() => setTab(key)}
      style={{
        padding: "8px 14px",
        borderRadius: 999,
        border: `1px solid ${tab === key ? CIS.blue : CIS.cardBorder}`,
        background: tab === key ? "rgba(var(--adm-brand-rgb), 0.16)" : "transparent",
        color: tab === key ? CIS.text : CIS.textSub,
        fontWeight: 600,
        fontSize: 13,
        cursor: "pointer",
      }}
    >
      {label} <span style={{ color: CIS.textMute }}>{count}</span>
    </button>
  );


  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
        {tabBtn("viewings", "預約看屋", viewings.length)}
        {tabBtn("buyers", "買方", buyers.length)}
        {tabBtn("colleagues", "同事", colleagues.length)}
        {tabBtn("sync", "物件同步", counts.available)}
      </div>
      {msg && (
        <p style={{ margin: "0 0 12px", padding: "10px 12px", borderRadius: CIS.radiusSm, background: CIS.bgSoft, border: `1px solid ${CIS.cardBorder}`, fontSize: 13 }}>{msg}</p>
      )}

      {tab === "viewings" && (
        <div style={cisCard} className={styles.wrap}>
          <p style={{ margin: 0, padding: "12px 14px", color: CIS.textMute, fontSize: 12 }}>
            狀態改成「已確認」或「已取消」會自動推播通知已綁定 LINE 的買方。新預約會同時通知你的 LINE、Email 與 admin 群。
            <br />
            這一頁不是必經之路：收到 LINE 通知後，直接在那則通知的聊天室回「已確認」就會做一樣的事。
          </p>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>編號</th>
                <th>物件</th>
                <th>希望時間</th>
                <th>姓名／電話</th>
                <th>LINE</th>
                <th>狀態</th>
                <th>備註</th>
                <th>建立</th>
              </tr>
            </thead>
            <tbody>
              {viewings.length === 0 && (
                <tr>
                  <td colSpan={8} className={styles.empty}>
                    還沒有預約。買方在 /match 預約後會出現在這裡。
                  </td>
                </tr>
              )}
              {viewings.map((v) => (
                <tr key={v.id}>
                  <td>
                    <b>{v.code}</b>
                  </td>
                  <td>
                    {v.listingTitles.length > 1 ? (
                      <>
                        <Chip tone="info">共 {v.listingTitles.length} 間</Chip>
                        <div style={{ marginTop: 4, color: CIS.textSub, fontSize: 12, lineHeight: 1.7 }}>
                          {v.listingTitles.map((t, i) => (
                            <div key={`${t}-${i}`}>
                              {i + 1}. {t}
                            </div>
                          ))}
                        </div>
                      </>
                    ) : (
                      <>
                        {v.listingTitle}
                        <div style={{ color: CIS.textMute, fontSize: 12 }}>
                          {v.listingArea}
                          {v.listingPrice ? ` · ${v.listingPrice.toLocaleString("zh-TW")} ${v.listingDeal === "rent" ? "元／月" : "萬"}` : ""}
                        </div>
                      </>
                    )}
                  </td>
                  <td>{v.preferredAt}</td>
                  <td>
                    {v.name}
                    <div style={{ color: CIS.textSub, fontSize: 12 }}>
                      <a href={`tel:${v.phone}`} style={{ color: "inherit" }}>
                        {v.phone}
                      </a>
                    </div>
                  </td>
                  <td>{v.lineUserId ? <Chip tone="success">✔ {v.buyerDisplayName ?? "已綁定"}</Chip> : <Chip tone="neutral">未綁定</Chip>}</td>
                  <td>
                    <select className={styles.select} value={v.status} disabled={busyId === v.id} onChange={(e) => changeStatus(v.id, e.target.value)}>
                      {Object.entries(VIEWING_STATUS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <div style={{ marginTop: 4 }}>
                      <Chip tone={STATUS_TONE[v.status] ?? "neutral"}>{VIEWING_STATUS[v.status] ?? v.status}</Chip>
                    </div>
                  </td>
                  <td style={{ color: CIS.textSub, fontSize: 12, maxWidth: 220 }}>{v.note || "—"}</td>
                  <td style={{ color: CIS.textMute, fontSize: 12, whiteSpace: "nowrap" }}>{fmt(v.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "buyers" && (
        <div style={cisCard} className={styles.wrap}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "12px 14px 0", flexWrap: "wrap" }}>
            <span style={{ color: CIS.textSub, fontSize: 13 }}>在外面接到買方來電 → 按右邊記下來，存好直接把配對結果傳給他。</span>
            <Link
              href="/admin/match/buyers/new"
              style={{ padding: "10px 16px", borderRadius: 12, background: CIS.blueDeep, color: "#fff", fontWeight: 700, fontSize: 14, textDecoration: "none", whiteSpace: "nowrap" }}
            >
              ＋ 新增買方
            </Link>
          </div>
          {/* 手機快速建檔：不用登入，連結本身就是鑰匙。他要加到手機桌面用 */}
          <div style={{ margin: "12px 14px 0", padding: "10px 12px", borderRadius: CIS.radiusSm, background: CIS.bgSoft, border: `1px solid ${CIS.cardBorder}` }}>
            <div style={{ fontSize: 12, color: CIS.textMute, marginBottom: 4 }}>📱 手機快速建檔連結（不用登入，加到手機桌面一按就能記；連結外流就按「重新產生」）</div>
            <div style={{ fontSize: 12, color: CIS.textSub, wordBreak: "break-all", userSelect: "all" }}>{intakeUrl}</div>
            <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
              <button type="button" onClick={copyIntake} style={{ padding: "8px 12px", borderRadius: 10, border: `1px solid ${CIS.cardBorder}`, background: "transparent", color: CIS.text, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>
                複製連結
              </button>
              <button type="button" onClick={rotateIntake} style={{ padding: "8px 12px", borderRadius: 10, border: `1px solid ${CIS.cardBorder}`, background: "transparent", color: CIS.textSub, fontSize: 13, cursor: "pointer" }}>
                重新產生（舊的立刻失效）
              </button>
            </div>
          </div>
          <p style={{ margin: 0, padding: "12px 14px", color: CIS.textMute, fontSize: 12 }}>
            留過條件的買方，點姓名進去看配對結果、傳給客戶。有綁 LINE 的，新物件同步進來時會自動收到推播（每次同步最多 {MATCH.maxNotifyBuyersPerSync} 位）。
            買方在 LINE 回「停止通知」會標成已關閉通知，封鎖官方帳號則標成已封鎖，兩種都不再推播。
            官方帳號認得的關鍵字：找房／修改條件／我的預約／停止通知／恢復通知。
          </p>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>LINE</th>
                <th>姓名／電話</th>
                <th>購屋條件</th>
                <th>更新</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {buyers.length === 0 && (
                <tr>
                  <td colSpan={5} className={styles.empty}>
                    還沒有買方留條件。
                  </td>
                </tr>
              )}
              {buyers.map((b) => (
                <tr key={b.id}>
                  <td>
                    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                      {b.linked ? <Chip tone={b.followed ? "success" : "warn"}>✔ {b.displayName ?? "已綁定"}</Chip> : <Chip tone="neutral">未綁定</Chip>}
                      {b.linked && !b.followed && <Chip tone="warn">已封鎖</Chip>}
                      {b.linked && b.followed && !b.notify && <Chip tone="neutral">已關閉通知</Chip>}
                      {lineText(b.lineVia, b.lineName) && <Chip tone="info">💬 {lineText(b.lineVia, b.lineName)}</Chip>}
                    </div>
                  </td>
                  <td>
                    <Link href={`/admin/match/buyers/${b.id}`} style={{ color: CIS.text, fontWeight: 700, textDecoration: "underline", textUnderlineOffset: 3 }}>
                      {b.name ?? b.displayName ?? "（未填姓名）"}
                    </Link>
                    <div style={{ color: CIS.textSub, fontSize: 12 }}>{b.phone ?? ""}</div>
                  </td>
                  <td style={{ color: CIS.textSub, fontSize: 13 }}>
                    {b.summary ?? "—"}
                    {b.note && <div style={{ color: CIS.textMute, fontSize: 12, marginTop: 2, whiteSpace: "pre-wrap" }}>📝 {b.note}</div>}
                  </td>
                  <td style={{ color: CIS.textMute, fontSize: 12, whiteSpace: "nowrap" }}>{fmt(b.updatedAt)}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <div style={{ display: "flex", gap: 6 }}>
                      <Link href={`/admin/match/buyers/${b.id}?edit=1`} style={{ padding: "6px 10px", borderRadius: 8, border: `1px solid ${CIS.cardBorder}`, color: CIS.text, fontSize: 12, textDecoration: "none" }}>
                        編輯
                      </Link>
                      <button
                        type="button"
                        onClick={() => removeBuyer(b)}
                        disabled={busyId === b.id}
                        style={{ padding: "6px 10px", borderRadius: 8, border: `1px solid ${CIS.cardBorder}`, background: "transparent", color: "#ff8a80", fontSize: 12, cursor: "pointer" }}
                      >
                        {busyId === b.id ? "刪除中…" : "刪除"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 2026-12-28 他說「同事連結改到後台同事工具入口裡面」：名單管理搬到 /admin/team。分頁留著指路，免得他照舊習慣點進來撲空。 */}
      {tab === "colleagues" && (
        <div style={{ ...cisCard, padding: 16 }}>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>同事名單搬家了</div>
          <p style={{ margin: "0 0 12px", fontSize: 13, color: CIS.textSub, lineHeight: 1.8 }}>
            新增同事、複製連結、停用（離職）、重新產生連結，現在都在「同事工具入口」。目前 {colleagues.length} 位同事的資料都還在，沒有變。
          </p>
          <a href="/admin/team" style={{ display: "inline-block", padding: "9px 16px", borderRadius: 10, background: CIS.blue, color: "#fff", fontSize: 14, fontWeight: 700, textDecoration: "none" }}>
            到同事工具入口
          </a>
        </div>
      )}

      {tab === "sync" && (
        <div>
          <div style={{ ...cisCard, padding: 16, marginBottom: 14 }}>
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 700 }}>
                  在售 {counts.available} 戶 · 出租中 {counts.rentAvailable} 戶 · 已下架 {counts.hidden} 戶
                </div>
                <div style={{ color: CIS.textMute, fontSize: 12, marginTop: 4 }}>
                  來源：太平洋官網海線 {Object.keys(PACIFIC_STORES).length} 家店（{Object.values(PACIFIC_STORES).map((s) => s.name).join("、")}）的買賣與出租物件
                  ＋ 愛屋店網 storeid {MATCH.houseolStoreId}（只補梧棲店官網沒上架的）。三個來源輪流、各每 {MATCH.syncIntervalMin} 分鐘自動同步一次。
                  出租物件只在租屋快搜（/match?deal=rent）與 /rent/編號 出現，不配對給買方、不推播。
                </div>
                {(["pacific", "pacific_rent", "houseol"] as const).map((source) => {
                  const s = syncResult[source] ?? lastSync[source];
                  return (
                    <div key={source} style={{ color: CIS.textSub, fontSize: 13, marginTop: 8 }}>
                      <strong>{SOURCE_LABEL[source]}</strong>：{s ? syncText(s) : "還沒同步過"}
                    </div>
                  );
                })}
                {(() => {
                  const s = syncResult.land ?? lastSync.land;
                  return (
                    <div style={{ color: CIS.textSub, fontSize: 13, marginTop: 8 }}>
                      <strong>土地類別（愛屋物件頁）</strong>：{s ? (s.ok ? `上次 ${fmt(s.at ?? null)}：${s.reason ?? ""}` : `上次失敗（${fmt(s.at ?? null)}）：${s.reason}`) : "還沒補過"}
                    </div>
                  );
                })()}
              </div>
              <button
                type="button"
                onClick={runSync}
                disabled={syncing}
                style={{ padding: "10px 18px", borderRadius: CIS.radiusSm, border: 0, background: CIS.blueDeep, color: "#fff", fontWeight: 700, cursor: syncing ? "default" : "pointer", opacity: syncing ? 0.6 : 1 }}
              >
                {syncing
                  ? `同步中（${syncingSource === "land" ? "補土地類別" : syncingSource ? SOURCE_LABEL[syncingSource] : ""}…官網約 25 秒、店網約 30–40 秒、土地約 20 秒）`
                  : "立即同步（三個來源＋土地類別）"}
              </button>
            </div>
          </div>
          <div style={cisCard} className={styles.wrap}>
            <p style={{ margin: 0, padding: "12px 14px", color: CIS.textMute, fontSize: 12 }}>最近同步的 {listings.length} 戶（全部在售物件請看 /match 的配對結果）。</p>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>編號</th>
                  <th>物件</th>
                  <th>區域</th>
                  <th>店</th>
                  <th>總價／租金</th>
                  <th>格局</th>
                  <th>狀態</th>
                  <th>同步</th>
                </tr>
              </thead>
              <tbody>
                {listings.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <a href={l.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ color: CIS.blueSoft }}>
                        {l.id}
                      </a>
                    </td>
                    <td>{l.title}</td>
                    <td>{l.area}</td>
                    <td style={{ whiteSpace: "nowrap", fontSize: 12 }}>{l.store}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{l.price.toLocaleString("zh-TW")} {l.deal === "rent" ? "元／月" : "萬"}</td>
                    <td>
                      {l.rooms} 房 {l.size} 坪 {l.type}
                    </td>
                    <td>{l.status === "available" ? <Chip tone="success">{l.deal === "rent" ? "出租中" : "在售"}</Chip> : <Chip tone="neutral">已下架</Chip>}</td>
                    <td style={{ color: CIS.textMute, fontSize: 12, whiteSpace: "nowrap" }}>{fmt(l.syncedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
