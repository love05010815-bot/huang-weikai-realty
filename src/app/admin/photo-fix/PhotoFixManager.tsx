"use client";

/**
 * 照片美化的操作畫面。
 *  ① 去雜物：固定指令 → 複製 → 貼進他自己的 ChatGPT（免費路線，2026-12-21 他選的）。
 *  ② 調亮：丟照片進來就在瀏覽器裡調好，照片不上傳。
 * 規則全在 `@/lib/photo-fix`，這裡只管畫面。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/app/admin/_ui/icons";
import {
  addPixels, applyLuts, autoParams, buildLuts, buildPrompt, emptyHisto, fitSize, outputName,
  DEFAULT_PROMPT_OPTIONS, type PromptOptions,
} from "@/lib/photo-fix";
import styles from "./photoFix.module.css";

type Item = {
  id: string;
  file: File;
  before: string;
  after: string | null;
  blob: Blob | null;
  error: string | null;
};

const STRENGTHS = [
  { v: 0.7, label: "自然" },
  { v: 1, label: "標準" },
  { v: 1.3, label: "更亮" },
] as const;

const OPTS_KEY = "photo-fix:prompt-options";

async function brighten(file: File, strength: number): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const { w, h } = fitSize(bmp.width, bmp.height);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("瀏覽器不給畫布");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    // 統計不必看每個像素：每 7 個取一個就夠穩，4 百萬像素的照片快七倍。
    const params = autoParams(addPixels(emptyHisto(), img.data, 7), strength);
    applyLuts(img.data, buildLuts(params));
    ctx.putImageData(img, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("存不出 JPG"))), "image/jpeg", 0.92),
    );
  } finally {
    bmp.close();
  }
}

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

export default function PhotoFixManager() {
  /* ───── ① 去雜物指令 ───── */
  const [opts, setOpts] = useState<PromptOptions>(DEFAULT_PROMPT_OPTIONS);
  const [copied, setCopied] = useState<"ok" | "fail" | null>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const prompt = useMemo(() => buildPrompt(opts), [opts]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(OPTS_KEY);
      if (raw) {
        const o = JSON.parse(raw) as Partial<PromptOptions>;
        setOpts({
          brighten: typeof o.brighten === "boolean" ? o.brighten : DEFAULT_PROMPT_OPTIONS.brighten,
          removeFurniture: typeof o.removeFurniture === "boolean" ? o.removeFurniture : DEFAULT_PROMPT_OPTIONS.removeFurniture,
        });
      }
    } catch {
      /* 讀不到就用預設 */
    }
  }, []);

  const setOpt = (patch: Partial<PromptOptions>) => {
    setOpts((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(OPTS_KEY, JSON.stringify(next));
      } catch {
        /* 存不了不影響使用 */
      }
      return next;
    });
    setCopied(null);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied("ok");
    } catch {
      // 剪貼簿被擋：把文字框全選，讓他自己 Ctrl+C。
      promptRef.current?.focus();
      promptRef.current?.select();
      setCopied("fail");
    }
  };

  /* ───── ② 調亮 ───── */
  const [items, setItems] = useState<Item[]>([]);
  const [strength, setStrength] = useState<number>(1);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [peek, setPeek] = useState<string | null>(null);
  const itemsRef = useRef<Item[]>([]);
  itemsRef.current = items;
  const runRef = useRef(0);

  const process = useCallback(async (list: Item[], s: number) => {
    const run = (runRef.current += 1);
    setBusy(true);
    for (const it of list) {
      if (runRef.current !== run) return; // 中途又改了強度或加了照片：這一輪作廢
      try {
        const blob = await brighten(it.file, s);
        if (runRef.current !== run) return;
        const url = URL.createObjectURL(blob);
        setItems((prev) =>
          prev.map((p) => {
            if (p.id !== it.id) return p;
            if (p.after) URL.revokeObjectURL(p.after);
            return { ...p, after: url, blob, error: null };
          }),
        );
      } catch {
        setItems((prev) =>
          prev.map((p) =>
            p.id === it.id
              ? { ...p, after: null, blob: null, error: "這張讀不了。iPhone 的 HEIC 檔請先在手機「設定 → 相機 → 格式」改成「最相容」，或用 LINE 傳到電腦再存下來。" }
              : p,
          ),
        );
      }
    }
    if (runRef.current === run) setBusy(false);
  }, []);

  const addFiles = (files: FileList | File[]) => {
    const picked = Array.from(files).filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
    if (picked.length === 0) return;
    const fresh: Item[] = picked.map((file, i) => ({
      id: `${Date.now()}-${i}-${file.name}`,
      file,
      before: URL.createObjectURL(file),
      after: null,
      blob: null,
      error: null,
    }));
    const all = [...itemsRef.current, ...fresh];
    setItems(all);
    // 只處理還沒好的（新的＋上一輪被打斷的）。
    void process(all.filter((p) => !p.after && !p.error), strength);
  };

  const changeStrength = (s: number) => {
    if (s === strength) return;
    setStrength(s);
    setItems((prev) => prev.map((p) => (p.error ? p : { ...p, blob: null })));
    void process(itemsRef.current.filter((p) => !p.error), s);
  };

  const remove = (id: string) => {
    setItems((prev) => {
      const hit = prev.find((p) => p.id === id);
      if (hit) {
        URL.revokeObjectURL(hit.before);
        if (hit.after) URL.revokeObjectURL(hit.after);
      }
      return prev.filter((p) => p.id !== id);
    });
  };

  const clearAll = () => {
    runRef.current += 1;
    for (const p of itemsRef.current) {
      URL.revokeObjectURL(p.before);
      if (p.after) URL.revokeObjectURL(p.after);
    }
    setItems([]);
    setBusy(false);
  };

  const ready = items.filter((p) => p.blob);
  const saveAll = async () => {
    for (const p of ready) {
      if (p.blob) save(p.blob, outputName(p.file.name));
      // 連續下載中間要留空檔，不然 Chrome 只會存到第一張。
      await new Promise((r) => setTimeout(r, 350));
    }
  };

  useEffect(
    () => () => {
      for (const p of itemsRef.current) {
        URL.revokeObjectURL(p.before);
        if (p.after) URL.revokeObjectURL(p.after);
      }
    },
    [],
  );

  return (
    <div className={styles.wrap}>
      {/* ───────── ① 去雜物 ───────── */}
      <section className={styles.card}>
        <h2 className={styles.h2}>
          <span className={styles.step}>1</span> 去雜物 <span className={styles.count}>貼進你的 ChatGPT，免費</span>
        </h2>

        <div className={styles.optLabel}>家具怎麼處理</div>
        <div className={styles.segRow}>
          <button type="button" className={`${styles.seg} ${opts.removeFurniture ? styles.segOn : ""}`} onClick={() => setOpt({ removeFurniture: true })}>
            清成空屋（只留固定的）
          </button>
          <button type="button" className={`${styles.seg} ${!opts.removeFurniture ? styles.segOn : ""}`} onClick={() => setOpt({ removeFurniture: false })}>
            家具留著，只清雜物
          </button>
        </div>
        <label className={styles.checkRow}>
          <input type="checkbox" className={styles.check} checked={opts.brighten} onChange={(e) => setOpt({ brighten: e.target.checked })} />
          照片偏暗，請 ChatGPT 一併調亮
        </label>

        <div className={styles.btnRow}>
          <button type="button" className={styles.primary} onClick={copy}>
            <Icon name="list" size={18} /> {copied === "ok" ? "已複製，去 ChatGPT 貼上" : "複製指令"}
          </button>
          <a className={styles.ghostLink} href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">
            開啟 ChatGPT ↗
          </a>
        </div>
        {copied === "fail" && <p className={styles.note}>瀏覽器不讓我直接複製。下面的指令已經全選，按 Ctrl+C 就好。</p>}

        <ol className={styles.steps}>
          <li>按「複製指令」。</li>
          <li>到 ChatGPT 開新對話，把照片拖進去、貼上指令、送出。<b>一次一張</b>，多張一起丟它容易漏改。</li>
          <li>成品點開按下載。雜物沒清乾淨就回它一句「左下角那包東西也移掉」。</li>
        </ol>
        <p className={styles.tip}>
          <b>省掉每次貼指令：</b>在 ChatGPT 左側建一個「專案」（例如叫「房屋照片去雜物」），把這段指令貼進專案的「指示」存起來。
          之後進那個專案<b>丟照片就好，不用再貼</b>。
        </p>
        <details className={styles.details}>
          <summary>看指令內容</summary>
          <textarea ref={promptRef} className={styles.prompt} readOnly value={prompt} rows={16} />
        </details>
        <p className={styles.hint}>
          指令已經寫死「不准改格局、窗外、地板，不准修掉牆面瑕疵，不准加東西」。成品還是要<b>跟原圖對一眼</b>：
          AI 偶爾會把插座、冷氣孔一起抹掉，或把窗外換成別的景。
        </p>
      </section>

      {/* ───────── ② 調亮 ───────── */}
      <section className={styles.card}>
        <h2 className={styles.h2}>
          <span className={styles.step}>2</span> 一鍵調亮 <span className={styles.count}>可一次多張，照片不會上傳</span>
        </h2>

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
            addFiles(e.dataTransfer.files);
          }}
        >
          <input
            type="file"
            accept="image/*,.heic,.heif"
            multiple
            className={styles.fileInput}
            onChange={(e) => {
              if (e.target.files) addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <Icon name="image" size={26} />
          <span className={styles.dropMain}>把照片拖進來，或點這裡選</span>
          <span className={styles.dropSub}>丟進來就自動調好，不用再按別的</span>
        </label>

        {items.length > 0 && (
          <>
            <div className={styles.toolbar}>
              <div className={styles.segRowTight}>
                {STRENGTHS.map((s) => (
                  <button
                    key={s.v}
                    type="button"
                    className={`${styles.seg} ${strength === s.v ? styles.segOn : ""}`}
                    onClick={() => changeStrength(s.v)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <div className={styles.toolbarRight}>
                <span className={styles.status}>
                  {busy ? `處理中… ${ready.length}／${items.filter((p) => !p.error).length}` : `${ready.length} 張好了`}
                </span>
                <button type="button" className={styles.primarySm} onClick={saveAll} disabled={ready.length === 0 || busy}>
                  全部下載（{ready.length}）
                </button>
                <button type="button" className={styles.ghost} onClick={clearAll}>
                  清空
                </button>
              </div>
            </div>

            <ul className={styles.grid}>
              {items.map((p) => {
                const showBefore = peek === p.id || !p.after;
                return (
                  <li key={p.id} className={styles.tile}>
                    <div className={styles.thumbBox}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {!p.error && <img className={styles.thumb} src={showBefore ? p.before : (p.after ?? p.before)} alt={p.file.name} />}
                      <span className={`${styles.badge} ${showBefore ? "" : styles.badgeOn}`}>
                        {p.error ? "讀不了" : !p.after ? "處理中…" : showBefore ? "原圖" : "調亮後"}
                      </span>
                    </div>
                    <div className={styles.tileName} title={p.file.name}>{p.file.name}</div>
                    {p.error ? (
                      <p className={styles.rowError}>{p.error}</p>
                    ) : (
                      <div className={styles.tileBtns}>
                        <button
                          type="button"
                          className={styles.ghost}
                          disabled={!p.after}
                          onPointerDown={() => setPeek(p.id)}
                          onPointerUp={() => setPeek(null)}
                          onPointerLeave={() => setPeek(null)}
                          onPointerCancel={() => setPeek(null)}
                        >
                          按住看原圖
                        </button>
                        <button
                          type="button"
                          className={styles.primarySm}
                          disabled={!p.blob}
                          onClick={() => p.blob && save(p.blob, outputName(p.file.name))}
                        >
                          下載
                        </button>
                      </div>
                    )}
                    <button type="button" className={styles.removeBtn} onClick={() => remove(p.id)} aria-label={`移除 ${p.file.name}`}>
                      ×
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        <p className={styles.hint}>
          這一段只調亮度、對比與白平衡，<b>不會動照片裡的任何東西</b>，所以雜物清不掉——要清雜物用上面第 1 段。
          下載的檔名是「原檔名_美化.jpg」，長邊超過 2400 會縮到 2400。
        </p>
      </section>
    </div>
  );
}
