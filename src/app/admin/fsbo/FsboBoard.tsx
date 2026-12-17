"use client";
/**
 * 屋主自售開發的操作介面：貼上區 → 三個分頁（還沒人聯繫／有人在聯繫／已結束）→ 一筆一列。
 *
 * - 每一列的訊息印在那一列（整頁一行訊息等於沒訊息，見記憶 learning_silent_failure_pattern）。
 * - 區域下拉的選項從資料算出來，不列 0 筆的區。
 * - 只能 import lib/fsbo-text.ts（lib/fsbo.ts 有 Prisma）。
 */
import { useEffect, useMemo, useState, useTransition } from "react";
import { Icon } from "@/app/admin/_ui/icons";
import {
  claimFsboAction,
  dismissFsboAction,
  importFsboAction,
  importFsboDetailAction,
  updateFsboInfoAction,
  releaseFsboAction,
  setFsboNoteAction,
  setFsboPhoneAction,
  setFsboResultAction,
} from "@/lib/actions/fsbo";
import { LEAD_AREAS } from "@/config/dev-leads";
import { parseMany } from "@/lib/rival-parser";
import {
  FSBO_RESULT_OPTIONS,
  FSBO_STATUS_LABEL,
  detailIdOf,
  detailToFsbo,
  parseFsboPaste,
  pickDetailImage,
  tabOf,
  telHref,
  type FsboStatus,
  type FsboTab,
} from "@/lib/fsbo-text";
import styles from "./fsbo.module.css";

export type BoardItem = {
  id: string;
  url: string;
  title: string;
  area: string;
  priceWan: number | null;
  ping: number | null;
  summary: string;
  imageUrl: string;
  ownerPhone: string | null;
  note: string;
  status: FsboStatus;
  claimedName: string | null;
  mine: boolean;
  claimedDay: string | null;
  firstSeenDay: string;
  lastSeenDay: string;
};

type Msg = { tone: "ok" | "bad"; text: string };

const LINK_KEY = "fsbo-591-list-url";
const TABS: { key: FsboTab; label: string }[] = [
  { key: "open", label: "還沒人聯繫" },
  { key: "contacting", label: "有人在聯繫" },
  { key: "done", label: "已結束" },
];

const md = (day: string | null) => (day ? `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}` : "");
const fmtNum = (n: number) => (Number.isInteger(n) ? n.toLocaleString("en-US") : String(n));

function is591ListUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return u.protocol === "https:" && (u.hostname === "591.com.tw" || u.hostname.endsWith(".591.com.tw"));
  } catch {
    return false;
  }
}

export default function FsboBoard({ items, today }: { items: BoardItem[]; today: string }) {
  const [tab, setTab] = useState<FsboTab>("open");
  const [area, setArea] = useState("");
  const [pasteMsg, setPasteMsg] = useState<Msg | null>(null);
  const [rowMsg, setRowMsg] = useState<Record<string, Msg>>({});
  const [phoneOpen, setPhoneOpen] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [listUrl, setListUrl] = useState("");
  const [listUrlDraft, setListUrlDraft] = useState("");
  const [editLink, setEditLink] = useState(false);

  useEffect(() => {
    try {
      const v = localStorage.getItem(LINK_KEY) ?? "";
      if (is591ListUrl(v)) {
        setListUrl(v);
        setListUrlDraft(v);
      }
    } catch {
      /* 無痕視窗讀不到就當沒存過 */
    }
  }, []);

  const counts = useMemo(() => {
    const c: Record<FsboTab, number> = { open: 0, contacting: 0, done: 0 };
    for (const it of items) c[tabOf(it.status)] += 1;
    return c;
  }, [items]);
  const newToday = useMemo(() => items.filter((i) => i.status === "open" && i.firstSeenDay === today).length, [items, today]);

  const inTab = useMemo(() => items.filter((i) => tabOf(i.status) === tab), [items, tab]);
  const areas = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of inTab) m.set(it.area || "未分區", (m.get(it.area || "未分區") ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [inTab]);
  // 換分頁後原本選的區在這個分頁沒有資料 → 當作沒選，不要顯示一片空白
  const areaActive = areas.some(([a]) => a === area) ? area : "";
  const shown = areaActive ? inTab.filter((i) => (i.area || "未分區") === areaActive) : inTab;

  function say(id: string, msg: Msg | null) {
    setRowMsg((m) => {
      const next = { ...m };
      if (msg) next[id] = msg;
      else delete next[id];
      return next;
    });
  }

  function run(id: string, job: () => Promise<{ ok: boolean; error?: string }>, okText?: string) {
    setBusy(id);
    say(id, null);
    startTransition(async () => {
      try {
        const r = await job();
        say(id, r.ok ? (okText ? { tone: "ok", text: okText } : null) : { tone: "bad", text: r.error ?? "沒有成功，請再試一次" });
      } catch (e) {
        say(id, { tone: "bad", text: e instanceof Error ? e.message : "連線失敗，請再試一次" });
      } finally {
        setBusy(null);
      }
    });
  }

  function onPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    e.preventDefault();
    const html = e.clipboardData.getData("text/html");
    const text = e.clipboardData.getData("text/plain");

    // 貼的是「單一物件頁」：那一頁的文字裡有物件編號，整頁就是這一筆（頁面上其他連結是推薦物件，不收）
    const detailId = detailIdOf(text);
    if (detailId) {
      const d = detailToFsbo(detailId, parseMany(text)[0] ?? null, text);
      d.image = pickDetailImage(html);
      setPasteMsg({ tone: "ok", text: "讀到一筆物件頁，寫入中…" });
      setBusy("paste");
      startTransition(async () => {
        try {
          const r = await importFsboDetailAction(d, d.phone);
          if (!r.ok) setPasteMsg({ tone: "bad", text: r.error ?? "寫入失敗" });
          else {
            const missing = [!d.title && "標題", d.priceWan === null && "開價", !d.image && "照片", !r.phoneSaved && "電話"].filter(Boolean);
            setPasteMsg({
              tone: "ok",
              text:
                `${r.mode === "added" ? "新增了" : "更新了"}這一筆${d.title ? `「${d.title}」` : `（編號 ${detailId}）`}` +
                `${d.priceWan !== null ? `，開價 ${d.priceWan} 萬` : ""}。` +
                (missing.length ? `沒讀到：${missing.join("、")}——在那一筆按「編輯」可以自己補。` : "標題、開價、照片、電話都帶進來了。"),
            });
          }
        } catch (err) {
          setPasteMsg({ tone: "bad", text: err instanceof Error ? err.message : "連線失敗，請再貼一次" });
        } finally {
          setBusy(null);
        }
      });
      return;
    }

    const parsed = parseFsboPaste(html, text);
    if (parsed.length === 0) {
      setPasteMsg({
        tone: "bad",
        text: html
          ? "貼上的內容裡沒有讀到 591 的出售物件。請在 591 的列表頁或單一物件頁按 Ctrl+A、Ctrl+C 再貼一次。"
          : "這次貼上的只有純文字、沒有連結（手機複製通常會這樣）。請用電腦的 Chrome 開 591 列表，Ctrl+A、Ctrl+C 再貼；或是一行貼一條物件網址。",
      });
      return;
    }
    setPasteMsg({ tone: "ok", text: `讀到 ${parsed.length} 筆，寫入中…` });
    setBusy("paste");
    startTransition(async () => {
      try {
        const r = await importFsboAction(parsed);
        if (!r.ok) setPasteMsg({ tone: "bad", text: r.error ?? "寫入失敗" });
        else {
          setPasteMsg({
            tone: "ok",
            text: `讀到 ${parsed.length} 筆：新增 ${r.added ?? 0} 筆、${r.seen ?? 0} 筆之前就有了。${(r.added ?? 0) > 0 ? "新的排在「還沒人聯繫」最上面。" : ""}`,
          });
          if ((r.added ?? 0) > 0) setTab("open");
        }
      } catch (err) {
        setPasteMsg({ tone: "bad", text: err instanceof Error ? err.message : "連線失敗，請再貼一次" });
      } finally {
        setBusy(null);
      }
    });
  }

  function saveListUrl() {
    const v = listUrlDraft.trim();
    if (v && !is591ListUrl(v)) {
      setPasteMsg({ tone: "bad", text: "這不是 591 的網址（要 https://…591.com.tw 開頭）。" });
      return;
    }
    try {
      if (v) localStorage.setItem(LINK_KEY, v);
      else localStorage.removeItem(LINK_KEY);
    } catch {
      /* 存不了就這次有效 */
    }
    setListUrl(v);
    setEditLink(false);
    setPasteMsg(null);
  }

  return (
    <div className={styles.wrap}>
      <section className={styles.card}>
        <h2 className={styles.h2}>① 開 591 → ② 整頁複製 → ③ 貼在這裡</h2>
        <div className={styles.linkRow}>
          {listUrl && !editLink ? (
            <>
              <a className={styles.primary} href={listUrl} target="_blank" rel="noopener noreferrer">
                <Icon name="externalLink" /> 開啟我的 591 屋主自售列表
              </a>
              <button type="button" className={styles.ghost} onClick={() => setEditLink(true)}>
                換網址
              </button>
            </>
          ) : (
            <>
              <input
                className={styles.input}
                value={listUrlDraft}
                onChange={(e) => setListUrlDraft(e.target.value)}
                placeholder="貼上你在 591 篩好「屋主刊登」那一頁的網址，之後一鍵開啟"
                inputMode="url"
              />
              <button type="button" className={styles.ghost} onClick={saveListUrl}>
                記住
              </button>
            </>
          )}
        </div>
        <textarea
          className={styles.paste}
          value=""
          onChange={() => undefined}
          onPaste={onPaste}
          disabled={busy === "paste"}
          placeholder={"在 591 的列表頁、或某一間的物件頁，按 Ctrl+A（全選）、Ctrl+C（複製），\n然後點這一格按 Ctrl+V。物件頁會把標題、開價、照片、電話一起帶進來。"}
          rows={4}
        />
        {pasteMsg && <p className={pasteMsg.tone === "ok" ? styles.ok : styles.bad}>{pasteMsg.text}</p>}
        <p className={styles.hint}>
          591 不允許程式自動抓資料，所以要你自己複製貼上；重複貼沒關係，看過的不會再加一次，已經有人在聯繫的也不會跳回來。
        </p>
      </section>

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
            {t.label}
            <span className={styles.tabCount}>{counts[t.key]}</span>
            {t.key === "open" && newToday > 0 && <span className={styles.newDot}>今天 +{newToday}</span>}
          </button>
        ))}
        {areas.length > 1 && (
          <select className={styles.select} value={areaActive} onChange={(e) => setArea(e.target.value)} aria-label="區域">
            <option value="">全部區域（{inTab.length}）</option>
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
          {items.length === 0
            ? "還沒有資料。照上面三步把 591 列表貼進來，就會一筆一筆列在這裡。"
            : tab === "open"
              ? "這裡清空了——每一件都有人在聯繫或已經結束。明天早上再貼一次新的列表。"
              : tab === "contacting"
                ? "還沒有人在聯繫的物件。在「還沒人聯繫」按「我聯繫了」就會移到這裡。"
                : "還沒有結束的物件。"}
        </p>
      ) : (
        <ul className={styles.list}>
          {shown.map((it) => {
            const msg = rowMsg[it.id];
            const isBusy = busy === it.id;
            const showPhone = phoneOpen[it.id];
            return (
              <li key={it.id} className={styles.item}>
                <div className={styles.chips}>
                  {it.status === "open" && it.firstSeenDay === today && <span className={styles.chipNew}>今天新增</span>}
                  <span className={styles.chip}>{it.area || "未分區"}</span>
                  {it.status !== "open" && <span className={styles.chipState}>{FSBO_STATUS_LABEL[it.status]}</span>}
                  <span className={styles.days}>
                    {md(it.firstSeenDay)} 進來
                    {it.lastSeenDay !== it.firstSeenDay && `・${md(it.lastSeenDay)} 還在列表上`}
                  </span>
                </div>

                <h3 className={styles.title}>{it.title || "（沒讀到標題——按「編輯」補上）"}</h3>
                <p className={styles.facts}>
                  {it.priceWan !== null && <b>{fmtNum(it.priceWan)} 萬</b>}
                  {it.ping !== null && <span>{fmtNum(it.ping)} 坪</span>}
                </p>
                {it.summary && <p className={styles.summary}>{it.summary}</p>}

                {it.status !== "open" && (
                  <p className={styles.who}>
                    <Icon name="user" /> {it.mine ? "我" : it.claimedName || "有人"}
                    {it.claimedDay && `・${md(it.claimedDay)} 開始`}
                  </p>
                )}

                <div className={styles.actions}>
                  <a className={styles.btn} href={it.url} target="_blank" rel="noopener noreferrer">
                    <Icon name="externalLink" /> 開 591
                  </a>
                  <button
                    type="button"
                    className={styles.btn}
                    aria-expanded={Boolean(showPhone)}
                    onClick={() => setPhoneOpen((p) => ({ ...p, [it.id]: !p[it.id] }))}
                  >
                    <Icon name="mobile" /> {it.ownerPhone ? "顯示電話" : "補電話"}
                  </button>
                  {it.status === "open" && (
                    <button
                      type="button"
                      className={styles.btnMain}
                      disabled={isBusy}
                      onClick={() => run(it.id, () => claimFsboAction(it.id))}
                    >
                      <Icon name="check" /> 我聯繫了
                    </button>
                  )}
                  {it.status === "open" && (
                    <select
                      className={styles.selectSm}
                      value=""
                      disabled={isBusy}
                      aria-label="不用聯繫"
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v) run(it.id, () => dismissFsboAction(it.id, v));
                      }}
                    >
                      <option value="">不用聯繫…</option>
                      <option value="agent">其實是仲介</option>
                      <option value="gone">已下架／已售</option>
                    </select>
                  )}
                  {it.status !== "open" && (
                    <>
                      <select
                        className={styles.selectSm}
                        value={it.status}
                        disabled={isBusy}
                        aria-label="結果"
                        onChange={(e) => run(it.id, () => setFsboResultAction(it.id, e.target.value))}
                      >
                        {FSBO_RESULT_OPTIONS.map((s) => (
                          <option key={s} value={s}>
                            {FSBO_STATUS_LABEL[s]}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className={styles.btnGhost}
                        disabled={isBusy}
                        onClick={() => run(it.id, () => releaseFsboAction(it.id))}
                      >
                        放回未聯繫
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className={styles.btnGhost}
                    aria-expanded={editing === it.id}
                    onClick={() => setEditing((cur) => (cur === it.id ? null : it.id))}
                  >
                    <Icon name="edit" /> 編輯
                  </button>
                </div>

                {editing === it.id && (
                  <InfoEditor
                    item={it}
                    busy={isBusy}
                    onCancel={() => setEditing(null)}
                    onSave={(input) => {
                      setBusy(it.id);
                      say(it.id, null);
                      startTransition(async () => {
                        try {
                          const r = await updateFsboInfoAction(it.id, input);
                          if (r.ok) {
                            setEditing(null);
                            say(it.id, { tone: "ok", text: "物件資訊存好了，同事那一頁也會看到" });
                          } else say(it.id, { tone: "bad", text: r.error ?? "沒有存成功，請再試一次" });
                        } catch (e) {
                          say(it.id, { tone: "bad", text: e instanceof Error ? e.message : "連線失敗，請再試一次" });
                        } finally {
                          setBusy(null);
                        }
                      });
                    }}
                  />
                )}

                {showPhone && (
                  <PhoneBox
                    item={it}
                    busy={isBusy}
                    onSave={(raw) => run(it.id, () => setFsboPhoneAction(it.id, raw), raw.trim() ? "電話存好了" : "電話清掉了")}
                  />
                )}

                {it.status !== "open" && (
                  <NoteBox
                    key={`${it.id}:${it.note}`}
                    initial={it.note}
                    busy={isBusy}
                    onSave={(v) => run(it.id, () => setFsboNoteAction(it.id, v), "備註存好了")}
                  />
                )}

                {msg && <p className={msg.tone === "ok" ? styles.ok : styles.bad}>{msg.text}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function PhoneBox({ item, busy, onSave }: { item: BoardItem; busy: boolean; onSave: (raw: string) => void }) {
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(!item.ownerPhone);
  if (item.ownerPhone && !editing) {
    return (
      <div className={styles.phoneBox}>
        <a className={styles.phone} href={telHref(item.ownerPhone)}>
          <Icon name="mobile" /> {item.ownerPhone}
        </a>
        <button type="button" className={styles.btnGhost} onClick={() => setEditing(true)}>
          改
        </button>
      </div>
    );
  }
  return (
    <div className={styles.phoneBox}>
      <input
        className={styles.input}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="按「開 591」看到屋主電話後，貼在這裡（帶姓名也可以）"
        inputMode="tel"
      />
      <button type="button" className={styles.btn} disabled={busy || (!draft.trim() && !item.ownerPhone)} onClick={() => onSave(draft)}>
        存電話
      </button>
    </div>
  );
}

function NoteBox({ initial, busy, onSave }: { initial: string; busy: boolean; onSave: (v: string) => void }) {
  const [v, setV] = useState(initial);
  const dirty = v.trim() !== initial.trim();
  return (
    <div className={styles.noteBox}>
      <textarea
        className={styles.note}
        value={v}
        onChange={(e) => setV(e.target.value)}
        placeholder="聯繫紀錄：屋主怎麼說、約什麼時候再打"
        rows={2}
      />
      {dirty && (
        <button type="button" className={styles.btn} disabled={busy} onClick={() => onSave(v)}>
          存備註
        </button>
      )}
    </div>
  );
}

type InfoInput = { title: string; area: string; priceWan: string; ping: string; summary: string; imageUrl: string };

/** 補／改物件資訊：解析沒讀到的欄位他自己填。存的時候伺服器會再驗一次（區域、數字、照片網址要是 591 的） */
function InfoEditor({
  item,
  busy,
  onSave,
  onCancel,
}: {
  item: BoardItem;
  busy: boolean;
  onSave: (input: InfoInput) => void;
  onCancel: () => void;
}) {
  const [v, setV] = useState<InfoInput>({
    title: item.title,
    area: item.area,
    priceWan: item.priceWan === null ? "" : String(item.priceWan),
    ping: item.ping === null ? "" : String(item.ping),
    summary: item.summary,
    imageUrl: item.imageUrl,
  });
  const set = (k: keyof InfoInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setV((cur) => ({ ...cur, [k]: e.target.value }));
  // 舊資料的區域如果不在清單裡（不該發生），也要選得到，不然一存就被洗掉
  const areas = (LEAD_AREAS as readonly string[]).includes(v.area) || !v.area ? LEAD_AREAS : [v.area, ...LEAD_AREAS];
  return (
    <div className={styles.editor}>
      <label className={styles.field}>
        <span>標題（社區名＋特色，同事卡片上最大的那行字）</span>
        <input className={styles.input} value={v.title} onChange={set("title")} placeholder="例：○○社區 三房平車 屋主自售" maxLength={120} />
      </label>
      <div className={styles.three}>
        <label className={styles.field}>
          <span>區域</span>
          <select className={styles.input} value={v.area} onChange={set("area")}>
            <option value="">未分區</option>
            {areas.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>開價（萬）</span>
          <input className={styles.input} value={v.priceWan} onChange={set("priceWan")} inputMode="decimal" placeholder="538" />
        </label>
        <label className={styles.field}>
          <span>坪數</span>
          <input className={styles.input} value={v.ping} onChange={set("ping")} inputMode="decimal" placeholder="24.4" />
        </label>
      </div>
      <label className={styles.field}>
        <span>說明（格局、樓層、屋齡、地址…同事沒認領也看得到，電話不要寫在這裡）</span>
        <textarea className={styles.note} value={v.summary} onChange={set("summary")} rows={3} maxLength={500} />
      </label>
      <label className={styles.field}>
        <span>照片網址（在 591 的照片上按右鍵 →「複製圖片位址」貼進來；留空就沒有照片）</span>
        <input className={styles.input} value={v.imageUrl} onChange={set("imageUrl")} inputMode="url" placeholder="https://img1.591.com.tw/…" />
      </label>
      <div className={styles.actions}>
        <button type="button" className={styles.btnMain} disabled={busy} onClick={() => onSave(v)}>
          {busy ? "儲存中…" : "儲存"}
        </button>
        <button type="button" className={styles.btnGhost} disabled={busy} onClick={onCancel}>
          取消
        </button>
      </div>
    </div>
  );
}
