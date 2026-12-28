"use client";
/**
 * /team 解鎖後的工具清單。
 *
 * 「買方建檔」「自售屋主認領」是每個人自己一條連結（金鑰就是身分）。共用授權碼認不出誰是誰，
 * 所以這裡請同事**貼一次自己的買方建檔連結**，記在這台裝置（localStorage），之後兩張卡片一按就開自己的。
 * 同一台裝置開過 /intake 的，IntakeApp 會自動記好，連貼都不用。
 *
 * ⚠️ 只 import config 與 team-personal（純瀏覽器的小工具）；lib/team-hub.ts 有資料庫，不能進這裡。
 */
import { useEffect, useState } from "react";
import { teamPersonalKeyAction } from "@/lib/actions/team-hub";
import type { TeamGroup, TeamTool } from "@/config/team-tools";
import { forgetPersonal, readPersonal, rememberPersonal, type Personal } from "./team-personal";
import styles from "./team.module.css";

export type ExtInfo = { version: string; day: string };

export default function TeamHub({
  groups,
  publicLinks,
  ext,
  ownerAlias,
  stripCode,
}: {
  groups: TeamGroup[];
  publicLinks: { title: string; href: string }[];
  ext: Record<string, ExtInfo>;
  ownerAlias: string;
  stripCode: boolean;
}) {
  // null＝還沒讀（伺服器算出來的畫面與第一次繪製），讀完才知道有沒有
  const [me, setMe] = useState<Personal | null | undefined>(undefined);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setMe(readPersonal());
    // 帶碼的連結已經解鎖 → 把碼從網址拿掉，免得截圖、分享時跟著出去
    if (stripCode) window.history.replaceState(null, "", "/team");
  }, [stripCode]);

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await teamPersonalKeyAction(link);
      if (r.ok && r.key) {
        const p = { key: r.key, name: r.name || "" };
        rememberPersonal(p);
        setMe(p);
        setLink("");
      } else setError(r.error || "這條連結無效");
    } catch {
      setError("網路不穩，請再按一次");
    }
    setBusy(false);
  };

  const hasPersonalTools = groups.some((g) => g.tools.some((t) => t.kind === "personal"));

  const card = (t: TeamTool) => {
    if (t.kind === "open") {
      return (
        <a key={t.id} className={styles.card} href={t.href} target="_blank" rel="noopener">
          <span className={styles.emoji} aria-hidden>{t.emoji}</span>
          <span className={styles.cardBody}>
            <span className={styles.cardTitle}>{t.title}</span>
            <span className={styles.cardDesc}>{t.desc}</span>
          </span>
          <span className={styles.go}>開啟</span>
        </a>
      );
    }
    if (t.kind === "personal") {
      const body = (
        <>
          <span className={styles.emoji} aria-hidden>{t.emoji}</span>
          <span className={styles.cardBody}>
            <span className={styles.cardTitle}>{t.title}</span>
            <span className={styles.cardDesc}>{t.desc}</span>
          </span>
        </>
      );
      // 寧可灰掉也不要整張消失：沒設定個人連結時卡片還在，告訴他上面那一格要先貼
      return me ? (
        <a key={t.id} className={styles.card} href={`${t.path}?key=${encodeURIComponent(me.key)}`} target="_blank" rel="noopener">
          {body}
          <span className={styles.go}>開啟</span>
        </a>
      ) : (
        <div key={t.id} className={`${styles.card} ${styles.cardOff}`}>
          {body}
          <span className={styles.need}>{me === undefined ? "…" : "先貼個人連結"}</span>
        </div>
      );
    }
    const info = ext[t.slot];
    return (
      <div key={t.id} className={`${styles.card} ${styles.cardExt}`}>
        <span className={styles.emoji} aria-hidden>{t.emoji}</span>
        <span className={styles.cardBody}>
          <span className={styles.cardTitle}>
            {t.title}
            {info ? <span className={styles.ver}>v{info.version}</span> : null}
          </span>
          <span className={styles.cardDesc}>{t.desc}</span>
          {info ? (
            <span className={styles.extActions}>
              <a className={styles.extBtn} href={`/team/file/${t.slot}?f=zip`}>
                ⬇ 下載安裝檔
              </a>
              <a className={`${styles.extBtn} ${styles.extBtnGhost}`} href={`/team/file/${t.slot}?f=manual`} target="_blank" rel="noopener">
                📖 操作手冊
              </a>
              {info.day ? <span className={styles.extDay}>{info.day} 更新</span> : null}
            </span>
          ) : (
            <span className={styles.extNone}>安裝檔還沒放上來，請先跟{ownerAlias}拿。</span>
          )}
        </span>
      </div>
    );
  };

  return (
    <main className={styles.hub}>
      <header className={styles.head}>
        <h1 className={styles.h1}>同事工具</h1>
        <p className={styles.lede}>店裡共用的工具都在這一頁，以後有新的也會直接加在這裡。把這一頁加到手機桌面或書籤就好。</p>
      </header>

      {hasPersonalTools ? (
        <section className={styles.me} aria-label="我的個人連結">
          {me === undefined ? (
            <p className={styles.meText}>讀取中…</p>
          ) : me ? (
            <>
              <p className={styles.meText}>
                這台裝置登記的是 <b>{me.name || "你"}</b> 的個人連結，「買方建檔」「自售屋主認領」會開你自己的。
              </p>
              <button
                type="button"
                className={styles.meSwap}
                onClick={() => {
                  forgetPersonal();
                  setMe(null);
                }}
              >
                不是我，換一條
              </button>
            </>
          ) : (
            <>
              <p className={styles.meText}>
                <b>第一次用，先貼一次你自己的「買方建檔」連結</b>（{ownerAlias}之前傳給你的那一條）。這台裝置會記得，之後不用再貼。
              </p>
              <div className={styles.meRow}>
                <input
                  className={styles.meInput}
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  placeholder="貼上你的買方建檔連結"
                  aria-label="我的買方建檔連結"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={busy}
                />
                <button type="button" className={styles.meBtn} onClick={() => void save()} disabled={busy || !link.trim()}>
                  {busy ? "確認中…" : "記住"}
                </button>
              </div>
              <p className={styles.meError} role="alert">
                {error}
              </p>
            </>
          )}
        </section>
      ) : null}

      {groups.map((g) => (
        <section key={g.title} className={styles.group}>
          <h2 className={styles.h2}>{g.title}</h2>
          {g.hint ? <p className={styles.hint}>{g.hint}</p> : null}
          <div className={styles.cards}>{g.tools.map(card)}</div>
        </section>
      ))}

      <section className={styles.group}>
        <h2 className={styles.h2}>官網上的工具</h2>
        <p className={styles.hint}>這些本來就是公開的，自己查、或直接把網址傳給客戶都可以。</p>
        <div className={styles.chips}>
          {publicLinks.map((l) => (
            <a key={l.href} className={styles.chip} href={l.href} target="_blank" rel="noopener">
              {l.title}
            </a>
          ))}
        </div>
      </section>
    </main>
  );
}
