"use client";

/**
 * 不動產買賣授權書 —— 現場填、授權人與代理人在螢幕上簽、存成圖片或 PDF。
 *
 * 流程（順序是鎖死的）：
 *   ① 填授權書內容（不動產標示、勾授權事項、雙方資料）
 *   → ② 授權人：讀「電子文件及電子簽名使用同意聲明書」→ 簽聲明書 → 看過授權書 → 簽授權書
 *   → ③ 代理人：同樣四步
 *   → ④ 存成圖片（授權書、聲明書各一張）或 PDF（一份兩頁）。
 *
 * ⚠️ **只要有人簽了名，①的欄位就鎖住**。要改內容得按「修改內容」，簽名全部清掉重簽
 *    —— 不然會變成「簽完名之後授權事項被多勾一項」的授權書。
 * ⚠️ 全部在瀏覽器裡做：授權人、代理人都是客戶，資料與簽名不上傳、不進資料庫、不存 localStorage，重新整理就沒了。
 * ⚠️ 預覽、存的圖片、PDF 裡那一頁，都是 poaImage.ts 畫的同一張圖。
 * ⚠️ 樣式沿用定金收據那一份 CSS（同一套操作區／簽名板／閱讀頁），同事版的 --adm-* 變數也共用。
 */
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/app/admin/_ui/icons";
import SignaturePad from "@/app/admin/deposit-receipt/SignaturePad";
import styles from "@/app/admin/deposit-receipt/depositReceipt.module.css";
import { buildImagePdf } from "@/lib/image-pdf";
import {
  POA_CONSENT_CHECK,
  POA_CONSENT_ITEMS,
  POA_CONSENT_TITLE,
  POA_ITEMS,
  chosenItems,
  emptyPoa,
  poaConsentIntro,
  poaFileBase,
  poaIsTaiwanId,
  poaMissing,
  poaRocText,
  type PoaBuilding,
  type PoaDraft,
  type PoaParty,
} from "@/lib/poa";
import { A4_W, NO_POA_SIGNS, POA_DOC_LABEL, renderPoaDoc, toBlob, type PoaDoc, type PoaSigns } from "./poaImage";

type Who = "principal" | "agent";
type Stage = "consent" | "signConsent" | "review" | "sign";
const WHO_LABEL: Record<Who, string> = { principal: "授權人", agent: "代理人" };
const DOCS: PoaDoc[] = ["poa", "consent"];
const S_PX = 8; // poaImage 每 mm 的像素數

export default function PoaManager() {
  const [draft, setDraft] = useState<PoaDraft>(() => emptyPoa(new Date(2000, 0, 1)));
  const [ready, setReady] = useState(false);
  const [signs, setSigns] = useState<PoaSigns>(NO_POA_SIGNS);
  const [tab, setTab] = useState<PoaDoc>("poa");
  const [preview, setPreview] = useState<string | null>(null);
  const [flow, setFlow] = useState<{ who: Who; stage: Stage } | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [reviewUrl, setReviewUrl] = useState<string | null>(null);
  const [shots, setShots] = useState<{ kind: PoaDoc; url: string; file: File }[] | null>(null);
  const [pdf, setPdf] = useState<{ url: string; file: File } | null>(null);
  const [busy, setBusy] = useState<"" | "img" | "pdf">("");
  const [msg, setMsg] = useState("");
  const [saved, setSaved] = useState(false);
  const renderSeq = useRef(0);

  // 進頁面才知道今天幾號（伺服器先畫的那一版不能帶日期，不然會 hydration 對不上）
  useEffect(() => {
    setDraft(emptyPoa(new Date()));
    setReady(true);
  }, []);

  // 預覽：內容或簽名一變就重畫（等 200ms，打字時不要每個字都畫）
  useEffect(() => {
    if (!ready) return;
    const seq = ++renderSeq.current;
    const timer = setTimeout(async () => {
      try {
        const canvas = await renderPoaDoc(tab, draft, signs);
        const blob = await toBlob(canvas, "image/png");
        canvas.width = 0;
        if (seq !== renderSeq.current) return;
        setPreview((old) => {
          if (old) URL.revokeObjectURL(old);
          return URL.createObjectURL(blob);
        });
      } catch {
        /* 畫不出來就留著上一張 */
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [ready, tab, draft, signs]);

  const locked = Boolean(signs.principalConsent || signs.principal || signs.agentConsent || signs.agent);
  const lack = poaMissing(draft);
  const done: Record<Who, boolean> = {
    principal: Boolean(signs.principalConsent && signs.principal),
    agent: Boolean(signs.agentConsent && signs.agent),
  };
  const allSigned = done.principal && done.agent;
  const hasData = Boolean(draft.principal.name.trim() || draft.agent.name.trim() || draft.landLots.trim() || locked);

  // 簽到一半或還沒存就要離開 → 瀏覽器問一次（資料只在這個分頁，走了就沒了）
  useEffect(() => {
    if (!hasData || saved) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasData, saved]);

  const patch = (p: Partial<PoaDraft>) => {
    if (locked) return;
    setDraft((d) => ({ ...d, ...p }));
  };
  const patchParty = (who: Who, p: Partial<PoaParty>) => {
    if (locked) return;
    setDraft((d) => ({ ...d, [who]: { ...d[who], ...p } }));
  };
  const patchBuilding = (i: 0 | 1, p: Partial<PoaBuilding>) => {
    if (locked) return;
    setDraft((d) => {
      const next: [PoaBuilding, PoaBuilding] = [d.buildings[0], d.buildings[1]];
      next[i] = { ...next[i], ...p };
      return { ...d, buildings: next };
    });
  };
  const toggleItem = (i: number) => {
    if (locked) return;
    setDraft((d) => ({ ...d, items: d.items.map((on, k) => (k === i ? !on : on)) }));
  };

  function clearOutputs() {
    shots?.forEach((x) => URL.revokeObjectURL(x.url));
    setShots(null);
    if (pdf) URL.revokeObjectURL(pdf.url);
    setPdf(null);
  }
  function unlock() {
    if (!window.confirm("要修改內容的話，已經簽好的名（含同意聲明書）會全部清掉，授權人與代理人都要重新簽。確定？")) return;
    setSigns(NO_POA_SIGNS);
    setSaved(false);
    setMsg("");
    clearOutputs();
  }
  function nextOne() {
    if (!saved && hasData && !window.confirm("這一份還沒存檔，清掉就沒了。確定要開下一份？")) return;
    setDraft(emptyPoa(new Date()));
    setSigns(NO_POA_SIGNS);
    setSaved(false);
    setMsg("");
    setTab("poa");
    clearOutputs();
    window.scrollTo({ top: 0 });
  }

  function closeFlow() {
    if (reviewUrl) URL.revokeObjectURL(reviewUrl);
    setReviewUrl(null);
    setFlow(null);
  }
  async function openReview(who: Who, withSigns: PoaSigns) {
    setFlow({ who, stage: "review" });
    setReviewUrl(null);
    try {
      const canvas = await renderPoaDoc("poa", draft, withSigns);
      const blob = await toBlob(canvas, "image/png");
      canvas.width = 0;
      setReviewUrl(URL.createObjectURL(blob));
    } catch {
      setReviewUrl("");
    }
  }
  /** 從這個人還沒做的那一步開始（聲明書簽過了就直接看授權書）。 */
  function startFlow(who: Who) {
    setAgreed(false);
    if (signs[`${who}Consent`]) void openReview(who, signs);
    else setFlow({ who, stage: "consent" });
  }
  function onConsentSigned(who: Who, dataUrl: string) {
    const next: PoaSigns = { ...signs, [`${who}Consent`]: dataUrl, [`${who}ConsentAt`]: new Date() };
    setSigns(next);
    setSaved(false);
    clearOutputs();
    void openReview(who, next); // 接著看授權書
  }
  function onSigned(who: Who, dataUrl: string) {
    setSigns((s) => ({ ...s, [who]: dataUrl, [`${who}At`]: new Date() }));
    setSaved(false);
    clearOutputs();
    setTab("poa");
    closeFlow();
  }

  async function makeShots() {
    setBusy("img");
    setMsg("");
    try {
      const base = poaFileBase(draft);
      const out: { kind: PoaDoc; url: string; file: File }[] = [];
      for (const kind of DOCS) {
        const canvas = await renderPoaDoc(kind, draft, signs);
        const blob = await toBlob(canvas, "image/png");
        canvas.width = 0;
        const file = new File([blob], `${base}_${POA_DOC_LABEL[kind]}.png`, { type: "image/png" });
        out.push({ kind, url: URL.createObjectURL(file), file });
      }
      setShots(out);
    } catch {
      setMsg("圖片沒做出來，請再按一次。");
    }
    setBusy("");
  }
  async function makePdf() {
    setBusy("pdf");
    setMsg("");
    try {
      const pages = [];
      for (const kind of DOCS) {
        const canvas = await renderPoaDoc(kind, draft, signs);
        const blob = await toBlob(canvas, "image/jpeg");
        const page = {
          jpeg: new Uint8Array(await blob.arrayBuffer()),
          widthPx: canvas.width,
          heightPx: canvas.height,
          widthMm: A4_W,
          heightMm: canvas.height / S_PX,
        };
        canvas.width = 0;
        pages.push(page);
      }
      const bytes = buildImagePdf(pages);
      const file = new File([bytes as BlobPart], `${poaFileBase(draft)}.pdf`, { type: "application/pdf" });
      if (pdf) URL.revokeObjectURL(pdf.url);
      setPdf({ url: URL.createObjectURL(file), file });
    } catch {
      setMsg("PDF 沒做出來，請再按一次。");
    }
    setBusy("");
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
      if ((e as Error)?.name !== "AbortError") setMsg("分享沒成功，請改用「下載」。");
    }
  }

  const input = (
    label: string,
    value: string,
    onChange: (v: string) => void,
    opts: { placeholder?: string; mode?: "text" | "tel" | "numeric"; upper?: boolean; type?: "text" | "date" } = {},
  ) => (
    <label className={styles.field}>
      <span className={styles.fieldLabel}>{label}</span>
      <input
        type={opts.type ?? "text"}
        className={styles.input}
        value={value}
        disabled={locked}
        inputMode={opts.type === "date" ? undefined : (opts.mode ?? "text")}
        autoComplete="off"
        autoCapitalize={opts.upper ? "characters" : "off"}
        placeholder={opts.placeholder}
        onChange={(e) => onChange(opts.upper ? e.target.value.toUpperCase() : e.target.value)}
      />
      {opts.type === "date" && <span className={styles.roc}>{poaRocText(value) ? `民國 ${poaRocText(value)}` : " "}</span>}
    </label>
  );
  const partyFields = (who: Who) => {
    const p = draft[who];
    const set = (k: keyof PoaParty) => (v: string) => patchParty(who, { [k]: v });
    const idOdd = p.id.trim() !== "" && !poaIsTaiwanId(p.id);
    return (
      <>
        <h3 className={styles.h3}>
          {WHO_LABEL[who]}
          <span className={styles.count}>不會儲存、不會上傳</span>
        </h3>
        <div className={styles.grid2}>
          {input("姓名（法人填代表人）", p.name, set("name"))}
          {input("身分證字號", p.id, set("id"), { upper: true })}
        </div>
        {idOdd && <p className={styles.soft}>這組字號不是本國身分證的格式（外籍居留證號可以照填），請再跟證件對一次。</p>}
        {input("出生年月日（可不填）", p.birth, set("birth"), { type: "date" })}
        {input("戶籍地址（法人填營利事業證地址）", p.regAddr, set("regAddr"))}
        {input("通訊地址", p.mailAddr, set("mailAddr"), { placeholder: "跟戶籍一樣可以寫「同上」" })}
        <div className={styles.grid2}>
          {input("電話 (O)", p.telO, set("telO"), { mode: "tel" })}
          {input("電話 (H)／手機", p.telH, set("telH"), { mode: "tel" })}
        </div>
        <details className={styles.field}>
          <summary className={styles.fieldLabel} style={{ cursor: "pointer" }}>
            {WHO_LABEL[who]}是公司（法人）才要填
          </summary>
          <div className={styles.grid2}>
            {input("法人全名", p.corpName, set("corpName"))}
            {input("營利事業證號", p.corpNo, set("corpNo"), { mode: "numeric" })}
          </div>
        </details>
      </>
    );
  };
  const buildingFields = (i: 0 | 1) => {
    const b = draft.buildings[i];
    return (
      <>
        {input(`建物門牌${i === 1 ? "（第二筆，沒有就空著）" : ""}`, b.address, (v) => patchBuilding(i, { address: v }), { placeholder: "例：臺中市梧棲區○○路○號○樓之○" })}
        <div className={styles.grid2}>
          {input("建號・段", b.section, (v) => patchBuilding(i, { section: v }), { placeholder: "○○段" })}
          {input("小段", b.subsection, (v) => patchBuilding(i, { subsection: v }), { placeholder: "沒有就空著" })}
        </div>
        <div className={styles.grid2}>
          {input("建號", b.buildNo, (v) => patchBuilding(i, { buildNo: v }))}
          {input("權利範圍", b.share, (v) => patchBuilding(i, { share: v }), { placeholder: "例：全部、1/2" })}
        </div>
      </>
    );
  };
  const badge = (ok: boolean) => <span className={`${styles.badge} ${ok ? styles.badgeDone : ""}`}>{ok ? "✓ 已簽" : "未簽"}</span>;
  const chosen = chosenItems(draft);
  const who = flow?.who;

  const signCard = (w: Who, n: string, blocked: string) => (
    <section className={styles.card}>
      <h2 className={styles.h2}>
        {n} {WHO_LABEL[w]}簽名 {badge(done[w])}
      </h2>
      <p className={styles.hint}>
        把手機／平板交給{WHO_LABEL[w]}本人：先讀同意聲明書、打勾、簽名，接著看過整份授權書再簽一次。<b>一共簽兩次。</b>
      </p>
      {blocked && <p className={styles.soft}>{blocked}</p>}
      <button type="button" className={styles.primary} disabled={Boolean(blocked) || lack.length > 0 || done[w]} onClick={() => startFlow(w)}>
        {done[w] ? `${WHO_LABEL[w]}已簽完` : signs[`${w}Consent`] ? `請${WHO_LABEL[w]}繼續簽授權書` : `請${WHO_LABEL[w]}閱讀並簽署`}
      </button>
    </section>
  );

  return (
    <div className={styles.wrap}>
      {/* ================= 操作區 ================= */}
      <div className={styles.panel}>
        <section className={styles.card}>
          <h2 className={styles.h2}>
            ① 授權書內容 <span className={styles.count}>編號 {ready ? draft.no : "…"}</span>
          </h2>
          {locked && (
            <div className={styles.lockBox}>
              <span>已經有人簽名，內容鎖住了。</span>
              <button type="button" className={styles.linkBtn} onClick={unlock}>
                修改內容（清掉簽名重簽）
              </button>
            </div>
          )}
          {input("立書日期", draft.signDate, (v) => patch({ signDate: v }), { type: "date" })}
          <div className={styles.grid2}>
            {input("案名（可不填）", draft.caseName, (v) => patch({ caseName: v }))}
            {input("物件編號（可不填）", draft.objectNo, (v) => patch({ objectNo: v }), { upper: true })}
          </div>

          <h3 className={styles.h3}>
            土地標示<span className={styles.count}>照權狀或謄本填</span>
          </h3>
          <div className={styles.grid2}>
            {input("市（縣）", draft.landCity, (v) => patch({ landCity: v }), { placeholder: "臺中市" })}
            {input("區（鎮市）", draft.landDistrict, (v) => patch({ landDistrict: v }), { placeholder: "梧棲區" })}
          </div>
          <div className={styles.grid2}>
            {input("段", draft.landSection, (v) => patch({ landSection: v }), { placeholder: "○○段" })}
            {input("小段", draft.landSubsection, (v) => patch({ landSubsection: v }), { placeholder: "沒有就空著" })}
          </div>
          {input("地號（多筆用頓號隔開）", draft.landLots, (v) => patch({ landLots: v }), { placeholder: "例：123、123-1" })}

          <h3 className={styles.h3}>建物標示</h3>
          {buildingFields(0)}
          <details className={styles.field} open={Boolean(draft.buildings[1].address || draft.buildings[1].buildNo)}>
            <summary className={styles.fieldLabel} style={{ cursor: "pointer" }}>
              還有第二筆建物
            </summary>
            {buildingFields(1)}
          </details>

          <h3 className={styles.h3}>
            授權事項<span className={styles.count}>要授權的才勾，沒勾的紙上印空框</span>
          </h3>
          {POA_ITEMS.map((t, i) => (
            <label key={t} className={styles.agree} style={{ margin: "0 0 8px", fontSize: 14, lineHeight: 1.6, opacity: locked ? 0.65 : 1 }}>
              <input type="checkbox" checked={Boolean(draft.items[i])} disabled={locked} onChange={() => toggleItem(i)} style={{ width: 20, height: 20, marginTop: 2 }} />
              <span>
                {i + 1}.{t}
              </span>
            </label>
          ))}
          {input("8.其他（有字才算）", draft.other, (v) => patch({ other: v }))}
          {(draft.items[4] || draft.items[5]) && (
            <p className={styles.note}>勾了「連帶保證人」或「簽發擔保本票」：這兩項是讓代理人替授權人背債，請當面跟授權人確認他真的要授權。</p>
          )}

          {partyFields("principal")}
          {partyFields("agent")}
        </section>

        {ready && lack.length > 0 && (
          <section className={styles.card}>
            <div className={styles.note} style={{ margin: 0 }}>
              還不能簽，①還缺：
              <ul>
                {lack.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
          </section>
        )}
        {signCard("principal", "②", "")}
        {signCard("agent", "③", "")}

        <section className={styles.card}>
          <h2 className={styles.h2}>④ 存檔，雙方各留一份</h2>
          <p className={styles.hint}>
            <b>存成圖片</b>＝授權書、同意聲明書各一張；<b>存成 PDF</b>＝一份兩頁（A4，可以直接列印、補蓋章）。兩種都可以存。
          </p>
          {!allSigned && <p className={styles.soft}>授權人、代理人都簽完才能存。</p>}
          <button type="button" className={styles.primary} disabled={!allSigned || busy !== ""} onClick={() => void makeShots()}>
            <Icon name="image" size={16} /> {busy === "img" ? "製作中…" : "存成圖片"}
          </button>
          <button type="button" className={styles.primary} style={{ marginTop: 8 }} disabled={!allSigned || busy !== ""} onClick={() => void makePdf()}>
            <Icon name="file" size={16} /> {busy === "pdf" ? "製作中…" : "存成 PDF"}
          </button>
          {pdf && (
            <div className={styles.lockBox} style={{ marginTop: 10 }}>
              <span>PDF 做好了（{Math.max(1, Math.round(pdf.file.size / 1024))} KB）</span>
              <a className={styles.linkBtn} href={pdf.url} download={pdf.file.name} onClick={() => setSaved(true)}>
                下載 PDF
              </a>
              {canShare([pdf.file]) && (
                <button type="button" className={styles.linkBtn} onClick={() => void share([pdf.file])}>
                  分享（傳 LINE／存到檔案）
                </button>
              )}
            </div>
          )}
          {msg && <p className={styles.note}>{msg}</p>}
          {saved && <p className={styles.ok}>已存檔／分享過。確認雙方都拿到後，再開下一份。</p>}
          <button type="button" className={styles.ghost} onClick={nextOne}>
            開下一份（清空全部資料與簽名）
          </button>
        </section>
      </div>

      {/* ================= 預覽（就是存檔那張圖） ================= */}
      <div className={styles.stage}>
        <div className={styles.tabs} role="tablist">
          {DOCS.map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`${styles.tab} ${tab === k ? styles.tabOn : ""}`} onClick={() => setTab(k)}>
              {POA_DOC_LABEL[k]}
            </button>
          ))}
        </div>
        <div className={styles.paper}>{preview ? <img src={preview} alt={`${POA_DOC_LABEL[tab]}預覽`} /> : <div className={styles.paperWait}>預覽準備中…</div>}</div>
      </div>

      {/* ================= 閱讀同意聲明書 ================= */}
      {flow?.stage === "consent" && who && (
        <div className={styles.reader} role="dialog" aria-modal="true" aria-label={POA_CONSENT_TITLE}>
          <div className={styles.readerBody}>
            <h2 className={styles.readerTitle}>{POA_CONSENT_TITLE}</h2>
            <p>
              <b>
                請{WHO_LABEL[who]} {draft[who].name.trim()} 本人閱讀
              </b>
            </p>
            <p>{poaConsentIntro(draft.no)}</p>
            {POA_CONSENT_ITEMS.map((it) => (
              <div key={it.head} className={styles.readerItem}>
                <b>{it.head}</b>
                <p>{it.body}</p>
              </div>
            ))}
            <label className={styles.agree}>
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>{POA_CONSENT_CHECK}</span>
            </label>
          </div>
          <div className={styles.readerBar}>
            <button type="button" className={styles.padBtn} onClick={closeFlow}>
              不同意／改用紙本
            </button>
            <button type="button" className={`${styles.padBtn} ${styles.padOk}`} disabled={!agreed} onClick={() => setFlow({ who, stage: "signConsent" })}>
              同意，前往簽名
            </button>
          </div>
        </div>
      )}

      {/* ================= 看授權書 ================= */}
      {flow?.stage === "review" && who && (
        <div className={styles.reader} role="dialog" aria-modal="true" aria-label="確認授權書內容">
          <div className={styles.readerBody}>
            <h2 className={styles.readerTitle}>請{WHO_LABEL[who]}確認授權書內容</h2>
            <p>
              請核對不動產標示、雙方姓名與身分證字號。<b>授權事項以打勾的為限：第 {chosen.join("、")} 項</b>
              ，沒打勾的不在授權範圍。確認無誤後再簽名。
            </p>
            {reviewUrl ? <img className={styles.reviewImg} src={reviewUrl} alt="授權書" /> : <p>{reviewUrl === "" ? "授權書畫不出來，請關掉再試一次。" : "授權書準備中…"}</p>}
          </div>
          <div className={styles.readerBar}>
            <button type="button" className={styles.padBtn} onClick={closeFlow}>
              內容有誤，先不簽
            </button>
            <button type="button" className={`${styles.padBtn} ${styles.padOk}`} disabled={!reviewUrl} onClick={() => setFlow({ who, stage: "sign" })}>
              確認無誤，簽名
            </button>
          </div>
        </div>
      )}

      {flow?.stage === "signConsent" && who && (
        <SignaturePad
          title={`同意聲明書・${WHO_LABEL[who]}簽名`}
          hint={`立聲明書人：${draft[who].name.trim()}`}
          onCancel={closeFlow}
          onDone={(u) => onConsentSigned(who, u)}
        />
      )}
      {flow?.stage === "sign" && who && (
        <SignaturePad
          title={`授權書・${WHO_LABEL[who]}簽名`}
          hint={`${draft[who].name.trim()}｜授權事項第 ${chosen.join("、")} 項`}
          onCancel={closeFlow}
          onDone={(u) => onSigned(who, u)}
        />
      )}

      {/* ================= 存成圖片的結果 ================= */}
      {shots && (
        <div className={styles.shots} role="dialog" aria-modal="true" aria-label="存成圖片">
          <div className={styles.shotsBar}>
            <b>兩張圖做好了</b>
            <button type="button" className={styles.shotsClose} onClick={closeShots}>
              關閉
            </button>
          </div>
          <p className={styles.shotsMsg}>手機：長按圖片儲存，或按下面的分享直接傳 LINE。電腦：按每張底下的「下載」。</p>
          <div className={styles.shotsActions}>
            {canShare(shots.map((x) => x.file)) && (
              <button type="button" className={styles.shotsBtn} onClick={() => void share(shots.map((x) => x.file))}>
                兩張一起分享／儲存
              </button>
            )}
          </div>
          {msg && <p className={styles.shotsMsg}>{msg}</p>}
          {shots.map((x) => (
            <figure key={x.kind} className={styles.shot}>
              <img src={x.url} alt={POA_DOC_LABEL[x.kind]} />
              <figcaption>
                {POA_DOC_LABEL[x.kind]}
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
