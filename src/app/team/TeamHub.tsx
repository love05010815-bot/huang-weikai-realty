"use client";
/**
 * /team 認出是誰之後的工具清單。
 *
 * 伺服器已經認過這個人（個人金鑰），所以「買方建檔」這類認人的工具直接帶他自己的金鑰開，不用再貼任何東西。
 *
 * ⚠️ 只 import config；lib/team-hub.ts 有資料庫，不能進這裡。
 */
import { useEffect } from "react";
import { TEAM_HUB_NAME_PARTS, type TeamGroup, type TeamTool } from "@/config/team-tools";
import styles from "./team.module.css";

export type ExtInfo = { version: string; day: string };

export default function TeamHub({
  groups,
  publicLinks,
  ext,
  ownerAlias,
  myName,
  myKey,
  stripKey,
}: {
  groups: TeamGroup[];
  publicLinks: { title: string; href: string }[];
  ext: Record<string, ExtInfo>;
  ownerAlias: string;
  myName: string;
  myKey: string;
  stripKey: boolean;
}) {
  // 個人連結已經認過了 → 把金鑰從網址拿掉，免得截圖、分享畫面時跟著出去
  useEffect(() => {
    if (stripKey) window.history.replaceState(null, "", "/team");
  }, [stripKey]);

  const card = (t: TeamTool) => {
    if (t.kind === "open" || t.kind === "personal") {
      const href = t.kind === "open" ? t.href : `${t.path}?key=${encodeURIComponent(myKey)}`;
      return (
        <a key={t.id} className={styles.card} href={href} target="_blank" rel="noopener">
          <span className={styles.emoji} aria-hidden>{t.emoji}</span>
          <span className={styles.cardBody}>
            <span className={styles.cardTitle}>{t.title}</span>
            <span className={styles.cardDesc}>{t.desc}</span>
          </span>
          <span className={styles.go}>開啟</span>
        </a>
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
        <h1 className={styles.h1}>
        <span className={styles.namePart}>{TEAM_HUB_NAME_PARTS[0]}</span>
        <span className={styles.namePart}>{TEAM_HUB_NAME_PARTS[1]}</span>
      </h1>
        <p className={styles.lede}>
          <b>{myName}</b>，店裡共用的工具都在這一頁，以後有新的也會直接加在這裡。把這一頁加到手機桌面或書籤就好，手機、電腦都能用。
        </p>
        <p className={styles.warn}>這是你個人的入口，請不要把連結轉給別人。</p>
      </header>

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
