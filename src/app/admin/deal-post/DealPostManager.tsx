"use client";

/**
 * 成交文的操作畫面。
 *  ① 成交資料：區域／社區名／成交年月＋他自己打的敘述。
 *  ② FB 文案：固定指令 → 複製 → 貼進他自己的 ChatGPT（免費路線，同照片美化）。
 *  ③ 海報：合照丟進來，瀏覽器畫 1080×1080，照片不上傳。
 * 規則在 `@/lib/deal-post`、下筆在 `./draw`，這裡只管畫面。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/app/admin/_ui/icons";
import {
  AREA_SUGGESTIONS, DEFAULT_INPUT, HEADLINES, POSTER_STYLES, TONES,
  buildPrompt, communityWarning, currentMonth, missingForPoster, missingForPrompt, parseMonth, posterFileName, posterText,
  type DealInput, type OwnerInfo, type PosterStyle,
} from "@/lib/deal-post";
import { drawPoster, type PosterPhoto } from "./draw";
import styles from "./dealPost.module.css";

const DRAFT_KEY = "deal-post:draft";
const PREF_KEY = "deal-post:prefs";

type Prefs = { style: PosterStyle; headline: string; signature: boolean };
const DEFAULT_PREFS: Prefs = { style: "festive", headline: HEADLINES[0], signature: false };

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export default function DealPostManager({ owner }: { owner: OwnerInfo }) {
  const [input, setInput] = useState<DealInput>(DEFAULT_INPUT);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [loaded, setLoaded] = useState(false);

  /* ───── 草稿：文字存瀏覽器，照片不存 ───── */
  useEffect(() => {
    let next: DealInput = { ...DEFAULT_INPUT, month: currentMonth() };
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const o = JSON.parse(raw) as Partial<DealInput>;
        next = {
          area: typeof o.area === "string" ? o.area : next.area,
          community: typeof o.community === "string" ? o.community : next.community,
          month: typeof o.month === "string" && parseMonth(o.month) ? o.month : next.month,
          dateStyle: o.dateStyle === "ad" ? "ad" : "roc",
          story: typeof o.story === "string" ? o.story : next.story,
          tone: TONES.some((t) => t.v === o.tone) ? (o.tone as DealInput["tone"]) : next.tone,
          withContact: typeof o.withContact === "boolean" ? o.withContact : next.withContact,
        };
      }
      const rawPref = localStorage.getItem(PREF_KEY);
      if (rawPref) {
        const p = JSON.parse(rawPref) as Partial<Prefs>;
        setPrefs({
          style: POSTER_STYLES.some((s) => s.v === p.style) ? (p.style as PosterStyle) : DEFAULT_PREFS.style,
          headline: typeof p.headline === "string" && p.headline.trim() ? p.headline : DEFAULT_PREFS.headline,
          signature: typeof p.signature === "boolean" ? p.signature : DEFAULT_PREFS.signature,
        });
      }
    } catch {
      /* 讀不到就用預設 */
    }
    setInput(next);
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(input));
      localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
    } catch {
      /* 存不了不影響使用 */
    }
  }, [input, prefs, loaded]);

  const set = (patch: Partial<DealInput>) => {
    setInput((prev) => ({ ...prev, ...patch }));
    setCopied(null);
  };
  const setPref = (patch: Partial<Prefs>) => setPrefs((prev) => ({ ...prev, ...patch }));

  /* ───── 成交年月：民國年＋月兩個下拉 ───── */
  const ym = parseMonth(input.month) ?? parseMonth(currentMonth())!;
  const thisYear = new Date().getFullYear();
  const years = [thisYear, thisYear - 1, thisYear - 2];
  if (!years.includes(ym.y)) years.push(ym.y);
  const setYm = (y: number, m: number) => set({ month: `${y}-${String(m).padStart(2, "0")}` });

  /* ───── ② 文案指令 ───── */
  const [copied, setCopied] = useState<"ok" | "fail" | null>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const prompt = useMemo(() => buildPrompt(input, owner), [input, owner]);
  const promptMissing = missingForPrompt(input);

  const copy = async () => {
    if (promptMissing.length > 0) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied("ok");
    } catch {
      promptRef.current?.focus();
      promptRef.current?.select();
      setCopied("fail");
    }
  };

  /* ───── ③ 海報 ───── */
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [photo, setPhoto] = useState<PosterPhoto | null>(null);
  const [photoName, setPhotoName] = useState("");
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [focus, setFocus] = useState({ x: 0.5, y: 0.35 });
  const [dragOver, setDragOver] = useState(false);
  const [saving, setSaving] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const bitmapRef = useRef<ImageBitmap | null>(null);

  useEffect(() => {
    setCanShare(typeof navigator !== "undefined" && typeof navigator.canShare === "function" && /Android|iPhone|iPad/i.test(navigator.userAgent));
    return () => bitmapRef.current?.close();
  }, []);

  const signature = prefs.signature ? `${owner.company}　${owner.name}` : "";
  const text = useMemo(() => posterText(input, prefs.headline, signature), [input, prefs.headline, signature]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawPoster(canvas, { style: prefs.style, text, photo, zoom, fx: focus.x, fy: focus.y });
  }, [prefs.style, text, photo, zoom, focus]);

  const loadPhoto = async (file: File | undefined) => {
    if (!file) return;
    setPhotoError(null);
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      bitmapRef.current?.close();
      bitmapRef.current = bmp;
      setPhoto({ source: bmp, width: bmp.width, height: bmp.height });
      setPhotoName(file.name);
      setZoom(1);
      setFocus({ x: 0.5, y: 0.35 });
    } catch {
      setPhotoError("這張讀不了。iPhone 的 HEIC 檔請先在手機「設定 → 相機 → 格式」改成「最相容」，或用 LINE 傳到電腦再存下來。");
    }
  };

  // 直接在預覽圖上拖，調整照片取景。
  const drag = useRef<{ x: number; y: number; fx: number; fy: number; w: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!photo) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, fx: focus.x, fy: focus.y, w: e.currentTarget.getBoundingClientRect().width };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) return;
    const k = 1.4 / d.w;
    setFocus({ x: clamp01(d.fx - (e.clientX - d.x) * k), y: clamp01(d.fy - (e.clientY - d.y) * k) });
  };
  const endDrag = () => {
    drag.current = null;
  };

  const posterMissing = missingForPoster(input, !!photo);
  const warn = communityWarning(input.community);

  const toBlob = useCallback(
    () =>
      new Promise<Blob>((resolve, reject) => {
        const canvas = canvasRef.current;
        if (!canvas) return reject(new Error("沒有畫布"));
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("存不出 JPG"))), "image/jpeg", 0.93);
      }),
    [],
  );

  const download = async () => {
    if (posterMissing.length > 0) return;
    setSaving(true);
    try {
      save(await toBlob(), posterFileName(input));
    } finally {
      setSaving(false);
    }
  };

  const share = async () => {
    if (posterMissing.length > 0) return;
    try {
      const file = new File([await toBlob()], posterFileName(input), { type: "image/jpeg" });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
      else save(file, file.name);
    } catch {
      /* 他按了取消 */
    }
  };

  const reset = () => {
    if (!window.confirm("清空這一篇的資料與照片，開始做下一篇？")) return;
    bitmapRef.current?.close();
    bitmapRef.current = null;
    setPhoto(null);
    setPhotoName("");
    setPhotoError(null);
    setZoom(1);
    setInput({ ...DEFAULT_INPUT, month: currentMonth(), dateStyle: input.dateStyle, tone: input.tone, withContact: input.withContact });
    setCopied(null);
  };

  const customHeadline = !(HEADLINES as readonly string[]).includes(prefs.headline);

  return (
    <div className={styles.wrap}>
      {/* ───────── ① 成交資料 ───────── */}
      <section className={styles.card}>
        <h2 className={styles.h2}>
          <span className={styles.step}>1</span> 這次成交 <span className={styles.count}>文案與海報共用</span>
        </h2>

        <div className={styles.fields}>
          <label className={styles.field}>
            <span className={styles.label}>區域</span>
            <input
              className={styles.input}
              list="deal-post-areas"
              value={input.area}
              onChange={(e) => set({ area: e.target.value })}
              placeholder="例：梧棲區"
              autoComplete="off"
            />
            <datalist id="deal-post-areas">
              {AREA_SUGGESTIONS.map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
          </label>
          <label className={styles.field}>
            <span className={styles.label}>社區名（沒有就空著）</span>
            <input
              className={styles.input}
              value={input.community}
              onChange={(e) => set({ community: e.target.value })}
              placeholder="例：協和丰景"
              autoComplete="off"
            />
          </label>
          <div className={styles.field}>
            <span className={styles.label}>成交年月</span>
            <div className={styles.ymRow}>
              <select className={styles.input} value={ym.y} onChange={(e) => setYm(Number(e.target.value), ym.m)} aria-label="成交年">
                {years.sort((a, b) => b - a).map((y) => (
                  <option key={y} value={y}>
                    民國 {y - 1911} 年
                  </option>
                ))}
              </select>
              <select className={styles.input} value={ym.m} onChange={(e) => setYm(ym.y, Number(e.target.value))} aria-label="成交月">
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    {m} 月
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
        {warn && <p className={styles.note}>{warn}</p>}

        <label className={styles.field} style={{ marginTop: 14 }}>
          <span className={styles.label}>
            成交敘述 <span className={styles.labelSub}>想到什麼打什麼：怎麼接到的、過程卡在哪、最後怎麼成的、想謝誰</span>
          </span>
          <textarea
            className={styles.textarea}
            rows={7}
            value={input.story}
            onChange={(e) => set({ story: e.target.value })}
            placeholder={"例：屋主是老客戶介紹的，一開始開價偏高，帶看了兩個月都沒人出價。後來一起重新看了附近的成交行情、調整價格，第三週就遇到一對剛結婚的夫妻，看一次就決定了。謝謝屋主一路相信我的建議。"}
          />
        </label>
        <p className={styles.hint}>
          門牌、樓層、客戶姓名、金額就算打在敘述裡，指令也會要求 ChatGPT 拿掉；但<b>貼文前自己還是要再看一眼</b>。文字會暫存在這台裝置的瀏覽器，照片不會。
        </p>
      </section>

      {/* ───────── ② FB 文案 ───────── */}
      <section className={styles.card}>
        <h2 className={styles.h2}>
          <span className={styles.step}>2</span> FB 文案 <span className={styles.count}>貼進你的 ChatGPT，免費</span>
        </h2>

        <div className={styles.optLabel}>語氣</div>
        <div className={styles.segRow}>
          {TONES.map((t) => (
            <button key={t.v} type="button" className={`${styles.seg} ${input.tone === t.v ? styles.segOn : ""}`} onClick={() => set({ tone: t.v })}>
              {t.label}
            </button>
          ))}
        </div>
        <label className={styles.checkRow}>
          <input type="checkbox" className={styles.check} checked={input.withContact} onChange={(e) => set({ withContact: e.target.checked })} />
          文末附上 LINE 與電話
        </label>

        <div className={styles.btnRow}>
          <button type="button" className={styles.primary} onClick={copy} disabled={promptMissing.length > 0}>
            <Icon name="list" size={18} /> {copied === "ok" ? "已複製，去 ChatGPT 貼上" : "複製指令"}
          </button>
          <a className={styles.ghostLink} href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">
            開啟 ChatGPT ↗
          </a>
        </div>
        {promptMissing.length > 0 && <p className={styles.need}>還不能複製，上面第 1 段還缺：{promptMissing.join("、")}</p>}
        {copied === "fail" && <p className={styles.note}>瀏覽器不讓我直接複製。下面的指令已經全選，按 Ctrl+C 就好。</p>}

        <ol className={styles.steps}>
          <li>按「複製指令」，到 ChatGPT 開新對話貼上送出。</li>
          <li>它會給「版本一」完整版和「版本二」短版，挑一個複製到粉專。</li>
          <li>不滿意就直接回它：「開頭再吸睛一點」「短一點」「不要這麼正式」。</li>
        </ol>
        <details className={styles.details} open={copied === "fail"}>
          <summary>看指令內容</summary>
          <textarea ref={promptRef} className={styles.prompt} readOnly value={prompt} rows={18} />
        </details>
      </section>

      {/* ───────── ③ 海報 ───────── */}
      <section className={styles.card}>
        <h2 className={styles.h2}>
          <span className={styles.step}>3</span> 正方形海報 <span className={styles.count}>1080×1080，照片不會上傳</span>
        </h2>

        <div className={styles.posterGrid}>
          <div className={styles.controls}>
            <label
              className={`${styles.drop} ${dragOver ? styles.dropOver : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                void loadPhoto(e.dataTransfer.files[0]);
              }}
            >
              <input
                type="file"
                accept="image/*,.heic,.heif"
                className={styles.fileInput}
                onChange={(e) => {
                  void loadPhoto(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <Icon name="image" size={24} />
              <span className={styles.dropMain}>{photo ? "換一張合照" : "把合照拖進來，或點這裡選"}</span>
              <span className={styles.dropSub}>{photo ? photoName : "跟客戶的合照一張"}</span>
            </label>
            {photoError && <p className={styles.rowError}>{photoError}</p>}

            <div className={styles.optLabel}>版型</div>
            <div className={styles.styleRow}>
              {POSTER_STYLES.map((s) => (
                <button
                  key={s.v}
                  type="button"
                  className={`${styles.seg} ${prefs.style === s.v ? styles.segOn : ""}`}
                  onClick={() => setPref({ style: s.v })}
                  title={s.hint}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className={styles.optLabel}>大字</div>
            <div className={styles.chipRow}>
              {HEADLINES.map((h) => (
                <button key={h} type="button" className={`${styles.chip} ${prefs.headline === h ? styles.segOn : ""}`} onClick={() => setPref({ headline: h })}>
                  {h}
                </button>
              ))}
            </div>
            <input
              className={styles.input}
              style={{ marginTop: 8 }}
              value={customHeadline ? prefs.headline : ""}
              onChange={(e) => setPref({ headline: e.target.value || HEADLINES[0] })}
              placeholder="或自己打（最多 8 個字）"
              maxLength={8}
              aria-label="自訂大字"
            />

            <div className={styles.optLabel}>
              照片取景 <span className={styles.labelSub}>直接在海報上拖也可以</span>
            </div>
            <div className={styles.sliderRow}>
              <span>放大</span>
              <input
                type="range"
                min={1}
                max={3}
                step={0.02}
                value={zoom}
                disabled={!photo}
                onChange={(e) => setZoom(Number(e.target.value))}
                className={styles.slider}
                aria-label="照片放大"
              />
            </div>

            <div className={styles.segRowTight} style={{ marginTop: 14 }}>
              <button type="button" className={`${styles.seg} ${input.dateStyle === "roc" ? styles.segOn : ""}`} onClick={() => set({ dateStyle: "roc" })}>
                民國年
              </button>
              <button type="button" className={`${styles.seg} ${input.dateStyle === "ad" ? styles.segOn : ""}`} onClick={() => set({ dateStyle: "ad" })}>
                西元年
              </button>
            </div>
            <label className={styles.checkRow}>
              <input type="checkbox" className={styles.check} checked={prefs.signature} onChange={(e) => setPref({ signature: e.target.checked })} />
              角落加一行署名「{owner.company}　{owner.name}」
            </label>
          </div>

          <div className={styles.previewCol}>
            <canvas
              ref={canvasRef}
              className={`${styles.canvas} ${photo ? styles.canvasDrag : ""}`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              aria-label="成交海報預覽"
            />
            <div className={styles.btnRow}>
              <button type="button" className={styles.primary} onClick={download} disabled={posterMissing.length > 0 || saving}>
                <Icon name="download" size={18} /> 下載海報
              </button>
              {canShare && (
                <button type="button" className={styles.ghostBig} onClick={share} disabled={posterMissing.length > 0}>
                  存到手機／分享
                </button>
              )}
            </div>
            {posterMissing.length > 0 && <p className={styles.need}>還不能下載，還缺：{posterMissing.join("、")}</p>}
          </div>
        </div>

        <p className={styles.hint}>
          海報只會印<b>大字、社區名（或區域）、成交年月</b>，不印門牌、樓層、姓名與金額。合照會公開在粉專，<b>發之前請確認客戶同意露臉</b>。
        </p>
      </section>

      <button type="button" className={styles.ghost} onClick={reset}>
        清空，做下一篇
      </button>
    </div>
  );
}
