"use client";
/**
 * /admin/team 的操作區：授權碼、兩種連結的複製、換碼。
 * 每一顆按鈕的結果就印在那顆按鈕旁邊（整頁一行訊息等於沒訊息）。
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { teamChangeCodeAction } from "@/lib/actions/team-hub";
import styles from "./teamAdmin.module.css";

export default function TeamAdmin({ code, updatedDay, url, urlWithCode }: { code: string; updatedDay: string; url: string; urlWithCode: string }) {
  const router = useRouter();
  const [copied, setCopied] = useState("");
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // 換碼會讓所有同事要重新輸入，按第一次只是問、第二次才真的換
  const [armed, setArmed] = useState(false);

  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied((c) => (c === what ? "" : c)), 2500);
    } catch {
      setCopied(`${what}-fail`);
    }
  };

  const lineMsg = `【店內工具】以後共用的工具都在這一頁，有新的我會直接加在裡面：\n${url}\n授權碼：${code}\n（輸入一次就會記得，可以加到手機桌面）`;

  const change = async () => {
    if (!armed) {
      setArmed(true);
      setMsg(null);
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const r = await teamChangeCodeAction(custom);
      if (r.ok) {
        setMsg({ ok: true, text: `已換成 ${r.code}。舊的授權碼與舊的一鍵連結都失效了，記得把新的丟到店群組。` });
        setCustom("");
        router.refresh();
      } else setMsg({ ok: false, text: r.error || "沒換成功" });
    } catch {
      setMsg({ ok: false, text: "網路不穩，請再按一次" });
    }
    setArmed(false);
    setBusy(false);
  };

  const CopyBtn = ({ id, text, label }: { id: string; text: string; label: string }) => (
    <button type="button" className={styles.btn} onClick={() => void copy(id, text)}>
      {copied === id ? "已複製 ✓" : copied === `${id}-fail` ? "複製失敗，請手動選取" : label}
    </button>
  );

  return (
    <>
      <section className={styles.box}>
        <h2 className={styles.h2}>給同事的連結與授權碼</h2>

        <div className={styles.field}>
          <span className={styles.label}>目前的授權碼{updatedDay ? `（${updatedDay} 起）` : ""}</span>
          <div className={styles.line}>
            <code className={styles.code}>{code}</code>
            <CopyBtn id="code" text={code} label="複製授權碼" />
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.label}>入口連結（同事自己輸入授權碼）</span>
          <div className={styles.line}>
            <code className={styles.url}>{url}</code>
            <CopyBtn id="url" text={url} label="複製連結" />
            <CopyBtn id="line" text={lineMsg} label="複製整段 LINE 訊息" />
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.label}>一鍵連結（授權碼已經在裡面，點了直接進去）</span>
          <div className={styles.line}>
            <code className={styles.url}>{urlWithCode}</code>
            <CopyBtn id="url2" text={urlWithCode} label="複製一鍵連結" />
          </div>
          <p className={styles.note}>一鍵連結被轉傳出去，拿到的人就進得來；介意的話用上面那條、授權碼另外講。</p>
        </div>

        <a className={styles.preview} href={urlWithCode} target="_blank" rel="noopener">
          看同事看到的畫面 ↗
        </a>
      </section>

      <section className={styles.box}>
        <h2 className={styles.h2}>換授權碼</h2>
        <p className={styles.note}>
          換了以後<b>所有同事都要重新輸入一次新的授權碼</b>（舊的立刻失效）。有人離職、或授權碼外流時才需要換。
        </p>
        <div className={styles.line}>
          <input
            className={styles.input}
            value={custom}
            onChange={(e) => {
              setCustom(e.target.value);
              setArmed(false);
            }}
            placeholder="自己訂一組（6 個字以上）；留空＝自動產生"
            aria-label="新的授權碼"
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
          />
          <button type="button" className={armed ? styles.btnDanger : styles.btn} onClick={() => void change()} disabled={busy}>
            {busy ? "更換中…" : armed ? "確定要換（再按一次）" : "換授權碼"}
          </button>
          {armed && !busy ? (
            <button type="button" className={styles.btnGhost} onClick={() => setArmed(false)}>
              先不要
            </button>
          ) : null}
        </div>
        {msg ? <p className={msg.ok ? styles.msgOk : styles.msgBad}>{msg.text}</p> : null}
      </section>
    </>
  );
}
