"use client";

/**
 * 套房投報率試算 —— 左邊填（案名／開價／每間租金／備註），右邊是印出來的那張紙。
 *
 * ⚠️ 全部在瀏覽器裡做、不進資料庫：每一棟存成一張，放在這台瀏覽器的 localStorage，
 *    換一台電腦或手機看不到（要跨裝置得改存資料庫，那是另一件事）。
 * ⚠️ 右邊那張紙是純文字不是輸入框：備註要能自動換行、列印時也不會有灰色提示字印進 PDF。
 * ⚠️ 算法只在 `src/lib/suite-yield.ts`，這裡不要自己算。
 * ⚠️ 照片（2026-12-09）：表格只記照片 id 與說明，圖檔在 IndexedDB（`photoStore.ts`），印在第二頁、兩版都印。
 *    圖檔存不進去（無痕視窗）時照片仍留在這個分頁裡可以印，只是關掉就沒了 —— 會明講。
 */
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Icon } from "@/app/admin/_ui/icons";
import { OWNER } from "@/config/owner";
import {
  MAX_EXPENSES,
  MAX_PHOTOS,
  MAX_ROOMS,
  MAX_SHEETS,
  calcYield,
  cloneSheet,
  emptyExpense,
  emptyRoom,
  expenseBreakdown,
  listedRooms,
  newId,
  type YieldExpense,
  type YieldPhoto,
  emptySheet,
  fmtInt,
  fmtPct,
  fmtWan,
  fmtYuanAsWan,
  parseAmount,
  reviveStore,
  type YieldRoom,
  type YieldSheet,
  type YieldStore,
} from "@/lib/suite-yield";
import { deletePhotos, getPhoto, putPhoto, shrinkImage } from "./photoStore";
import styles from "./yield.module.css";

const STORE_KEY = "suite-yield-v1";

export default function YieldManager() {
  const [store, setStore] = useState<YieldStore | null>(null);
  const [saveErr, setSaveErr] = useState(false);
  // 客戶版＝整張；同事版＝備註以下（提醒小字、他的聯絡資料、經紀業字號）整段不印。不存起來，每次進來都是客戶版。
  const [variant, setVariant] = useState<"client" | "peer">("client");

  useEffect(() => {
    let raw: unknown = null;
    try {
      const text = localStorage.getItem(STORE_KEY);
      if (text) raw = JSON.parse(text);
    } catch {
      /* 讀不到就開一張空白的 */
    }
    setStore(reviveStore(raw));
  }, []);

  useEffect(() => {
    if (!store) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(store));
      setSaveErr(false);
    } catch {
      setSaveErr(true);
    }
  }, [store]);

  // ---- 照片：id → 這個分頁裡的 blob URL（""＝找過了、這台瀏覽器沒有這張的圖檔） ----
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [photoMsg, setPhotoMsg] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const urlsRef = useRef(urls);
  urlsRef.current = urls;

  const curPhotos = store ? (store.sheets.find((s) => s.id === store.currentId) ?? store.sheets[0]).photos : [];
  const photoKey = curPhotos.map((p) => p.id).join(",");
  useEffect(() => {
    if (!photoKey) return;
    let dead = false;
    const need = photoKey.split(",").filter((id) => !(id in urlsRef.current));
    if (need.length === 0) return;
    (async () => {
      const got: Record<string, string> = {};
      for (const id of need) {
        try {
          const blob = await getPhoto(id);
          got[id] = blob ? URL.createObjectURL(blob) : "";
        } catch {
          got[id] = "";
        }
      }
      if (dead) {
        Object.values(got).forEach((u) => u && URL.revokeObjectURL(u));
        return;
      }
      setUrls((m) => ({ ...got, ...m }));
    })();
    return () => {
      dead = true;
    };
  }, [photoKey]);
  useEffect(
    () => () => {
      Object.values(urlsRef.current).forEach((u) => u && URL.revokeObjectURL(u));
    },
    [],
  );

  if (!store) return <p className={styles.hint}>讀取中…</p>;

  const sheet = store.sheets.find((s) => s.id === store.currentId) ?? store.sheets[0];
  const result = calcYield(sheet);
  const bad = new Set(result.badRentIds);

  const patchSheet = (p: Partial<YieldSheet>) =>
    setStore((st) =>
      st ? { ...st, sheets: st.sheets.map((s) => (s.id === sheet.id ? { ...s, ...p, updatedAt: Date.now() } : s)) } : st,
    );
  const setRooms = (fn: (rooms: YieldRoom[]) => YieldRoom[]) => patchSheet({ rooms: fn(sheet.rooms) });
  const patchRoom = (id: string, p: Partial<YieldRoom>) => setRooms((rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const badExp = new Set(result.badExpenseIds);
  const setExpenses = (fn: (list: YieldExpense[]) => YieldExpense[]) => patchSheet({ expenses: fn(sheet.expenses) });
  const patchExpense = (id: string, p: Partial<YieldExpense>) =>
    setExpenses((list) => list.map((e) => (e.id === id ? { ...e, ...p } : e)));
  const moveRoom = (idx: number, dir: -1 | 1) =>
    setRooms((rs) => {
      const to = idx + dir;
      if (to < 0 || to >= rs.length) return rs;
      const next = [...rs];
      [next[idx], next[to]] = [next[to], next[idx]];
      return next;
    });

  // 照片的增刪是非同步的（縮圖、寫 IndexedDB），做完時他可能已經切到別張表 —— 一律指名哪一張，不用當下的 sheet
  const setPhotosOf = (sheetId: string, fn: (list: YieldPhoto[]) => YieldPhoto[]) =>
    setStore((st) =>
      st ? { ...st, sheets: st.sheets.map((s) => (s.id === sheetId ? { ...s, photos: fn(s.photos), updatedAt: Date.now() } : s)) } : st,
    );
  const forgetUrls = (ids: string[]) =>
    setUrls((m) => {
      const next = { ...m };
      for (const id of ids) {
        if (next[id]) URL.revokeObjectURL(next[id]);
        delete next[id];
      }
      return next;
    });

  async function onPickPhotos(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ""; // 同一張可以再選一次
    if (files.length === 0) return;
    const sheetId = sheet.id;
    const room = MAX_PHOTOS - sheet.photos.length;
    const imgs = files.filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name));
    const take = imgs.slice(0, Math.max(0, room));
    setPhotoBusy(true);
    setPhotoMsg("");
    let added = 0;
    let unreadable = 0;
    let notSaved = 0;
    for (const file of take) {
      let blob: Blob;
      try {
        blob = await shrinkImage(file);
      } catch {
        unreadable += 1;
        continue;
      }
      const id = newId("p");
      try {
        await putPhoto(id, blob);
      } catch {
        notSaved += 1; // 存不進去也照樣放上去，這個分頁還開著就印得出來
      }
      const url = URL.createObjectURL(blob);
      setUrls((m) => ({ ...m, [id]: url }));
      setPhotosOf(sheetId, (list) => (list.length >= MAX_PHOTOS ? list : [...list, { id, caption: "" }]));
      added += 1;
    }
    setPhotoBusy(false);
    const parts: string[] = [];
    if (added > 0) parts.push(`已放上 ${added} 張`);
    if (unreadable > 0) parts.push(`${unreadable} 張讀不了（iPhone 的 HEIC 檔請先轉成 JPG）`);
    if (files.length - imgs.length > 0) parts.push(`${files.length - imgs.length} 個不是照片、沒有放`);
    if (imgs.length > take.length) parts.push(`最多 ${MAX_PHOTOS} 張，多的 ${imgs.length - take.length} 張沒有放`);
    if (notSaved > 0) parts.push(`${notSaved} 張存不進這個瀏覽器（可能是無痕視窗），關掉分頁就沒了，請先存成 PDF`);
    setPhotoMsg(parts.join("；"));
  }
  function removePhoto(id: string) {
    setPhotosOf(sheet.id, (list) => list.filter((p) => p.id !== id));
    forgetUrls([id]);
    deletePhotos([id]).catch(() => {});
    setPhotoMsg("");
  }
  const patchPhoto = (id: string, caption: string) =>
    setPhotosOf(sheet.id, (list) => list.map((p) => (p.id === id ? { ...p, caption } : p)));
  const movePhoto = (idx: number, dir: -1 | 1) =>
    setPhotosOf(sheet.id, (list) => {
      const to = idx + dir;
      if (to < 0 || to >= list.length) return list;
      const next = [...list];
      [next[idx], next[to]] = [next[to], next[idx]];
      return next;
    });

  function addSheet() {
    const s = emptySheet();
    setStore((st) => (st ? { sheets: [s, ...st.sheets], currentId: s.id } : st));
  }
  async function copySheet() {
    const s = cloneSheet(sheet);
    // 圖檔照同樣順序各複製一份（cloneSheet 給了新 id）；複製不成的那張就不帶過去，不留一格破圖
    const kept: YieldPhoto[] = [];
    for (let i = 0; i < s.photos.length; i += 1) {
      try {
        const blob = await getPhoto(sheet.photos[i].id);
        if (!blob) continue;
        await putPhoto(s.photos[i].id, blob);
        kept.push(s.photos[i]);
      } catch {
        /* 這張不帶 */
      }
    }
    const lost = s.photos.length - kept.length;
    s.photos = kept;
    setStore((st) => (st ? { sheets: [s, ...st.sheets], currentId: s.id } : st));
    setPhotoMsg(lost > 0 ? `有 ${lost} 張照片沒能複製過來，請在新的這張重新選。` : "");
  }
  function delSheet() {
    if (!window.confirm(`刪掉「${sheet.name || "未命名"}」這一張？${sheet.photos.length > 0 ? "照片也會一起刪掉，" : ""}刪了救不回來。`)) return;
    const gone = sheet.photos.map((p) => p.id);
    forgetUrls(gone);
    deletePhotos(gone).catch(() => {});
    setPhotoMsg("");
    setStore((st) => {
      if (!st) return st;
      const rest = st.sheets.filter((s) => s.id !== sheet.id);
      const sheets = rest.length > 0 ? rest : [emptySheet()];
      return { sheets, currentId: sheets[0].id };
    });
  }
  function doPrint() {
    // 另存 PDF 時瀏覽器拿分頁標題當檔名 —— 印的那一下換成案名，印完換回來
    const old = document.title;
    const name = sheet.name.trim();
    const tail = variant === "peer" ? "投報率試算_同事版" : "投報率試算";
    document.title = name ? `${name}_${tail}` : tail;
    const back = () => {
      document.title = old;
      window.removeEventListener("afterprint", back);
    };
    window.addEventListener("afterprint", back);
    window.print();
  }

  const full = store.sheets.length >= MAX_SHEETS;
  const printExpenses = sheet.expenses.filter((e) => e.name.trim() || e.amount.trim());
  const printRooms = listedRooms(sheet.rooms);
  const photoCount = sheet.photos.length;
  // 第二頁的排法：1～2 張一欄、3 張以上兩欄；列高跟著張數走，6 張剛好一張 A4
  const photoLayout = photoCount <= 1 ? styles.ph1 : photoCount === 2 ? styles.ph2 : photoCount <= 4 ? styles.ph4 : styles.ph6;

  return (
    <div className={styles.wrap}>
      {/* ================= 操作區 ================= */}
      <div className={styles.panel}>
        <section className={styles.card}>
          <h2 className={styles.h2}>
            ① 哪一棟 <span className={styles.count}>已存 {store.sheets.length} 張</span>
          </h2>
          <select
            className={styles.input}
            value={sheet.id}
            onChange={(e) => {
              setPhotoMsg("");
              setStore((st) => (st ? { ...st, currentId: e.target.value } : st));
            }}
            aria-label="選擇已存的試算表"
          >
            {store.sheets.map((s) => {
              const r = calcYield(s);
              return (
                <option key={s.id} value={s.id}>
                  {s.name.trim() || "（未命名）"}
                  {r.yieldPct != null ? `｜${fmtPct(r.yieldPct)}%` : ""}
                </option>
              );
            })}
          </select>
          <div className={styles.btnRow}>
            <button type="button" className={styles.ghost} onClick={addSheet} disabled={full}>＋ 新增一棟</button>
            <button type="button" className={styles.ghost} onClick={copySheet} disabled={full}>複製這一張</button>
            <button type="button" className={styles.ghost} onClick={delSheet}>刪除這一張</button>
          </div>
          <p className={styles.hint}>
            打什麼就自動存什麼，存在<b>這台裝置的這個瀏覽器</b>裡，換電腦或手機看不到。
          </p>
          {saveErr && <p className={styles.warn} role="alert">這個瀏覽器存不進去（可能是無痕視窗或空間滿了），關掉分頁資料就沒了，請先存成 PDF。</p>}
        </section>

        <section className={styles.card}>
          <h2 className={styles.h2}>② 房屋資料</h2>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>案名（會印在紙上，也是 PDF 檔名）</span>
            <input className={styles.input} value={sheet.name} onChange={(e) => patchSheet({ name: e.target.value })} placeholder="例：梧棲大智路透天套房" />
          </label>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>地址／位置（可不填，不填就不印）</span>
            <input className={styles.input} value={sheet.address} onChange={(e) => patchSheet({ address: e.target.value })} placeholder="例：梧棲區大智路一段" />
          </label>
          <div className={styles.two}>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>開價（萬）</span>
              <input
                className={`${styles.input} ${result.badPrice ? styles.inputBad : ""}`}
                value={sheet.price}
                onChange={(e) => patchSheet({ price: e.target.value })}
                placeholder="例：1980"
                inputMode="decimal"
                aria-invalid={result.badPrice}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>製表日期</span>
              <input className={styles.input} value={sheet.date} onChange={(e) => patchSheet({ date: e.target.value })} />
            </label>
          </div>
          {result.badPrice && <p className={styles.warn} role="alert">開價看不懂，請只打數字，單位是萬（例：1980）。</p>}
        </section>

        <section className={styles.card}>
          <h2 className={styles.h2}>
            ③ 每間租金 <span className={styles.count}>{result.roomCount} 間・月租合計 {fmtInt(result.monthly)} 元</span>
          </h2>
          <p className={styles.hint} style={{ marginTop: 0 }}>租金打每月多少元；空房就留空白，會算 0。</p>
          {sheet.rooms.map((room, i) => {
            const isBad = bad.has(room.id);
            return (
              <div key={room.id} className={`${styles.room} ${isBad ? styles.roomBad : ""}`}>
                <div className={styles.roomTop}>
                  <input
                    className={`${styles.input} ${styles.roomName}`}
                    value={room.name}
                    onChange={(e) => patchRoom(room.id, { name: e.target.value })}
                    placeholder="房間（例：2F-A）"
                    aria-label={`第 ${i + 1} 間的名稱`}
                  />
                  <input
                    className={`${styles.input} ${styles.roomRent} ${isBad ? styles.inputBad : ""}`}
                    value={room.rent}
                    onChange={(e) => patchRoom(room.id, { rent: e.target.value })}
                    placeholder="月租金（元）"
                    inputMode="numeric"
                    aria-label={`${room.name || `第 ${i + 1} 間`} 月租金`}
                    aria-invalid={isBad}
                  />
                  <button type="button" className={styles.iconBtn} onClick={() => moveRoom(i, -1)} disabled={i === 0} aria-label={`${room.name} 往上移`} title="往上移">
                    <Icon name="chevronUp" size={15} />
                  </button>
                  <button type="button" className={styles.iconBtn} onClick={() => moveRoom(i, 1)} disabled={i === sheet.rooms.length - 1} aria-label={`${room.name} 往下移`} title="往下移">
                    <Icon name="chevronDown" size={15} />
                  </button>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    onClick={() => setRooms((rs) => rs.filter((r) => r.id !== room.id))}
                    aria-label={`刪除 ${room.name}`}
                    title="刪除這一間"
                  >
                    <Icon name="close" size={15} />
                  </button>
                </div>
                <input
                  className={`${styles.input} ${styles.roomNote}`}
                  value={room.note}
                  onChange={(e) => patchRoom(room.id, { note: e.target.value })}
                  placeholder="這一間的備註（例：含水費、租約到 116/3）"
                  aria-label={`${room.name || `第 ${i + 1} 間`} 備註`}
                />
                {isBad && <p className={styles.rowMsg} role="alert">這個金額看不懂，先當 0 算。請只打數字（例：8500）。</p>}
              </div>
            );
          })}
          <div className={styles.btnRow}>
            <button
              type="button"
              className={styles.ghost}
              disabled={sheet.rooms.length >= MAX_ROOMS}
              onClick={() => setRooms((rs) => [...rs, emptyRoom(rs.length)])}
            >
              ＋ 加一間
            </button>
          </div>
        </section>

        <section className={styles.card}>
          <h2 className={styles.h2}>
            ④ 雜支費用 <span className={styles.count}>每年合計 {fmtInt(result.expenseAnnual)} 元</span>
          </h2>
          <p className={styles.hint} style={{ marginTop: 0 }}>
            一項一列，選每間、每月或每年。「每間」是每間套房每月的金額，會自動乘上間數。<b>有填金額的才會從淨投報率扣掉</b>；一項都沒填，紙上就只印投報率。
          </p>
          {sheet.expenses.map((exp, i) => {
            const isBad = badExp.has(exp.id);
            return (
              <div key={exp.id} className={`${styles.room} ${isBad ? styles.roomBad : ""}`}>
                <div className={styles.roomTop}>
                  <input
                    className={`${styles.input} ${styles.roomName}`}
                    value={exp.name}
                    onChange={(e) => patchExpense(exp.id, { name: e.target.value })}
                    placeholder="項目（例：公共電費）"
                    aria-label={`第 ${i + 1} 項雜支的名稱`}
                  />
                  <input
                    className={`${styles.input} ${styles.expAmount} ${isBad ? styles.inputBad : ""}`}
                    value={exp.amount}
                    onChange={(e) => patchExpense(exp.id, { amount: e.target.value })}
                    placeholder="金額（元）"
                    inputMode="numeric"
                    aria-label={`${exp.name || `第 ${i + 1} 項雜支`} 金額`}
                    aria-invalid={isBad}
                  />
                  <select
                    className={`${styles.input} ${styles.expPer}`}
                    value={exp.per}
                    onChange={(e) => patchExpense(exp.id, { per: e.target.value === "year" ? "year" : e.target.value === "room" ? "room" : "month" })}
                    aria-label={`${exp.name || `第 ${i + 1} 項雜支`} 的週期`}
                  >
                    <option value="room">每間</option>
                    <option value="month">每月</option>
                    <option value="year">每年</option>
                  </select>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    onClick={() => setExpenses((list) => list.filter((e) => e.id !== exp.id))}
                    aria-label={`刪除 ${exp.name || "這一項"}`}
                    title="刪除這一項"
                  >
                    <Icon name="close" size={15} />
                  </button>
                </div>
                {isBad && <p className={styles.rowMsg} role="alert">這個金額看不懂，先當 0 算。請只打數字（例：1200）。</p>}
              </div>
            );
          })}
          <div className={styles.btnRow}>
            <button
              type="button"
              className={styles.ghost}
              disabled={sheet.expenses.length >= MAX_EXPENSES}
              onClick={() => setExpenses((list) => [...list, emptyExpense()])}
            >
              ＋ 加一項雜支
            </button>
          </div>
        </section>

        <section className={styles.card}>
          <h2 className={styles.h2}>⑤ 備註</h2>
          <textarea
            className={`${styles.input} ${styles.noteArea}`}
            value={sheet.note}
            onChange={(e) => patchSheet({ note: e.target.value })}
            placeholder={"其他要讓客戶知道的事，怎麼換行紙上就怎麼換行。例：\n水電由房客自付（獨立電表）\n3F-B 預計 1 月出租"}
            rows={5}
            aria-label="備註"
          />
          <p className={styles.hint}>這裡寫的只會照印，<b>不會算進去</b>；要扣的金額請填在上面的「④ 雜支費用」。</p>
        </section>

        <section className={styles.card}>
          <h2 className={styles.h2}>
            ⑥ 房屋照片 <span className={styles.count}>{photoCount}／{MAX_PHOTOS} 張</span>
          </h2>
          <p className={styles.hint} style={{ marginTop: 0 }}>
            照片印在<b>第二頁</b>，客戶版、同事版都會印；沒放照片就只有一頁。照片跟表格一樣只存在這台裝置的這個瀏覽器，不會上傳。
          </p>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={onPickPhotos} />
          {sheet.photos.map((ph, i) => (
            <div key={ph.id} className={styles.photoRow}>
              {urls[ph.id] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className={styles.thumb} src={urls[ph.id]} alt={ph.caption || `第 ${i + 1} 張照片`} />
              ) : (
                <span className={`${styles.thumb} ${styles.thumbMiss}`}>{ph.id in urls ? "圖檔不在" : "…"}</span>
              )}
              <div className={styles.photoBody}>
                <div className={styles.roomTop}>
                  <input
                    className={`${styles.input} ${styles.roomName}`}
                    value={ph.caption}
                    onChange={(e) => patchPhoto(ph.id, e.target.value)}
                    placeholder="說明（例：外觀、2F-A）"
                    aria-label={`第 ${i + 1} 張照片的說明`}
                  />
                  <button type="button" className={styles.iconBtn} onClick={() => movePhoto(i, -1)} disabled={i === 0} aria-label={`第 ${i + 1} 張往前移`} title="往前移">
                    <Icon name="chevronUp" size={15} />
                  </button>
                  <button type="button" className={styles.iconBtn} onClick={() => movePhoto(i, 1)} disabled={i === photoCount - 1} aria-label={`第 ${i + 1} 張往後移`} title="往後移">
                    <Icon name="chevronDown" size={15} />
                  </button>
                  <button type="button" className={styles.iconBtn} onClick={() => removePhoto(ph.id)} aria-label={`刪除第 ${i + 1} 張照片`} title="刪除這一張">
                    <Icon name="close" size={15} />
                  </button>
                </div>
                {ph.id in urls && !urls[ph.id] && (
                  <p className={styles.rowMsg} role="alert">這台瀏覽器找不到這張的圖檔（可能清過瀏覽器資料），紙上不會印。請刪掉重新選。</p>
                )}
              </div>
            </div>
          ))}
          <div className={styles.btnRow}>
            <button type="button" className={styles.ghost} disabled={photoCount >= MAX_PHOTOS || photoBusy} onClick={() => fileRef.current?.click()}>
              {photoBusy ? "處理中…" : photoCount >= MAX_PHOTOS ? `已經 ${MAX_PHOTOS} 張，滿了` : "＋ 選照片（可一次選多張）"}
            </button>
          </div>
          {photoMsg && <p className={styles.warn} role="status">{photoMsg}</p>}
        </section>

        <section className={`${styles.card} ${styles.actions}`}>
          <div className={styles.result} role="status">
            <span className={styles.resultLabel}>投報率</span>
            <span className={styles.resultNum}>{result.yieldPct != null ? `${fmtPct(result.yieldPct)}%` : "—"}</span>
            <span className={styles.resultSub}>
              {result.yieldPct != null
                ? `年租金 ${fmtInt(result.annual)} 元 ÷ 開價 ${fmtWan(result.priceWan as number)} 萬`
                : result.priceWan == null
                  ? "填了開價就會算出來"
                  : "填了租金就會算出來"}
            </span>
            {result.netYieldPct != null && (
              <>
                <span className={styles.resultLabel}>淨投報率</span>
                <span className={`${styles.resultNum} ${styles.resultNet}`}>{fmtPct(result.netYieldPct)}%</span>
                <span className={styles.resultSub}>扣掉每年雜支 {fmtInt(result.expenseAnnual)} 元之後</span>
              </>
            )}
          </div>
          <div className={styles.segRow} role="group" aria-label="要印哪一版">
            <button
              type="button"
              className={`${styles.seg} ${variant === "client" ? styles.segOn : ""}`}
              aria-pressed={variant === "client"}
              onClick={() => setVariant("client")}
            >
              客戶版
            </button>
            <button
              type="button"
              className={`${styles.seg} ${variant === "peer" ? styles.segOn : ""}`}
              aria-pressed={variant === "peer"}
              onClick={() => setVariant("peer")}
            >
              同事版
            </button>
          </div>
          <p className={styles.hint} style={{ margin: "6px 0 12px" }}>
            {variant === "peer"
              ? "同事版：備註以下（提醒小字、你的姓名電話、經紀業字號）都不印。"
              : "客戶版：最下面有提醒小字、你的姓名電話與經紀業字號。"}
          </p>
          <button type="button" className={styles.primary} onClick={doPrint}>
            <Icon name="print" size={16} /> 列印／存成 PDF（{variant === "peer" ? "同事版" : "客戶版"}）
          </button>
          <p className={styles.hint}>
            列印視窗的「目的地」選「另存為 PDF」，「頁首及頁尾」請取消勾選。
          </p>
        </section>
      </div>

      {/* ================= 紙本預覽（印出來的就是這一塊） ================= */}
      <div className={styles.stage}>
        <div className={styles.sheet}>
          <div className={styles.paper}>
            <div className={styles.title}>套房投報率試算表</div>

            <div className={styles.meta}>
              <div className={styles.metaRow}>
                <span className={styles.metaKey}>案　　名</span>
                <span className={styles.metaVal}>{sheet.name.trim()}</span>
              </div>
              {sheet.address.trim() && (
                <div className={styles.metaRow}>
                  <span className={styles.metaKey}>地　　址</span>
                  <span className={styles.metaVal}>{sheet.address.trim()}</span>
                </div>
              )}
              <div className={styles.metaRow}>
                <span className={styles.metaKey}>製表日期</span>
                <span className={styles.metaVal}>{sheet.date.trim()}</span>
              </div>
            </div>

            <table className={styles.rooms}>
              <colgroup>
                <col style={{ width: "9%" }} />
                <col style={{ width: "23%" }} />
                <col style={{ width: "22%" }} />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th>編號</th>
                  <th>房間</th>
                  <th>月租金（元）</th>
                  <th>備註</th>
                </tr>
              </thead>
              <tbody>
                {printRooms.length === 0 ? (
                  <tr>
                    <td colSpan={4} className={styles.tdEmpty}>在左邊「③ 每間租金」填，這裡就會出現。</td>
                  </tr>
                ) : (
                  printRooms.map((room, i) => {
                    const amt = parseAmount(room.rent);
                    return (
                      <tr key={room.id}>
                        <td>{i + 1}</td>
                        <td>{room.name.trim()}</td>
                        <td className={styles.tdNum}>{amt.value != null && !amt.blank ? fmtInt(amt.value) : ""}</td>
                        <td className={styles.tdNote}>{room.note.trim()}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2} className={styles.tdSum}>每月租金合計（共 {printRooms.length} 間）</td>
                  <td className={`${styles.tdNum} ${styles.tdSum}`}>{fmtInt(result.monthly)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>

            <div className={styles.calc}>
              <div className={styles.calcRow}>
                <span className={styles.calcKey}>開　　價</span>
                <span className={`${styles.calcVal} ${styles.priceVal}`}>{result.priceWan != null ? `${fmtWan(result.priceWan)} 萬元` : ""}</span>
              </div>
              <div className={styles.calcRow}>
                <span className={styles.calcKey}>每年租金收入</span>
                <span className={styles.calcVal}>
                  {result.monthly > 0 ? (
                    <>
                      {fmtInt(result.annual)} 元
                      <span className={styles.calcHow}>（{fmtInt(result.monthly)} 元 × 12 個月，約 {fmtYuanAsWan(result.annual)} 萬）</span>
                    </>
                  ) : (
                    ""
                  )}
                </span>
              </div>
              <div className={`${styles.calcRow} ${styles.calcMain} ${styles.calcGross}`}>
                <span className={styles.calcKey}>投報率</span>
                <span className={styles.calcVal}>
                  {result.yieldPct != null ? (
                    <>
                      <b className={styles.pct}>{fmtPct(result.yieldPct)}%</b>
                      <span className={styles.calcHow}>（每年租金收入 ÷ 開價）</span>
                    </>
                  ) : (
                    ""
                  )}
                </span>
              </div>
            </div>

            {printExpenses.length > 0 && (
              <>
                <table className={`${styles.rooms} ${styles.expTable}`}>
                  <colgroup>
                    <col style={{ width: "31%" }} />
                    <col style={{ width: "23%" }} />
                    <col style={{ width: "23%" }} />
                    <col />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>雜支項目</th>
                      <th>每間費用（元／月）</th>
                      <th>每月費用（元）</th>
                      <th>每年費用（元）</th>
                    </tr>
                  </thead>
                  <tbody>
                    {printExpenses.map((exp) => {
                      const b = expenseBreakdown(exp, result.roomCount);
                      return (
                        <tr key={exp.id}>
                          <td>{exp.name.trim()}</td>
                          <td className={styles.tdNum}>{b && b.perRoom != null ? fmtInt(b.perRoom) : ""}</td>
                          <td className={styles.tdNum}>{b ? fmtInt(b.monthly) : ""}</td>
                          <td className={styles.tdNum}>{b ? fmtInt(b.annual) : ""}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td className={styles.tdSum}>雜支合計</td>
                      <td className={`${styles.tdNum} ${styles.tdSum}`}>
                        {result.roomCount > 0 ? fmtInt(result.expenseAnnual / 12 / result.roomCount) : ""}
                      </td>
                      <td className={`${styles.tdNum} ${styles.tdSum}`}>{fmtInt(result.expenseAnnual / 12)}</td>
                      <td className={`${styles.tdNum} ${styles.tdSum}`}>{fmtInt(result.expenseAnnual)}</td>
                    </tr>
                  </tfoot>
                </table>
                {result.netYieldPct != null && (
                  <div className={styles.calc}>
                    <div className={styles.calcRow}>
                      <span className={styles.calcKey}>每年淨收入</span>
                      <span className={styles.calcVal}>
                        {fmtInt(result.netAnnual)} 元
                        <span className={styles.calcHow}>
                          （{fmtInt(result.annual)} 元 − {fmtInt(result.expenseAnnual)} 元，約 {fmtYuanAsWan(result.netAnnual)} 萬）
                        </span>
                      </span>
                    </div>
                    <div className={`${styles.calcRow} ${styles.calcMain} ${styles.calcNet}`}>
                      <span className={styles.calcKey}>淨投報率</span>
                      <span className={styles.calcVal}>
                        <b className={styles.pct}>{fmtPct(result.netYieldPct)}%</b>
                        <span className={styles.calcHow}>（每年淨收入 ÷ 開價）</span>
                      </span>
                    </div>
                  </div>
                )}
              </>
            )}

            <div className={`${styles.noteBox} ${variant === "peer" ? styles.noteLast : ""}`}>
              <div className={styles.noteLabel}>備註</div>
              <div className={styles.noteText}>{sheet.note.trim()}</div>
            </div>

            {variant === "client" && (
              <div className={styles.foot}>
                <p>
                  {result.netYieldPct != null
                    ? "※ 本表依現況租金與開價試算；投報率未扣除任何支出，淨投報率僅扣除上表所列雜支，未含其他稅費、修繕、空置等支出，僅供參考；實際收益以租約內容與成交價格為準。"
                    : "※ 本表依現況租金與開價試算，未扣除稅費、修繕、管理、空置等支出，僅供參考；實際收益以租約內容與成交價格為準。"}
                </p>
                <p>
                  {OWNER.title}　{OWNER.name}　{OWNER.phone}
                </p>
                <p>
                  {OWNER.brokerage}　經紀人 {OWNER.brokerName} {OWNER.brokerLicense}　營業員 {OWNER.salespersonLicense}
                </p>
              </div>
            )}
          </div>

          {photoCount > 0 && (
            <div className={`${styles.paper} ${styles.photoPaper}`}>
              <div className={styles.title}>房屋照片</div>
              {sheet.name.trim() && (
                <div className={styles.metaRow}>
                  <span className={styles.metaKey}>案　　名</span>
                  <span className={styles.metaVal}>{sheet.name.trim()}</span>
                </div>
              )}
              <div className={`${styles.photoGrid} ${photoLayout}`}>
                {sheet.photos.map((ph, i) =>
                  urls[ph.id] ? (
                    <figure key={ph.id} className={styles.photoCell}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img className={styles.photoImg} src={urls[ph.id]} alt={ph.caption || `第 ${i + 1} 張照片`} />
                      {ph.caption.trim() && <figcaption className={styles.photoCap}>{ph.caption.trim()}</figcaption>}
                    </figure>
                  ) : null,
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
