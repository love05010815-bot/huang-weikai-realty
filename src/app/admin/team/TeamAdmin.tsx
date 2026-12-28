"use client";
/**
 * /admin/team 的名單：每位同事一列，複製他的個人入口連結／整段 LINE 訊息。
 * 複製的結果就印在那一列的按鈕上（整頁一行訊息等於沒訊息）。停用的同事整列灰掉、不給連結。
 */
import { useState } from "react";
import styles from "./teamAdmin.module.css";

export type TeamLinkRow = { id: string; name: string; active: boolean; url: string; self: boolean };

export default function TeamAdmin({ rows }: { rows: TeamLinkRow[] }) {
  const [copied, setCopied] = useState("");

  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied((c) => (c === what ? "" : c)), 2500);
    } catch {
      setCopied(`${what}-fail`);
    }
  };

  const lineMsg = (r: TeamLinkRow) =>
    `【店內工具】${r.name}，這是你個人的工具入口，買方建檔、自售屋主、租件排版、591／FB 外掛都在裡面，以後有新工具我會直接加在這一頁：\n${r.url}\n手機、電腦都能開，可以加到手機桌面。這條連結是你個人的，請不要轉給別人。`;

  const label = (id: string, text: string) => (copied === id ? "已複製 ✓" : copied === `${id}-fail` ? "複製失敗，請手動選取" : text);
  const active = rows.filter((r) => r.active && !r.self).length;

  return (
    <section className={styles.box}>
      <h2 className={styles.h2}>每個人的入口連結</h2>
      <p className={styles.note}>
        啟用中的同事 {active} 位。連結就是他的身分：傳給本人就好，<b>不要貼到群組</b>。
      </p>
      <ul className={styles.people}>
        {rows.map((r) => (
          <li key={r.id} className={r.active ? styles.person : `${styles.person} ${styles.personOff}`}>
            <div className={styles.personHead}>
              <span className={styles.personName}>{r.name}</span>
              <span className={r.active ? styles.tagOn : styles.tag}>{r.active ? "啟用中" : "已停用"}</span>
            </div>
            {r.active ? (
              <>
                <code className={styles.url}>{r.url}</code>
                <div className={styles.line}>
                  <button type="button" className={styles.btn} onClick={() => void copy(`${r.id}-url`, r.url)}>
                    {label(`${r.id}-url`, "複製連結")}
                  </button>
                  {r.self ? (
                    <a className={styles.btnGhost} href={r.url} target="_blank" rel="noopener">
                      看同事看到的畫面 ↗
                    </a>
                  ) : (
                    <button type="button" className={styles.btnGhost} onClick={() => void copy(`${r.id}-line`, lineMsg(r))}>
                      {label(`${r.id}-line`, "複製整段 LINE 訊息")}
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p className={styles.note}>連結已失效，他進不來了。要讓他回來，到「買方資料建檔 → 同事」重新啟用（會是一條新連結）。</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
