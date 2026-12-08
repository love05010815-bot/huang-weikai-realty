"use client";

/**
 * Dock 放大選單（Dock Magnify）—— 首頁「免費小工具」那一排入口。
 *
 * 2026-12-08 系統擁有者指定的動態：像 macOS Dock 的一排圓角圖示，游標在圖示列附近左右移動時，
 * 最靠近游標的放大到約 1.9 倍、左右鄰近的依距離遞減，其他圖示被往兩側推開；游標離開全部恢復。
 * 算法照他給的：scale = 1 + 0.9 × max(0, 1 − 距離 ÷ 影響範圍)，寫進每顆的 CSS 變數 --k，
 * 寬高由 CSS 用 --k 算（見 ToolDock.module.css），所以是排版自己把鄰居推開，不是 transform。
 *
 * 幾個刻意的地方：
 *   ・距離用「靜止時的位置」算，不是放大中的即時位置 —— 圖示一放大整排就變寬、每顆都在移動，
 *     拿即時位置算會自己追自己、整排抖。做法是把游標在整排裡的比例換回靜止時的座標。
 *   ・只有「有游標＋夠寬」才放大（跟 CSS 的 media query 同一句）。手機、平板是 5 顆一列的格子，不放大。
 *   ・鍵盤 Tab 到哪一顆，那一顆就當成游標所在位置放大，離開焦點恢復。
 *   ・圖示底下固定有短名稱（config/tools.ts 的 short）：純圖示客戶看不出是什麼工具。
 *     完整名稱放在 aria-label 與 title。
 */
import Link from "next/link";
import { useRef } from "react";
import s from "./ToolDock.module.css";

type Item = { href: string; icon: string; title: string; short: string };

const BASE = 60; // 靜止時一顆的邊長（px），要跟 CSS 的 --base 一樣
const GAP = 12; // 兩顆之間的間距（px），要跟 CSS 的 gap 一樣
const PAD = 16; // 整排左右內距（px），要跟 CSS 的 padding 一樣
const BOOST = 0.9; // 最多再放大幾倍（1 + 0.9 = 1.9 倍）
const RANGE = 170; // 影響範圍（px）：離游標這麼遠以外的不放大
const DOCK_MQ = "(hover: hover) and (min-width: 960px)";

export default function ToolDock({ items }: { items: Item[] }) {
  const dock = useRef<HTMLDivElement>(null);

  const restWidth = PAD * 2 + items.length * BASE + (items.length - 1) * GAP;
  const restCenter = (n: number) => PAD + BASE / 2 + n * (BASE + GAP);

  /** x＝游標在「靜止時那一排」裡的橫向座標；null＝全部恢復 */
  const apply = (x: number | null) => {
    const el = dock.current;
    if (!el) return;
    Array.from(el.children).forEach((child, n) => {
      const k = x === null ? 1 : 1 + BOOST * Math.max(0, 1 - Math.abs(x - restCenter(n)) / RANGE);
      (child as HTMLElement).style.setProperty("--k", k.toFixed(3));
    });
  };

  const enabled = () => typeof window !== "undefined" && window.matchMedia(DOCK_MQ).matches;

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || !enabled() || !dock.current) return;
    const r = dock.current.getBoundingClientRect();
    if (r.width <= 0) return;
    apply(((e.clientX - r.left) / r.width) * restWidth);
  };

  return (
    <div className={s.zone} onPointerMove={onMove} onPointerLeave={() => apply(null)}>
      <div className={s.dock} ref={dock}>
        {items.map((t, n) => (
          <Link
            key={t.href}
            className={s.item}
            href={t.href}
            aria-label={t.title}
            title={t.title}
            onFocus={(e) => {
              if (enabled() && e.currentTarget.matches(":focus-visible")) apply(restCenter(n));
            }}
            onBlur={() => apply(null)}
          >
            <span className={s.tile} aria-hidden="true">
              {t.icon}
            </span>
            <span className={s.label} aria-hidden="true">
              {t.short}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
