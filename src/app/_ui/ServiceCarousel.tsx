"use client";

/**
 * 首頁「服務項目」—— 焦點卡片輪播。
 *
 * 2026-12-07 系統擁有者指定的動態：卡片橫向排成輪播，目前這張置中、最大、完全清楚；
 * 左右相鄰的縮到約 82% 並半透明，再外側更小更淡；切換時所有卡片一起滑到新位置並改變大小
 * （0.6 秒、緩入緩出）；下方左右箭頭＋圓點（目前那點拉長）；自動播放；點兩側卡片直接切過去。
 *
 * 做法：每張卡算「與目前索引的距離」d（取最近的循環方向，5 張就是 -2…2），寫進 CSS 變數 --d，
 * 位移／縮放／透明度／層次都在 ServiceCarousel.module.css 依 --d 與 data-abs 決定。
 *
 * 幾個刻意的地方：
 *   ・五張卡的字都在 HTML 裡（伺服器就渲染好），輪播只是排法 —— 搜尋引擎與讀屏照樣讀得到全部。
 *   ・從最右邊繞到最左邊的那張（d 一次跳超過 2）不做滑動過場，不然會看到它從整排卡片底下橫越過去。
 *   ・自動播放：滑鼠停在上面、鍵盤焦點在裡面、分頁在背景、使用者設定「減少動態」時都不播。
 *   ・手機可以左右滑；滑完那一下不算「點卡片」。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import s from "./ServiceCarousel.module.css";

export type ServiceItem = { icon: string; title: string; desc: string; tag: string };

const AUTOPLAY_MS = 4500;

/** 第 i 張與目前這張的距離，取最近的循環方向 */
function distance(i: number, current: number, n: number): number {
  let d = (((i - current) % n) + n) % n;
  if (d > n / 2) d -= n;
  return d;
}

export default function ServiceCarousel({ items }: { items: ServiceItem[] }) {
  const n = items.length;
  const [state, setState] = useState({ idx: 0, prev: 0 });
  const [paused, setPaused] = useState(false);
  const swipe = useRef<{ x: number; moved: boolean } | null>(null);

  const go = useCallback(
    (next: number) => setState((st) => ({ idx: ((next % n) + n) % n, prev: st.idx })),
    [n],
  );
  const step = useCallback(
    (delta: number) => setState((st) => ({ idx: (((st.idx + delta) % n) + n) % n, prev: st.idx })),
    [n],
  );

  useEffect(() => {
    if (paused || n < 2) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setInterval(() => {
      if (!document.hidden) step(1);
    }, AUTOPLAY_MS);
    return () => window.clearInterval(t);
    // state.idx 放進相依：手動切換後重新計時，不會剛點完馬上又被自動翻走
  }, [paused, n, step, state.idx]);

  return (
    <div
      className={s.wrap}
      role="group"
      aria-roledescription="輪播"
      aria-label="服務項目"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div
        className={s.stage}
        onPointerDown={(e) => {
          swipe.current = { x: e.clientX, moved: false };
        }}
        onPointerUp={(e) => {
          const sw = swipe.current;
          if (!sw) return;
          const dx = e.clientX - sw.x;
          if (Math.abs(dx) > 40) {
            sw.moved = true;
            step(dx < 0 ? 1 : -1);
          }
        }}
        onPointerCancel={() => {
          swipe.current = null;
        }}
      >
        {items.map((it, i) => {
          const d = distance(i, state.idx, n);
          const jumped = Math.abs(d - distance(i, state.prev, n)) > 2;
          return (
            <div
              key={it.title}
              className={`${s.card} ${jumped ? s.noSlide : ""}`}
              style={{ ["--d" as string]: d }}
              data-abs={Math.min(Math.abs(d), 3)}
              aria-current={d === 0 ? "true" : undefined}
              onClick={() => {
                if (swipe.current?.moved) {
                  swipe.current = null;
                  return;
                }
                if (d !== 0) go(i);
              }}
            >
              <div className={s.icon}>{it.icon}</div>
              <h3>{it.title}</h3>
              <p>{it.desc}</p>
              <span className={s.tag}>{it.tag}</span>
            </div>
          );
        })}
      </div>

      <div className={s.controls}>
        <button type="button" className={s.arrow} aria-label="上一項服務" onClick={() => step(-1)}>
          ‹
        </button>
        <div className={s.dots}>
          {items.map((it, i) => (
            <button
              key={it.title}
              type="button"
              className={`${s.dot} ${i === state.idx ? s.dotOn : ""}`}
              aria-label={`第 ${i + 1} 項：${it.title}`}
              aria-current={i === state.idx ? "true" : undefined}
              onClick={() => go(i)}
            />
          ))}
        </div>
        <button type="button" className={s.arrow} aria-label="下一項服務" onClick={() => step(1)}>
          ›
        </button>
      </div>
    </div>
  );
}
