"use client";

/**
 * 數字捲到畫面裡時從 0 跳到定值（首頁「實績數字」那一排用）。
 *
 * - 伺服器端與沒有 JS 時印的就是**最終的數字**，動畫只是加分：搜尋引擎、關掉動畫的人看到的都是對的。
 * - 系統設定「減少動態效果」就不跳。
 * - 分頁在背景時 requestAnimationFrame 不會跑，數字會卡在半路 —— 所以另外放一個計時器保底，時間到一律補成定值。
 */
import { useEffect, useRef, useState } from "react";

const DURATION = 1200;

export default function CountUp({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(value);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let raf = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        const t0 = performance.now();
        const tick = (t: number) => {
          const p = Math.min(1, (t - t0) / DURATION);
          // easeOutCubic：前面快、最後慢慢停在定值
          setShown(Math.round(value * (1 - Math.pow(1 - p, 3))));
          if (p < 1) raf = requestAnimationFrame(tick);
        };
        setShown(0);
        raf = requestAnimationFrame(tick);
        timer = setTimeout(() => {
          cancelAnimationFrame(raf);
          setShown(value);
        }, DURATION + 300);
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
      if (timer) clearTimeout(timer);
      setShown(value);
    };
  }, [value]);

  return <span ref={ref}>{shown.toLocaleString("en-US")}</span>;
}
