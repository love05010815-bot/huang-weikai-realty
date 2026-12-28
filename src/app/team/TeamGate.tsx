"use client";
/**
 * /team 還沒解鎖時看到的那一格：輸入共用授權碼。
 * 連結上帶了碼（?code=）就自動送一次，對了直接進去、網址上的碼拿掉。
 */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { teamUnlockAction } from "@/lib/actions/team-hub";
import styles from "./team.module.css";

export default function TeamGate({ initialCode, ownerAlias }: { initialCode: string; ownerAlias: string }) {
  const router = useRouter();
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(Boolean(initialCode));
  const [error, setError] = useState("");
  const tried = useRef(false);

  const submit = async (value: string) => {
    if (!value.trim()) {
      setError("請輸入授權碼");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const r = await teamUnlockAction(value);
      if (r.ok) {
        router.replace("/team");
        router.refresh();
        return; // 維持「開啟中」直到新畫面進來
      }
      setError(r.error || "授權碼不對");
    } catch {
      setError("網路不穩，請再按一次");
    }
    setBusy(false);
  };

  useEffect(() => {
    if (!initialCode || tried.current) return;
    tried.current = true;
    void submit(initialCode);
    // 只在進頁面時自動送一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <form
      className={styles.gate}
      onSubmit={(e) => {
        e.preventDefault();
        void submit(code);
      }}
    >
      <div className={styles.gateMark} aria-hidden>
        🧰
      </div>
      <h1 className={styles.gateTitle}>同事工具</h1>
      <p className={styles.gateText}>輸入店內共用的授權碼。這台裝置輸入一次就會記得。</p>
      <input
        className={styles.gateInput}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        placeholder="授權碼"
        aria-label="授權碼"
        autoCapitalize="characters"
        autoCorrect="off"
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
      <p className={styles.gateHint}>沒有授權碼？請跟{ownerAlias}拿。</p>
    </form>
  );
}
