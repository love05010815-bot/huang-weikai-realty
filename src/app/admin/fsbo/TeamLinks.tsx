"use client";
/**
 * 後台「給同事的連結」：每位同事一條 /fsbo?key=…，一鍵複製丟給他。
 * 同事名單跟買方建檔是同一份（新增／停用在「買方資料建檔 → 同事」），這裡只列、不改。
 */
import { useState } from "react";
import { Icon } from "@/app/admin/_ui/icons";
import styles from "./fsbo.module.css";

export type TeamLink = { id: string; name: string; url: string; mine: boolean };

export default function TeamLinks({ links }: { links: TeamLink[] }) {
  const [copied, setCopied] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  async function copy(l: TeamLink) {
    setFailed(null);
    try {
      await navigator.clipboard.writeText(l.url);
      setCopied(l.id);
      setTimeout(() => setCopied((c) => (c === l.id ? null : c)), 2500);
    } catch {
      setCopied(null);
      setFailed(l.id);
    }
  }

  const mine = links.find((l) => l.mine);
  const others = links.filter((l) => !l.mine);

  return (
    <details className={styles.card}>
      <summary className={styles.summaryHead}>
        <Icon name="users" /> 給同事的認領頁連結（{others.length} 位同事）
      </summary>
      <p className={styles.hint}>
        同事打開自己的連結就能看到你貼進來的物件、按「我來打」認領；不用登入，也進不了後台。
        連結跟他的「買方建檔」是同一把鑰匙——要新增或停用同事，到「買方資料建檔 → 同事」。
      </p>
      <ul className={styles.linkList}>
        {mine && (
          <li>
            <span className={styles.linkName}>我自己（看同事看到的畫面）</span>
            <a className={styles.btn} href={mine.url} target="_blank" rel="noopener noreferrer">
              <Icon name="externalLink" /> 開啟
            </a>
          </li>
        )}
        {others.map((l) => (
          <li key={l.id}>
            <span className={styles.linkName}>{l.name}</span>
            <button type="button" className={styles.btn} onClick={() => copy(l)}>
              <Icon name="copy" /> {copied === l.id ? "已複製" : "複製連結"}
            </button>
            {failed === l.id && (
              <input className={styles.input} readOnly value={l.url} onFocus={(e) => e.currentTarget.select()} aria-label={`${l.name}的連結`} />
            )}
          </li>
        ))}
        {others.length === 0 && <li className={styles.linkEmpty}>還沒有啟用中的同事。到「買方資料建檔 → 同事」新增後，這裡就會出現他的連結。</li>}
      </ul>
    </details>
  );
}
