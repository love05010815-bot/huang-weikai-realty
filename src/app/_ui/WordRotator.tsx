"use client";

/**
 * 遮罩換詞（Word Rotator）—— 首頁大標「房產找瑋凱 ○○○○○」後面那個詞。
 *
 * 2026-12-07 系統擁有者指定的動態：前綴固定，後面的詞放在遮罩裡輪播 —— 新詞逐字從下方滑上來，
 * 停留，再逐字往上滑出，接著換下一個詞；輪播的詞用強調色（顏色由外面傳進來的 className 決定）。
 * 他給的參考做法是 GSAP SplitText；這裡沒有為了一行字多裝一套動畫庫，用 CSS keyframes＋每個字的延遲做同一件事。
 *
 * 幾個刻意的地方：
 *   ・伺服器渲染的就是第一個詞的完整文字；動畫的字全部 aria-hidden，讀屏與搜尋引擎讀到的固定是
 *     「房產找瑋凱 安心不踩雷」（另外放一份看不見的文字），不會讀到換到一半的字。
 *   ・遮罩寬度用「最長的那個詞」撐（一份看不見的佔位字），換詞時整行不會左右跳。
 *   ・使用者設定「減少動態效果」就不輪播，停在第一個詞。
 *   ・分頁在背景時不換（回來才不會看到連跳好幾個）。
 */
import { useEffect, useState } from "react";
import s from "./WordRotator.module.css";

const STAGGER_MS = 60; // 每個字晚多少出發
const MOVE_MS = 520; // 一個字滑進或滑出花多久
const HOLD_MS = 2200; // 整個詞停留多久

export default function WordRotator({ words, className }: { words: readonly string[]; className?: string }) {
  const [i, setI] = useState(0);
  // idle＝伺服器渲染出來的靜止狀態（第一個詞直接顯示，不播進場）；in＝滑進來並停留；out＝滑出去
  const [phase, setPhase] = useState<"idle" | "in" | "out">("idle");

  const word = words[i] ?? "";
  const chars = Array.from(word);
  const longest = words.reduce((a, b) => (Array.from(b).length > Array.from(a).length ? b : a), "");

  useEffect(() => {
    if (words.length < 2) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const travel = MOVE_MS + STAGGER_MS * (chars.length - 1);
    const wait = phase === "out" ? travel : phase === "in" ? travel + HOLD_MS : HOLD_MS;
    const t = window.setTimeout(function tick() {
      if (document.hidden) {
        window.setTimeout(tick, 500);
        return;
      }
      if (phase === "out") {
        setI((n) => (n + 1) % words.length);
        setPhase("in");
      } else {
        setPhase("out");
      }
    }, wait);
    return () => window.clearTimeout(t);
  }, [phase, i, words.length, chars.length]);

  return (
    <span className={`${s.mask} ${className ?? ""}`}>
      <span className={s.srOnly}>{words[0]}</span>
      <span className={s.sizer} aria-hidden="true">
        {longest}
      </span>
      <span className={s.word} aria-hidden="true" key={`${i}-${phase}`}>
        {chars.map((ch, n) => (
          <span
            key={n}
            className={`${s.ch} ${phase === "in" ? s.in : phase === "out" ? s.out : ""}`}
            style={{ animationDelay: `${n * STAGGER_MS}ms`, animationDuration: `${MOVE_MS}ms` }}
          >
            {ch}
          </span>
        ))}
      </span>
    </span>
  );
}
