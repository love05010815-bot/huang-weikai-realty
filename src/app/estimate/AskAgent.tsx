"use client";

/**
 * 行情試算結果底下的「請瑋凱本人看一次」
 *
 * 2026-11-30 系統擁有者：算完行情就結束了，要接一步讓屋主留稱呼 → 拿編號 → 到官方 LINE 送出編號。
 * 放在三格價位卡底下、成交表**上面** —— 成交表可能五十幾列，放最底下屋主滑不到。
 *
 * 送出後原地換成「最後一步」：手機是一顆開官方 LINE 的按鈕（訊息已預填），
 * 電腦是 QR（line.me/R/oaMessage 在桌機會被導去 LINE 官網，同 /match 預約完成頁）。
 *
 * ⚠️ 客戶端元件：只能 import estimate-request-text.ts（lib/estimate-request.ts 有 Prisma）。
 */
import { useEffect, useRef, useState } from "react";
import { NAME_MAX, NOTE_MAX, PLACE_MAX, validateRequestContact } from "@/lib/estimate-request-text";
import home from "../home.module.css";
import tax from "../tax/tax.module.css";
import css from "./estimate.module.css";

type Done = {
  code: string;
  hasPhone: boolean;
  line: { confirmText: string; oaMessageUrl: string; addFriendUrl: string; qrDataUrl: string };
};

export default function AskAgent({
  district,
  type,
  ping,
  age,
  houseText,
  alias,
  phone,
  phoneRaw,
}: {
  district: string;
  type: string;
  ping: number;
  age: number;
  /** 「沙鹿區住宅大樓 35 坪・屋齡 3 年」，page.tsx 算好的 */
  houseText: string;
  alias: string;
  phone: string;
  phoneRaw: string;
}) {
  const [name, setName] = useState("");
  const [tel, setTel] = useState("");
  const [place, setPlace] = useState("");
  const [note, setNote] = useState("");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIsDesktop(typeof window.matchMedia === "function" && !window.matchMedia("(pointer: coarse)").matches);
  }, []);

  // 送出後把「最後一步」捲到眼前（鍵盤收起來時畫面會跳）
  useEffect(() => {
    // block:start ＋ .ask 的 scroll-margin-top：編號那行標題要露在黏住的標題列底下（center 在手機會把它捲出去）
    if (done) boxRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [done]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const checked = validateRequestContact({ name, phone: tel, place, note });
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/estimate/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...checked.value, district, type, ping: String(ping), age: String(age), website }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<Done> & { error?: string };
      if (!res.ok || !data.code || !data.line?.oaMessageUrl) {
        setError(data.error || `送出失敗，請再試一次，或直接來電 ${phone}`);
        return;
      }
      setDone(data as Done);
    } catch {
      setError(`網路好像斷了，請再試一次，或直接來電 ${phone}`);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div ref={boxRef} className={`${css.ask} ${css.askDone}`} role="status" aria-live="polite">
        <h2 className={css.askTitle}>收到了，編號 {done.code}</h2>
        <p className={css.askLead}>
          <strong>最後一步：到官方 LINE 送出這個編號</strong>，{alias}看完同社區、同路段的成交，會直接在 LINE 回您。
          {done.hasPhone ? "" : "您沒有留電話，這一步沒完成的話我們聯絡不到您。"}
        </p>
        {isDesktop ? (
          <>
            <ol className={css.askSteps}>
              <li>用手機掃這個 QR code，會開啟官方 LINE，訊息已經填好</li>
              <li>直接按送出「{done.line.confirmText}」</li>
            </ol>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className={css.askQr} src={done.line.qrDataUrl} alt="用手機掃描開啟官方 LINE" width={220} height={220} />
            <p className={css.askSmall}>
              正在用手機看這頁？<a href={done.line.oaMessageUrl}>按這裡前往官方 LINE</a>。
            </p>
          </>
        ) : (
          <>
            <ol className={css.askSteps}>
              <li>按下面的按鈕開啟官方 LINE（還沒加好友會先引導加入）</li>
              <li>訊息已經填好，直接按送出「{done.line.confirmText}」</li>
            </ol>
            <a className={`${home.btn} ${home.btnLine} ${css.askGo}`} href={done.line.oaMessageUrl}>
              前往官方 LINE 送出編號
            </a>
            <p className={css.askSmall}>
              按鈕沒反應的話，先
              <a href={done.line.addFriendUrl} target="_blank" rel="noopener noreferrer">
                加官方帳號好友
              </a>
              ，再傳「{done.line.confirmText}」。
            </p>
          </>
        )}
        <p className={css.askSmall}>
          想直接講電話：<a href={`tel:${phoneRaw}`}>{phone}</a>
        </p>
      </div>
    );
  }

  return (
    <div ref={boxRef} className={css.ask}>
      <h2 className={css.askTitle}>想知道您這間實際能談到哪裡？請{alias}本人看一次</h2>
      <p className={css.askLead}>
        上面是整個行政區條件相近的成交。同一個社區、同一條路的價格常常差一截 ——
        留個稱呼，{alias}會親自找同社區、同路段的成交，在 LINE 回您。
      </p>
      <ul className={css.askPoints}>
        <li>不用先簽委託，也不收費</li>
        <li>還沒決定要不要賣也可以問</li>
        <li>您留的資料不會公開</li>
      </ul>
      <form className={css.askForm} onSubmit={submit} noValidate>
        <div className={css.askHouse}>要看的房子：{houseText}</div>
        <label className={tax.field}>
          <span className={tax.label}>怎麼稱呼您</span>
          <input
            className={tax.input}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={NAME_MAX}
            placeholder="例：王先生"
            autoComplete="name"
          />
        </label>
        <label className={tax.field}>
          <span className={tax.label}>
            社區名稱或路段<span className={tax.labelHint}>選填，有填看得比較準</span>
          </span>
          <input
            className={tax.input}
            value={place}
            onChange={(e) => setPlace(e.target.value)}
            maxLength={PLACE_MAX}
            placeholder="例：○○社區、中山路"
          />
        </label>
        <label className={tax.field}>
          <span className={tax.label}>
            電話<span className={tax.labelHint}>選填，不留就用 LINE 聯絡</span>
          </span>
          <input
            className={tax.input}
            value={tel}
            onChange={(e) => setTel(e.target.value)}
            maxLength={20}
            inputMode="tel"
            autoComplete="tel"
            placeholder="09xx-xxx-xxx"
          />
        </label>
        <label className={`${tax.field} ${css.askWide}`}>
          <span className={tax.label}>
            想補充的<span className={tax.labelHint}>選填：樓層、車位、屋況、想賣的時間</span>
          </span>
          <textarea
            className={`${tax.input} ${css.askNote}`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={NOTE_MAX}
            rows={2}
          />
        </label>
        {/* honeypot：人看不到、不會填；機器人會填 */}
        <input
          className={css.askHp}
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          name="website"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
        />
        <div className={css.askWide}>
          {error ? (
            <p className={css.askError} role="alert">
              {error}
            </p>
          ) : null}
          <button type="submit" className={`${home.btn} ${home.btnPrimary} ${css.askGo}`} disabled={busy}>
            {busy ? "送出中…" : `送出，請${alias}看一次`}
          </button>
          <p className={css.askSmall}>送出後會給您一個編號，再到官方 LINE 送出編號就完成了。</p>
        </div>
      </form>
    </div>
  );
}
