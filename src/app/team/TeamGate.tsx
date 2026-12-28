"use client";
/**
 * /team 還沒認出是誰時看到的那一格。
 * 個人連結（/team?key=…）進來會自動送一次，對了直接進去、網址上的金鑰拿掉；
 * 直接開 /team 的（換了新手機、清過瀏覽器）可以把自己的個人連結貼進來。
 */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { teamSignInAction } from "@/lib/actions/team-hub";
import { TEAM_HUB_NAME_PARTS } from "@/config/team-tools";
import styles from "./team.module.css";

export default function TeamGate({ initialKey, ownerAlias }: { initialKey: string; ownerAlias: string }) {
  const router = useRouter();
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(Boolean(initialKey));
  const [error, setError] = useState("");
  const tried = useRef(false);

  const submit = async (value: string) => {
    if (!value.trim()) {
      setError("請貼上你的個人連結");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const r = await teamSignInAction(value);
      if (r.ok) {
        router.replace("/team");
        router.refresh();
        return; // 維持「開啟中」直到新畫面進來
      }
      setError(r.error || "這條連結無效");
    } catch {
      setError("網路不穩，請再按一次");
    }
    setBusy(false);
  };

  useEffect(() => {
    if (!initialKey || tried.current) return;
    tried.current = true;
    void submit(initialKey);
    // 只在進頁面時自動送一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <form
      className={styles.gate}
      onSubmit={(e) => {
        e.preventDefault();
        void submit(link);
      }}
    >
      <div className={styles.gateMark} aria-hidden>
        🧰
      </div>
      <h1 className={styles.gateTitle}>
        <span className={styles.namePart}>{TEAM_HUB_NAME_PARTS[0]}</span>
        <span className={styles.namePart}>{TEAM_HUB_NAME_PARTS[1]}</span>
      </h1>
      <p className={styles.gateText}>
        請用{ownerAlias}傳給你的<b>個人連結</b>打開。這台裝置開過一次就會記得；換了手機或電腦，把那條連結貼在下面也可以。
      </p>
      <input
        className={styles.gateInput}
        value={link}
        onChange={(e) => setLink(e.target.value)}
        placeholder="貼上你的個人連結"
        aria-label="我的個人連結"
        autoCorrect="off"
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
        disabled={busy}
      />
      <button className={styles.gateBtn} type="submit" disabled={busy}>
        {busy ? "開啟中…" : "進入"}
      </button>
      <p className={styles.gateError} role="alert">
        {error}
      </p>
      <p className={styles.gateHint}>沒有連結、或連結失效了？請跟{ownerAlias}拿。</p>
    </form>
  );
}
