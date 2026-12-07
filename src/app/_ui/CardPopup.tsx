"use client";
/**
 * 📇 首頁的「彈跳名片」
 *
 * 2026-09-11 系統擁有者指定（參考同業蘇揚哲的網站）：
 *   客戶一打開首頁 → 跳出小視窗顯示他的名片 → 5 秒後自動收起到頁面右上角，
 *   變成一顆「收下名片」的小按鈕，跟著頁面捲動（position: fixed）；點小按鈕可再打開。
 *
 * 行為細節：
 *   ・只有首頁放（page.tsx）。**同一次瀏覽只跳一次**（2026-09-14 他拍板）：跳過就在 sessionStorage 記一筆，
 *     同一個分頁裡換頁再回首頁、或重新整理，都只剩右上角的小按鈕、不再跳；分頁關掉就重置，下次再開會再跳。
 *     ⚠️ 他測試時要看第二次跳出：關掉分頁重開，或在 DevTools 清掉 sessionStorage。
 *   ・倒數只在**自動跳出的那一次**跑；客戶自己按小按鈕打開的，不會再自動收（是他要看的）。
 *   ・點名片本體可暫停／繼續倒數（參考站的「點名片可暫停」）。
 *   ・×、點名片外面、Esc 都是收起（收成右上角的小按鈕，不是消失）。
 *   ・打開時鎖住頁面捲動；收起後還原。
 *   ・名片圖是他給的實體名片掃描檔 public/card/business-card-2026-09.jpg（1078×653）。
 *     換圖用新檔名（同名蓋檔會被瀏覽器快取繼續顯示舊圖）。
 *
 * 2026-12-07 系統擁有者：「名片彈跳改為掛繩識別證動態效果」——跳出來的不再是一張名片掃描圖的對話框，
 *   而是一張掛在繩子上的識別證，從上面甩進來、可以抓著甩（畫與物理都在 LanyardBadge.tsx）。
 *   其餘行為照舊：同一次瀏覽只跳一次、自動跳出的那次 5 秒後收成右上角小按鈕、×／點外面／Esc 收起。
 *   改掉的只有一條：原本「點名片暫停／繼續倒數」，現在是**抓住識別證就停止倒數**（他正在玩，不該被收走）。
 *   名片掃描圖還留在右上角小按鈕的縮圖與 /card 完整名片頁。
 *
 * 版面：
 *   ・識別證畫在鋪滿遮罩的 canvas 上，底下一塊白色小面板放提示與「加 LINE／撥打電話」；小按鈕固定在 header 下面靠右（top 用 CSS 變數 --card-chip-top，
 *     header 高度變了只改那一個數字）。
 *   ・z-index：遮罩 300（要蓋過 header 的 100 與右下角浮動 LINE 的 200），小按鈕 150（蓋內容、不蓋遮罩）。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { OWNER, SOCIAL } from "@/config/owner";
import LanyardBadge from "./LanyardBadge";
import styles from "./CardPopup.module.css";

/** 自動跳出後幾秒收起（系統擁有者指定 5 秒） */
const AUTO_CLOSE_SECONDS = 5;
/** 頁面載入後延遲多久跳出（讓首屏先畫完，客戶看得出是「跳出來」而不是本來就在） */
const OPEN_DELAY_MS = 500;
/** 收起動畫（縮到右上角）的長度，要跟 CSS 的 shrink 動畫一致 */
const SHRINK_MS = 380;

/** sessionStorage 的鍵：這次瀏覽已經跳過名片了。改名片行為想讓大家再看一次，換個版號就好 */
const SEEN_KEY = "card-popup-seen-v2";

const CARD_SRC = "/card/business-card-2026-09.jpg";
const BADGE_ALT = `${OWNER.name}的識別證：${OWNER.title}，手機 ${OWNER.phone}。可以用滑鼠或手指抓住拖曳。`;

type Phase = "hidden" | "open" | "closing" | "chip";

export default function CardPopup() {
  const [phase, setPhase] = useState<Phase>("hidden");
  /** 這次打開要不要倒數（只有自動跳出的那次要） */
  const [auto, setAuto] = useState(true);
  const [paused, setPaused] = useState(false);
  const [left, setLeft] = useState(AUTO_CLOSE_SECONDS);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const isOpen = phase === "open" || phase === "closing";

  /** 收起：先跑縮到右上角的動畫，再換成小按鈕 */
  const collapse = useCallback(() => {
    setPhase((p) => (p === "open" ? "closing" : p));
  }, []);

  // 載入後延遲跳出 —— 這次瀏覽已經跳過的話，直接放小按鈕就好（不倒數、不跳）
  useEffect(() => {
    let seen = false;
    try {
      seen = sessionStorage.getItem(SEEN_KEY) === "1";
    } catch {
      /* 無痕／封鎖儲存：當作沒看過，照跳 */
    }
    if (seen) {
      setAuto(false);
      setPhase("chip");
      return;
    }
    const t = setTimeout(() => {
      setPhase("open");
      try {
        sessionStorage.setItem(SEEN_KEY, "1");
      } catch {
        /* 存不進去就每次都跳，沒別的壞處 */
      }
    }, OPEN_DELAY_MS);
    return () => clearTimeout(t);
  }, []);

  // closing → chip
  useEffect(() => {
    if (phase !== "closing") return;
    const t = setTimeout(() => setPhase("chip"), SHRINK_MS);
    return () => clearTimeout(t);
  }, [phase]);

  // 倒數（只在自動跳出、沒暫停時走）
  useEffect(() => {
    if (phase !== "open" || !auto || paused) return;
    if (left <= 0) {
      collapse();
      return;
    }
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [phase, auto, paused, left, collapse]);

  // 打開時鎖住頁面捲動、Esc 收起、焦點放到 ×
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") collapse();
    };
    document.addEventListener("keydown", onKey);
    closeBtnRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [isOpen, collapse]);

  /** 客戶自己按小按鈕打開：不倒數 */
  const reopen = () => {
    setAuto(false);
    setPaused(false);
    setPhase("open");
  };

  const hint = auto && !paused ? `${left} 秒後收起・抓住識別證甩甩看` : "抓住識別證拖曳、往旁邊甩・點 × 或外面收起";

  return (
    <>
      {phase === "chip" && (
        <button type="button" className={styles.chip} onClick={reopen} aria-label={`打開${OWNER.name}的名片`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className={styles.chipThumb} src={CARD_SRC} alt="" width={1078} height={653} />
          {/* 長短兩句都渲染、CSS 切換：手機的小按鈕要 ≤ 85px 寬，不然會壓到置中的 banner 標題「台中海線的」 */}
          <span className={`${styles.chipText} ${styles.chipTextLong}`}>收下名片</span>
          <span className={`${styles.chipText} ${styles.chipTextShort}`}>名片</span>
        </button>
      )}

      {isOpen && (
        <div
          className={`${styles.backdrop} ${phase === "closing" ? styles.backdropOut : ""}`}
          role="dialog"
          aria-modal="true"
          aria-label={`${OWNER.name}的識別證`}
        >
          {/* 識別證本體。點在證件以外＝收起（onMiss）；抓住證件＝停止倒數（onGrab） */}
          <LanyardBadge
            className={styles.stage}
            photoSrc={OWNER.photoUrl}
            name={OWNER.name}
            subtitle={`${OWNER.company}・台中海線房仲`}
            code={OWNER.phone}
            backLabel="凱心成家"
            label={BADGE_ALT}
            retract={phase === "closing"}
            onGrab={() => setPaused(true)}
            onMiss={collapse}
          />

          <button ref={closeBtnRef} type="button" className={styles.close} onClick={collapse} aria-label="收起識別證">
            ×
          </button>

          <div className={styles.panel}>
            <div className={styles.foot}>
              <span className={styles.hint} aria-live="polite">
                {hint}
              </span>
              <div className={styles.actions}>
                <a className={styles.lineBtn} href={SOCIAL.line} target="_blank" rel="noopener noreferrer">
                  加 LINE
                </a>
                <a className={styles.telBtn} href={`tel:${OWNER.phoneRaw}`}>
                  撥打電話
                </a>
              </div>
            </div>
            <div className={styles.legal}>
              {/* OWNER.title 本來就含公司名（太平洋房屋 梧棲新市鎮旗艦店 副店長），前面別再放 company，會重複 */}
              <span>
                {OWNER.name}｜{OWNER.title}
              </span>
              <Link className={styles.more} href="/card">
                完整名片頁 →
              </Link>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
