"use client";

/**
 * /admin/deals 的第三個分頁「社區外觀照」
 *
 * 2026-12-08 系統擁有者要在前台「我成交過的社區」每張卡片上放社區大樓外觀照，照片由他自己傳。
 * 這裡列出成交紀錄裡出現過的每一個社區（跟前台卡片同一套併法），一個社區一張照片。
 *
 * - **還沒放照片的排前面**；之後成交了新社區，它會自己出現在最上面等他補。
 * - 每一列的結果（上傳中／成功／失敗原因）就印在那一列，不用整頁一行訊息。
 * - 照片先在瀏覽器縮小再傳（手機直出一張 3～8MB，平台單次請求上限 4.5MB），走精選好案那支上傳 API。
 * - 客戶端只能 import 沒有 Prisma 的東西（actions 是 server action，可以）。
 */
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { removeCommunityPhotoAction, saveCommunityPhotoAction } from "@/lib/actions/community-photos";
import { uploadPhotos } from "@/lib/photo-upload-client";
import styles from "./deals-admin.module.css";

export type PhotoCommunity = {
  /** normalizeName(社區名)，只當 React key 與比對用 */
  key: string;
  /** 他在成交紀錄填的社區名 */
  name: string;
  /** 成交幾戶 */
  count: number;
  /** 最近一次成交：「115 年 11 月」 */
  lastText: string;
  /** 現在的照片；沒有是 null */
  url: string | null;
};

type RowState = { busy?: string; ok?: string; error?: string };

export default function CommunityPhotos({ communities }: { communities: PhotoCommunity[] }) {
  const router = useRouter();
  const [state, setState] = useState<Record<string, RowState>>({});
  // 剛傳完、伺服器的新清單還沒回來之前，先用這個顯示（null＝剛移除）
  const [local, setLocal] = useState<Record<string, string | null>>({});
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});

  const set = (key: string, s: RowState) => setState((prev) => ({ ...prev, [key]: s }));
  const urlOf = (c: PhotoCommunity) => (c.key in local ? local[c.key] : c.url);

  const missing = communities.filter((c) => !urlOf(c)).length;

  async function onPick(c: PhotoCommunity, file: File | undefined) {
    if (!file) return;
    set(c.key, { busy: "照片處理中、上傳中…" });
    try {
      const out = await uploadPhotos([file]);
      const url = out.urls[0];
      if (!url) {
        set(c.key, { error: `沒有傳上去：${out.failed[0]?.error ?? "原因不明"}` });
        return;
      }
      const r = await saveCommunityPhotoAction(c.name, url);
      if (!r.ok) {
        set(c.key, { error: `照片傳上去了但沒記成功：${r.error ?? "原因不明"}` });
        return;
      }
      setLocal((prev) => ({ ...prev, [c.key]: url }));
      set(c.key, { ok: "已放上，前台「成交實績」的這張卡片會顯示這張照片" });
      router.refresh();
    } catch (e) {
      set(c.key, { error: `上傳失敗：${e instanceof Error ? e.message : String(e)}` });
    } finally {
      const el = inputs.current[c.key];
      if (el) el.value = ""; // 同一張再選一次也要觸發 change
    }
  }

  async function onRemove(c: PhotoCommunity) {
    if (!window.confirm(`把「${c.name}」的外觀照拿掉？前台那張卡片會變回沒有照片的樣子。`)) return;
    set(c.key, { busy: "移除中…" });
    try {
      const r = await removeCommunityPhotoAction(c.name);
      if (!r.ok) {
        set(c.key, { error: r.error ?? "沒有移除成功" });
        return;
      }
      setLocal((prev) => ({ ...prev, [c.key]: null }));
      set(c.key, { ok: "已移除" });
      router.refresh();
    } catch (e) {
      set(c.key, { error: `移除失敗：${e instanceof Error ? e.message : String(e)}` });
    }
  }

  if (communities.length === 0) {
    return <p className={styles.photoEmpty}>成交紀錄裡還沒有填社區名稱的案件。在「成交紀錄」把社區名填上，這裡就會出現。</p>;
  }

  // 還沒放的排前面（順序以伺服器給的為準，不因為剛傳完就跳走——他正在一路往下傳）
  return (
    <section>
      <p className={styles.photoIntro}>
        每個社區放一張大樓外觀照，會顯示在前台「成交實績」那個社區的卡片上。
        <strong>
          {missing > 0 ? `還有 ${missing} 個社區沒有照片` : "每個社區都有照片了"}
        </strong>
        （共 {communities.length} 個）。橫的直的都可以，前台會裁成橫式、取中間。請用自己拍的照片。
      </p>
      <ul className={styles.photoList}>
        {communities.map((c) => {
          const url = urlOf(c);
          const s = state[c.key] ?? {};
          const busy = Boolean(s.busy);
          return (
            <li key={c.key} className={styles.photoRow}>
              <div className={styles.photoThumb}>
                {url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={url} alt={`${c.name} 外觀`} loading="lazy" />
                ) : (
                  <span>還沒有照片</span>
                )}
              </div>
              <div className={styles.photoBody}>
                <h3 className={styles.photoName}>{c.name}</h3>
                <p className={styles.photoMeta}>
                  成交 {c.count} 戶・最近一次 {c.lastText}
                </p>
                <div className={styles.photoActions}>
                  <label className={`${styles.photoBtn} ${busy ? styles.photoBtnOff : ""}`}>
                    {url ? "換一張" : "上傳外觀照"}
                    <input
                      ref={(el) => {
                        inputs.current[c.key] = el;
                      }}
                      type="file"
                      accept="image/*"
                      hidden
                      disabled={busy}
                      onChange={(e) => onPick(c, e.target.files?.[0])}
                    />
                  </label>
                  {url ? (
                    <button type="button" className={styles.photoRemove} disabled={busy} onClick={() => onRemove(c)}>
                      移除
                    </button>
                  ) : null}
                </div>
                {s.busy ? <p className={styles.photoBusy}>{s.busy}</p> : null}
                {s.ok ? <p className={styles.photoOk}>{s.ok}</p> : null}
                {s.error ? <p className={styles.photoErr}>{s.error}</p> : null}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
