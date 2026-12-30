"use client";

/**
 * 房屋租賃定金收據 —— 現場填、承租人在螢幕上簽、存成圖片給雙方。
 *
 * 流程（順序是鎖死的）：
 *   ① 他填收據內容 → ② 承租人讀「電子文件及電子簽名使用同意聲明書」並簽名
 *   → ③ 承租人看過收據再簽 → ④ 他自己簽 → ⑤ 三張圖（聲明書、仲介方存查聯、承租人收執聯）存檔／分享。
 *
 * ⚠️ **只要有人簽了名，①的欄位就鎖住**。要改內容得按「修改內容」，三個簽名一起清掉重簽
 *    —— 不然會變成「簽完名之後金額被改過」的收據。
 * ⚠️ 全部在瀏覽器裡做：承租人的姓名／電話／簽名／租約條件不上傳、不進資料庫、不存 localStorage，
 *    重新整理就沒了。只有仲介方那三格記在這台瀏覽器。
 * ⚠️ 右邊的預覽就是存檔那張圖（receiptImage.ts 畫的），沒有另一份 HTML 排版。
 */
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/app/admin/_ui/icons";
import {
  CONSENT_CHECK,
  CONSENT_ITEMS,
  CONSENT_TITLE,
  consentIntro,
  emptyDraft,
  fileBase,
  TERMS_MAX,
  isoDate,
  missing,
  amountChinese,
  parseAmount,
  rocText,
  type PayMethod,
  type ReceiptDraft,
} from "@/lib/deposit-receipt";
import { DOC_LABEL, NO_SIGNS, canvasBlob, renderDoc, type DocKind, type Signs } from "./receiptImage";
import SignaturePad from "./SignaturePad";
import styles from "./depositReceipt.module.css";

const AGENT_KEY = "deposit-receipt-agent-v1";
const DOCS: DocKind[] = ["agentCopy", "tenantCopy", "consent"];
/** 存檔順序：聲明書在前（它是先簽的） */
const SAVE_ORDER: DocKind[] = ["consent", "agentCopy", "tenantCopy"];
const FILE_SUFFIX: Record<DocKind, string> = { consent: "同意聲明書", agentCopy: "仲介方存查聯", tenantCopy: "承租人收執聯" };

type Modal = null | "consent" | "review" | "signConsent" | "signTenant" | "signAgent";

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return "";
  d.setDate(d.getDate() + days);
  return isoDate(d);
}

export default function DepositReceiptManager() {
  const [draft, setDraft] = useState<ReceiptDraft>(() => emptyDraft(new Date(2000, 0, 1)));
  const [ready, setReady] = useState(false);
  const [signs, setSigns] = useState<Signs>(NO_SIGNS);
  const [tab, setTab] = useState<DocKind>("agentCopy");
  const [preview, setPreview] = useState<string | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const [agreed, setAgreed] = useState(false);
  const [reviewUrl, setReviewUrl] = useState<string | null>(null);
  const [shots, setShots] = useState<{ kind: DocKind; url: string; file: File }[] | null>(null);
  const [shotBusy, setShotBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [saved, setSaved] = useState(false);
  const renderSeq = useRef(0);

  // 進頁面才知道今天幾號（伺服器先畫的那一版不能帶日期，不然會 hydration 對不上）
  useEffect(() => {
    const d = emptyDraft(new Date());
    try {
      const raw = localStorage.getItem(AGENT_KEY);
      if (raw) {
        const a = JSON.parse(raw) as Partial<ReceiptDraft>;
        if (typeof a.agentName === "string") d.agentName = a.agentName;
        if (typeof a.agentPhone === "string") d.agentPhone = a.agentPhone;
      }
    } catch {
      /* 讀不到就空白 */
    }
    setDraft(d);
    setReady(true);
  }, []);

  // 只記仲介方兩格
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(AGENT_KEY, JSON.stringify({ agentName: draft.agentName, agentPhone: draft.agentPhone }));
    } catch {
      /* 存不進去不影響這次 */
    }
  }, [ready, draft.agentName, draft.agentPhone]);

  // 預覽：內容或簽名一變就重畫（等 180ms，打字時不要每個字都畫）
  useEffect(() => {
    if (!ready) return;
    const seq = ++renderSeq.current;
    const timer = setTimeout(async () => {
      try {
        const canvas = await renderDoc(tab, draft, signs);
        const blob = await canvasBlob(canvas);
        canvas.width = 0;
        if (seq !== renderSeq.current) return;
        setPreview((old) => {
          if (old) URL.revokeObjectURL(old);
          return URL.createObjectURL(blob);
        });
      } catch {
        /* 畫不出來就留著上一張 */
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [ready, tab, draft, signs]);

  const locked = Boolean(signs.consent || signs.tenant || signs.agent);
  const lack = missing(draft);
  const allSigned = Boolean(signs.consent && signs.tenant && signs.agent);
  const hasTenantData = Boolean(draft.tenantName.trim() || draft.tenantPhone.trim() || draft.terms.trim() || locked);

  // 簽到一半或還沒存就要離開 → 瀏覽器問一次（資料只在這個分頁，走了就沒了）
  useEffect(() => {
    if (!hasTenantData || saved) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasTenantData, saved]);

  const patch = (p: Partial<ReceiptDraft>) => {
    if (locked) return;
    setDraft((d) => ({ ...d, ...p }));
  };

  function unlock() {
    if (!window.confirm("要修改內容的話，已經簽好的名（含同意聲明書）會全部清掉，承租人要重新簽。確定？")) return;
    setSigns(NO_SIGNS);
    setAgreed(false);
    setSaved(false);
    setMsg("");
  }
  function nextOne() {
    if (!saved && hasTenantData && !window.confirm("這一張還沒存成圖片，清掉就沒了。確定要開下一張？")) return;
    const d = emptyDraft(new Date());
    setDraft({ ...d, agentName: draft.agentName, agentPhone: draft.agentPhone });
    setSigns(NO_SIGNS);
    setAgreed(false);
    setSaved(false);
    setMsg("");
    setTab("agentCopy");
    window.scrollTo({ top: 0 });
  }

  async function openReview() {
    setModal("review");
    setReviewUrl(null);
    try {
      const canvas = await renderDoc("tenantCopy", draft, signs);
      const blob = await canvasBlob(canvas);
      canvas.width = 0;
      setReviewUrl(URL.createObjectURL(blob));
    } catch {
      setReviewUrl("");
    }
  }
  function closeModal() {
    if (reviewUrl) URL.revokeObjectURL(reviewUrl);
    setReviewUrl(null);
    setModal(null);
  }

  function onSigned(which: "consent" | "tenant" | "agent", dataUrl: string) {
    const now = new Date();
    setSigns((s) =>
      which === "consent"
        ? { ...s, consent: dataUrl, consentAt: now }
        : which === "tenant"
          ? { ...s, tenant: dataUrl, tenantAt: now }
          : { ...s, agent: dataUrl, agentAt: now },
    );
    setSaved(false);
    setTab(which === "consent" ? "consent" : "agentCopy");
    closeModal();
  }

  async function makeShots() {
    setShotBusy(true);
    setMsg("");
    try {
      const base = fileBase(draft);
      const out: { kind: DocKind; url: string; file: File }[] = [];
      for (const kind of SAVE_ORDER) {
        const canvas = await renderDoc(kind, draft, signs);
        const blob = await canvasBlob(canvas);
        canvas.width = 0;
        const file = new File([blob], `${base}_${FILE_SUFFIX[kind]}.png`, { type: "image/png" });
        out.push({ kind, url: URL.createObjectURL(file), file });
      }
      setShots(out);
    } catch {
      setMsg("圖片沒做出來，請再按一次。");
    }
    setShotBusy(false);
  }
  function closeShots() {
    shots?.forEach((x) => URL.revokeObjectURL(x.url));
    setShots(null);
  }
  const canShare = (files: File[]) => typeof navigator !== "undefined" && typeof navigator.canShare === "function" && navigator.canShare({ files });
  async function share(files: File[]) {
    try {
      await navigator.share({ files });
      setSaved(true);
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setMsg("分享沒成功，請改用「下載」或長按圖片儲存。");
    }
  }

  const amountN = parseAmount(draft.amount);
  const dateField = (label: string, key: "issueDate" | "holdFrom" | "holdTo" | "leaseFrom" | "leaseTo" | "paidDate") => (
    <label className={styles.field}>
      <span className={styles.fieldLabel}>{label}</span>
      <input type="date" className={styles.input} value={draft[key]} disabled={locked} onChange={(e) => patch({ [key]: e.target.value })} />
      <span className={styles.roc}>{rocText(draft[key]) ? `民國 ${rocText(draft[key])}` : " "}</span>
    </label>
  );
  const textField = (
    label: string,
    key: "agentName" | "agentPhone" | "tenantName" | "tenantPhone" | "address",
    opts: { placeholder?: string; mode?: "text" | "tel" } = {},
  ) => (
    <label className={styles.field}>
      <span className={styles.fieldLabel}>{label}</span>
      <input
        className={styles.input}
        value={draft[key]}
        disabled={locked}
        inputMode={opts.mode ?? "text"}
        autoComplete="off"
        autoCapitalize="off"
        placeholder={opts.placeholder}
        onChange={(e) => patch({ [key]: e.target.value })}
      />
    </label>
  );
  const step = (done: boolean) => <span className={`${styles.badge} ${done ? styles.badgeDone : ""}`}>{done ? "✓ 已簽" : "未簽"}</span>;

  return (
    <div className={styles.wrap}>
      {/* ================= 操作區 ================= */}
      <div className={styles.panel}>
        <section className={styles.card}>
          <h2 className={styles.h2}>
            ① 收據內容 <span className={styles.count}>編號 {ready ? draft.no : "…"}</span>
          </h2>
          {locked && (
            <div className={styles.lockBox}>
              <span>已經有人簽名，內容鎖住了。</span>
              <button type="button" className={styles.linkBtn} onClick={unlock}>
                修改內容（清掉簽名重簽）
              </button>
            </div>
          )}
          {dateField("立據日期", "issueDate")}

          <h3 className={styles.h3}>仲介方（甲方）<span className={styles.count}>這兩格會記在這台裝置</span></h3>
          <div className={styles.grid2}>
            {textField("姓名", "agentName")}
            {textField("聯絡電話", "agentPhone", { mode: "tel" })}
          </div>

          <h3 className={styles.h3}>承租人（乙方）<span className={styles.count}>不會儲存、不會上傳</span></h3>
          <div className={styles.grid2}>
            {textField("姓名", "tenantName")}
            {textField("聯絡電話", "tenantPhone", { mode: "tel" })}
          </div>

          <h3 className={styles.h3}>房屋與定金</h3>
          {textField("出租房屋坐落地址", "address", { placeholder: "例：臺中市梧棲區○○路○號○樓" })}
          <div className={styles.grid2}>
            {dateField("定金保留期限・起", "holdFrom")}
            {dateField("定金保留期限・迄", "holdTo")}
          </div>
          {!locked && (
            <div className={styles.chips}>
              {[3, 5, 7].map((n) => (
                <button key={n} type="button" className={styles.chip} onClick={() => patch({ holdTo: addDays(draft.holdFrom, n) })}>
                  保留 {n} 天
                </button>
              ))}
            </div>
          )}
          <label className={styles.field}>
            <span className={styles.fieldLabel}>定金金額（元）</span>
            <input
              className={styles.input}
              value={draft.amount}
              disabled={locked}
              inputMode="numeric"
              autoComplete="off"
              placeholder="例：10000"
              onChange={(e) => patch({ amount: e.target.value })}
            />
            <span className={styles.roc}>{amountN != null ? `新臺幣${amountChinese(amountN)}元整` : " "}</span>
          </label>
          <div className={styles.grid2}>
            {dateField("租賃時間・起（可先不填）", "leaseFrom")}
            {dateField("租賃時間・迄", "leaseTo")}
          </div>
          <div className={styles.field}>
            <span className={styles.fieldLabel}>付款方式</span>
            <div className={styles.segRow}>
              {(
                [
                  ["cash", "現金"],
                  ["transfer", "轉帳／匯款"],
                  ["check", "支票"],
                ] as [PayMethod, string][]
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  disabled={locked}
                  className={`${styles.seg} ${draft.pay === v ? styles.segOn : ""}`}
                  aria-pressed={draft.pay === v}
                  onClick={() => patch({ pay: v, payRef: draft.pay === v ? draft.payRef : "" })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {draft.pay === "transfer" && (
            <label className={styles.field}>
              <span className={styles.fieldLabel}>帳號末五碼</span>
              <input
                className={styles.input}
                value={draft.payRef}
                disabled={locked}
                inputMode="numeric"
                maxLength={5}
                autoComplete="off"
                onChange={(e) => patch({ payRef: e.target.value.replace(/\D/g, "") })}
              />
            </label>
          )}
          {draft.pay === "check" && (
            <label className={styles.field}>
              <span className={styles.fieldLabel}>支票票號</span>
              <input className={styles.input} value={draft.payRef} disabled={locked} autoComplete="off" onChange={(e) => patch({ payRef: e.target.value })} />
            </label>
          )}
          {dateField("收款日期", "paidDate")}
          <label className={styles.field}>
            <span className={styles.fieldLabel}>租約條件說明（可不填）</span>
            <textarea
              className={`${styles.input} ${styles.textarea}`}
              value={draft.terms}
              disabled={locked}
              rows={4}
              maxLength={TERMS_MAX}
              autoComplete="off"
              placeholder={"例：月租金 15,000 元、押金兩個月\n含管理費，不含水電瓦斯\n可養寵物"}
              onChange={(e) => patch({ terms: e.target.value })}
            />
            <span className={styles.roc}>
              印在收據「租約條件說明」那一格，一行寫一項；最多 {TERMS_MAX} 字（已 {Array.from(draft.terms).length} 字）
            </span>
          </label>
        </section>

        <section className={styles.card}>
          <h2 className={styles.h2}>② 承租人簽「同意聲明書」 {step(Boolean(signs.consent))}</h2>
          <p className={styles.hint}>把手機／平板交給承租人：先讀完聲明、打勾，再簽名。<b>這張要在收據之前簽。</b></p>
          {ready && lack.length > 0 && (
            <div className={styles.note}>
              還不能簽，①還缺：
              <ul>
                {lack.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
          )}
          <button
            type="button"
            className={styles.primary}
            disabled={lack.length > 0 || Boolean(signs.consent)}
            onClick={() => {
              setAgreed(false);
              setModal("consent");
            }}
          >
            {signs.consent ? "同意聲明書已簽" : "請承租人閱讀並簽署"}
          </button>
        </section>

        <section className={styles.card}>
          <h2 className={styles.h2}>③ 承租人簽收據 {step(Boolean(signs.tenant))}</h2>
          <p className={styles.hint}>承租人先看過整張收據，確認金額與期限，再簽名。</p>
          {!signs.consent && <p className={styles.soft}>要先完成②。</p>}
          <button type="button" className={styles.primary} disabled={!signs.consent || Boolean(signs.tenant)} onClick={() => void openReview()}>
            {signs.tenant ? "承租人已簽收據" : "請承租人確認收據並簽名"}
          </button>
        </section>

        <section className={styles.card}>
          <h2 className={styles.h2}>④ 仲介方簽名 {step(Boolean(signs.agent))}</h2>
          <button type="button" className={styles.primary} disabled={lack.length > 0 || Boolean(signs.agent)} onClick={() => setModal("signAgent")}>
            {signs.agent ? "仲介方已簽" : "我來簽名"}
          </button>
        </section>

        <section className={styles.card}>
          <h2 className={styles.h2}>⑤ 存成圖片，雙方各留一份</h2>
          <p className={styles.hint}>
            一共三張：<b>同意聲明書、仲介方存查聯、承租人收執聯</b>。當場把聲明書與收執聯傳給承租人（LINE 或列印）。
          </p>
          {!allSigned && <p className={styles.soft}>②③④都簽完才能存。</p>}
          <button type="button" className={styles.primary} disabled={!allSigned || shotBusy} onClick={() => void makeShots()}>
            <Icon name="image" size={16} /> {shotBusy ? "製作中…" : "存成圖片"}
          </button>
          {msg && <p className={styles.note}>{msg}</p>}
          {saved && <p className={styles.ok}>已存檔／分享過。確認雙方都拿到後，再開下一張。</p>}
          <button type="button" className={styles.ghost} onClick={nextOne}>
            開下一張（清空承租人資料與簽名）
          </button>
        </section>
      </div>

      {/* ================= 預覽（就是存檔那張圖） ================= */}
      <div className={styles.stage}>
        <div className={styles.tabs} role="tablist">
          {DOCS.map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`${styles.tab} ${tab === k ? styles.tabOn : ""}`} onClick={() => setTab(k)}>
              {DOC_LABEL[k]}
            </button>
          ))}
        </div>
        <div className={styles.paper}>{preview ? <img src={preview} alt={`${DOC_LABEL[tab]}預覽`} /> : <div className={styles.paperWait}>預覽準備中…</div>}</div>
      </div>

      {/* ================= 承租人閱讀同意聲明書 ================= */}
      {modal === "consent" && (
        <div className={styles.reader} role="dialog" aria-modal="true" aria-label={CONSENT_TITLE}>
          <div className={styles.readerBody}>
            <h2 className={styles.readerTitle}>{CONSENT_TITLE}</h2>
            <p>{consentIntro(draft.no)}</p>
            {CONSENT_ITEMS.map((it) => (
              <div key={it.head} className={styles.readerItem}>
                <b>{it.head}</b>
                <p>{it.body}</p>
              </div>
            ))}
            <label className={styles.agree}>
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>{CONSENT_CHECK}</span>
            </label>
          </div>
          <div className={styles.readerBar}>
            <button type="button" className={styles.padBtn} onClick={closeModal}>
              不同意／改用紙本
            </button>
            <button type="button" className={`${styles.padBtn} ${styles.padOk}`} disabled={!agreed} onClick={() => setModal("signConsent")}>
              同意，前往簽名
            </button>
          </div>
        </div>
      )}

      {/* ================= 承租人看收據 ================= */}
      {modal === "review" && (
        <div className={styles.reader} role="dialog" aria-modal="true" aria-label="確認收據內容">
          <div className={styles.readerBody}>
            <h2 className={styles.readerTitle}>請確認收據內容</h2>
            <p>請核對姓名、地址、定金金額、保留期限與租約條件說明，並閱讀注意事項。確認無誤後再簽名。</p>
            {reviewUrl ? <img className={styles.reviewImg} src={reviewUrl} alt="定金收據" /> : <p>{reviewUrl === "" ? "收據畫不出來，請關掉再試一次。" : "收據準備中…"}</p>}
          </div>
          <div className={styles.readerBar}>
            <button type="button" className={styles.padBtn} onClick={closeModal}>
              內容有誤，先不簽
            </button>
            <button type="button" className={`${styles.padBtn} ${styles.padOk}`} disabled={!reviewUrl} onClick={() => setModal("signTenant")}>
              確認無誤，簽名
            </button>
          </div>
        </div>
      )}

      {modal === "signConsent" && (
        <SignaturePad title="同意聲明書・承租人簽名" hint={`立聲明書人：${draft.tenantName.trim()}`} onCancel={closeModal} onDone={(u) => onSigned("consent", u)} />
      )}
      {modal === "signTenant" && (
        <SignaturePad
          title="定金收據・承租人簽名"
          hint={`${draft.tenantName.trim()}｜定金 NT$ ${amountN != null ? amountN.toLocaleString("en-US") : ""} 元`}
          onCancel={closeModal}
          onDone={(u) => onSigned("tenant", u)}
        />
      )}
      {modal === "signAgent" && (
        <SignaturePad title="定金收據・仲介方簽名" hint={draft.agentName.trim()} onCancel={closeModal} onDone={(u) => onSigned("agent", u)} />
      )}

      {/* ================= 存成圖片的結果 ================= */}
      {shots && (
        <div className={styles.shots} role="dialog" aria-modal="true" aria-label="存成圖片">
          <div className={styles.shotsBar}>
            <b>三張圖做好了</b>
            <button type="button" className={styles.shotsClose} onClick={closeShots}>
              關閉
            </button>
          </div>
          <p className={styles.shotsMsg}>手機：長按圖片儲存，或按下面的分享直接傳 LINE。電腦：按每張底下的「下載」。</p>
          <div className={styles.shotsActions}>
            {canShare(shots.map((x) => x.file)) && (
              <button type="button" className={styles.shotsBtn} onClick={() => void share(shots.map((x) => x.file))}>
                三張一起分享／儲存（自己留底）
              </button>
            )}
            {canShare(shots.filter((x) => x.kind !== "agentCopy").map((x) => x.file)) && (
              <button type="button" className={styles.shotsBtn} onClick={() => void share(shots.filter((x) => x.kind !== "agentCopy").map((x) => x.file))}>
                傳給承租人（聲明書＋收執聯）
              </button>
            )}
          </div>
          {msg && <p className={styles.shotsMsg}>{msg}</p>}
          {shots.map((x) => (
            <figure key={x.kind} className={styles.shot}>
              <img src={x.url} alt={DOC_LABEL[x.kind]} />
              <figcaption>
                {DOC_LABEL[x.kind]}
                <a href={x.url} download={x.file.name} onClick={() => setSaved(true)}>
                  下載
                </a>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}
