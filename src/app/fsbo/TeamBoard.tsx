"use client";
/**
 * 自售屋主認領（同事版）的畫面：卡片牆＋三個分頁（還沒人打／我的／別人在打）。
 *
 * - 認領成功卡片會離開這個分頁，所以成功訊息用底部浮條（印在卡片上會跟著消失）；失敗訊息印在那張卡片上。
 * - 行政區下拉從資料算，不列 0 筆的區。
 * - 照片是 591 圖床的網址直接顯示；載不到（防盜連、物件下架）就換成沒有照片的版型，不留破圖。
 * - 只能 import lib/fsbo-text.ts（lib/fsbo.ts 有 Prisma）。
 */
import { useEffect, useMemo, useState, useTransition } from "react";
import { Icon } from "@/app/admin/_ui/icons";
import {
  teamClaimAction,
  teamDismissAction,
  teamNoteAction,
  teamPhoneAction,
  teamReleaseAction,
  teamResultAction,
} from "@/lib/actions/fsbo-team";
import { FSBO_RESULT_OPTIONS, FSBO_STATUS_LABEL, siteLabelOfUrl, telHref, type FsboStatus } from "@/lib/fsbo-text";
import styles from "./fsbo-team.module.css";

export type TeamBucket = "open" | "mine" | "others";

export type TeamItem = {
  id: string;
  url: string;
  title: string;
  area: string;
  priceWan: number | null;
  ping: number | null;
  summary: string;
  imageUrl: string;
  bucket: TeamBucket;
  status: FsboStatus;
  firstSeenDay: string;
  claimedName: string | null;
  claimedDay: string | null;
  hasPhone: boolean;
  /** 只有自己認領的才有值 */
  ownerPhone: string | null;
  note: string;
};

type Msg = { tone: "ok" | "bad"; text: string };

const md = (day: string | null) => (day ? `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}` : "");
const fmtNum = (n: number) => (Number.isInteger(n) ? n.toLocaleString("en-US") : String(n));

function daysAgo(day: string, today: string): string {
  const d = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86400000);
  if (!Number.isFinite(d) || d <= 0) return "今天新增";
  return d === 1 ? "昨天新增" : `${d} 天前新增`;
}

export default function TeamBoard({
  items,
  teamKey,
  myName,
  today,
  updatedDay,
}: {
  items: TeamItem[];
  teamKey: string;
  myName: string;
  today: string;
  updatedDay: string;
}) {
  const [tab, setTab] = useState<TeamBucket>("open");
  const [area, setArea] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [rowMsg, setRowMsg] = useState<Record<string, Msg>>({});
  const [toast, setToast] = useState<Msg | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const counts = useMemo(() => {
    const c: Record<TeamBucket, number> = { open: 0, mine: 0, others: 0 };
    for (const it of items) c[it.bucket] += 1;
    return c;
  }, [items]);

  const inTab = useMemo(() => items.filter((i) => i.bucket === tab), [items, tab]);
  const areas = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of inTab) m.set(it.area || "未分區", (m.get(it.area || "未分區") ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [inTab]);
  const areaActive = areas.some(([a]) => a === area) ? area : "";
  const shown = areaActive ? inTab.filter((i) => (i.area || "未分區") === areaActive) : inTab;

  const TABS: { key: TeamBucket; label: string }[] = [
    { key: "open", label: "還沒人打" },
    { key: "mine", label: `${myName}的` },
    { key: "others", label: "別人在打" },
  ];

  function say(id: string, msg: Msg | null) {
    setRowMsg((m) => {
      const next = { ...m };
      if (msg) next[id] = msg;
      else delete next[id];
      return next;
    });
  }

  /** moved＝成功後卡片會離開目前分頁 → 訊息改放底部浮條 */
  function run(id: string, job: () => Promise<{ ok: boolean; error?: string }>, okText: string, moved: boolean) {
    setBusy(id);
    say(id, null);
    startTransition(async () => {
      try {
        const r = await job();
        if (!r.ok) say(id, { tone: "bad", text: r.error ?? "沒有成功，請再按一次" });
        else if (moved) setToast({ tone: "ok", text: okText });
        else say(id, { tone: "ok", text: okText });
      } catch {
        say(id, { tone: "bad", text: "連線失敗，請再按一次" });
      } finally {
        setBusy(null);
      }
    });
  }

  return (
    <>
      <header className={styles.top}>
        <div>
          <h1 className={styles.h1}>自售屋主認領</h1>
          <p className={styles.sub}>
            先按「我來打」再打電話，其他人才知道這件有人接了。
            {updatedDay && <> 資料 {md(updatedDay)} 更新。</>}
          </p>
        </div>
      </header>

      <div className={styles.tabs} role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={tab === t.key ? styles.tabOn : styles.tab}
            onClick={() => setTab(t.key)}
          >
            {t.label} <b>{counts[t.key]}</b>
          </button>
        ))}
        {areas.length > 1 && (
          <select className={styles.select} value={areaActive} onChange={(e) => setArea(e.target.value)} aria-label="行政區">
            <option value="">全部行政區</option>
            {areas.map(([a, n]) => (
              <option key={a} value={a}>
                {a}（{n}）
              </option>
            ))}
          </select>
        )}
      </div>

      {shown.length === 0 ? (
        <p className={styles.empty}>
          {tab === "open"
            ? "目前沒有還沒人打的物件，等下一次更新。"
            : tab === "mine"
              ? "你還沒有認領任何一件。到「還沒人打」按「我來打」，那一件就會出現在這裡。"
              : "目前沒有別人正在打的物件。"}
        </p>
      ) : (
        <ul className={styles.grid}>
          {shown.map((it) => (
            <Card
              key={it.id}
              it={it}
              today={today}
              busy={busy === it.id}
              msg={rowMsg[it.id]}
              onClaim={() => run(it.id, () => teamClaimAction(teamKey, it.id), `接下來了，這一件移到「${myName}的」。`, true)}
              onDismiss={(s) => run(it.id, () => teamDismissAction(teamKey, it.id, s), "標好了，這一件不會再出現在「還沒人打」。", true)}
              onRelease={() => run(it.id, () => teamReleaseAction(teamKey, it.id), "放回「還沒人打」了。", true)}
              onResult={(s) => run(it.id, () => teamResultAction(teamKey, it.id, s), `改成「${FSBO_STATUS_LABEL[s]}」了`, false)}
              onPhone={(raw) => run(it.id, () => teamPhoneAction(teamKey, it.id, raw), "電話存好了", false)}
              onNote={(v) => run(it.id, () => teamNoteAction(teamKey, it.id, v), "紀錄存好了", false)}
            />
          ))}
        </ul>
      )}

      {toast && (
        <p className={toast.tone === "ok" ? styles.toast : styles.toastBad} role="status">
          {toast.text}
        </p>
      )}
    </>
  );
}

function Card({
  it,
  today,
  busy,
  msg,
  onClaim,
  onDismiss,
  onRelease,
  onResult,
  onPhone,
  onNote,
}: {
  it: TeamItem;
  today: string;
  busy: boolean;
  msg?: Msg;
  onClaim: () => void;
  onDismiss: (s: "agent" | "gone") => void;
  onRelease: () => void;
  onResult: (s: FsboStatus) => void;
  onPhone: (raw: string) => void;
  onNote: (v: string) => void;
}) {
  const [imgOk, setImgOk] = useState(Boolean(it.imageUrl));
  return (
    <li className={styles.card}>
      <a className={styles.photo} href={it.url} target="_blank" rel="noopener noreferrer" aria-label={`在${siteLabelOfUrl(it.url)}看這個物件`}>
        {imgOk ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={it.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImgOk(false)} />
        ) : (
          <span className={styles.noPhoto}>
            <Icon name="home" />
            點開{siteLabelOfUrl(it.url)}看照片
          </span>
        )}
        <span className={styles.badge}>{siteLabelOfUrl(it.url)}</span>
        {it.bucket === "open" && it.firstSeenDay === today && <span className={styles.badgeNew}>今天新增</span>}
      </a>

      <div className={styles.body}>
        <p className={styles.price}>
          {it.priceWan !== null ? <b>{fmtNum(it.priceWan)} 萬</b> : <b className={styles.priceNone}>開價見{siteLabelOfUrl(it.url)}</b>}
          <span>{it.area || "未分區"}</span>
        </p>
        <h2 className={styles.title}>{it.title || "（沒讀到標題）"}</h2>
        {it.summary && <p className={styles.summary}>{it.summary}</p>}
        <p className={styles.meta}>
          {daysAgo(it.firstSeenDay, today)}
          {it.bucket === "open" && it.hasPhone && "・已有電話"}
        </p>

        {it.bucket === "others" && (
          <p className={styles.who}>
            <Icon name="user" /> {it.claimedName} 在打{it.claimedDay && `（${md(it.claimedDay)} 起）`}
          </p>
        )}

        {it.bucket === "mine" && (
          <MineBox it={it} busy={busy} onPhone={onPhone} onNote={onNote} onResult={onResult} />
        )}

        {msg && <p className={msg.tone === "ok" ? styles.ok : styles.bad}>{msg.text}</p>}

        <div className={styles.actions}>
          <a className={styles.btn} href={it.url} target="_blank" rel="noopener noreferrer">
            看物件
          </a>
          {it.bucket === "open" && (
            <button type="button" className={styles.btnMain} disabled={busy} onClick={onClaim}>
              {busy ? "處理中…" : "我來打"}
            </button>
          )}
          {it.bucket === "mine" && (
            <button type="button" className={styles.btn} disabled={busy} onClick={onRelease}>
              放回去
            </button>
          )}
        </div>
        {it.bucket === "open" && (
          <select
            className={styles.skip}
            value=""
            disabled={busy}
            aria-label="這一件不用打"
            onChange={(e) => {
              const v = e.target.value;
              if (v === "agent" || v === "gone") onDismiss(v);
            }}
          >
            <option value="">這一件不用打…</option>
            <option value="agent">其實是仲介刊的</option>
            <option value="gone">已下架／已售</option>
          </select>
        )}
      </div>
    </li>
  );
}

function MineBox({
  it,
  busy,
  onPhone,
  onNote,
  onResult,
}: {
  it: TeamItem;
  busy: boolean;
  onPhone: (raw: string) => void;
  onNote: (v: string) => void;
  onResult: (s: FsboStatus) => void;
}) {
  const [phoneDraft, setPhoneDraft] = useState("");
  const [editPhone, setEditPhone] = useState(false);
  const [note, setNote] = useState(it.note);
  // 伺服器回來的備註變了（存檔成功）就跟上
  useEffect(() => setNote(it.note), [it.note]);
  useEffect(() => {
    setEditPhone(false);
    setPhoneDraft("");
  }, [it.ownerPhone]);
  const noteDirty = note.trim() !== it.note.trim();

  return (
    <div className={styles.mine}>
      {it.ownerPhone && !editPhone ? (
        <div className={styles.row}>
          <a className={styles.phone} href={telHref(it.ownerPhone)}>
            <Icon name="mobile" /> {it.ownerPhone}
          </a>
          <button type="button" className={styles.link} onClick={() => setEditPhone(true)}>
            改
          </button>
        </div>
      ) : (
        <div className={styles.row}>
          <input
            className={styles.input}
            value={phoneDraft}
            onChange={(e) => setPhoneDraft(e.target.value)}
            placeholder="在物件頁看到屋主電話後貼這裡"
            inputMode="tel"
          />
          <button type="button" className={styles.btnSm} disabled={busy || !phoneDraft.trim()} onClick={() => onPhone(phoneDraft)}>
            存
          </button>
        </div>
      )}

      <label className={styles.label}>
        進度
        <select className={styles.input} value={it.status} disabled={busy} onChange={(e) => onResult(e.target.value as FsboStatus)}>
          {FSBO_RESULT_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {FSBO_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
      </label>

      <textarea
        className={styles.note}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="聯繫紀錄：屋主怎麼說、什麼時候再打"
        rows={2}
      />
      {noteDirty && (
        <button type="button" className={styles.btnSm} disabled={busy} onClick={() => onNote(note)}>
          存紀錄
        </button>
      )}
    </div>
  );
}
