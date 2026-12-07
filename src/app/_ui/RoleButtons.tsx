"use client";

/**
 * 首頁 hero 的「我是屋主／我是買方」兩顆 —— 游標擴散填滿按鈕。
 *
 * 2026-12-07 系統擁有者指定的動態：描邊膠囊；滑鼠移入時主色圓形從「游標進來的那一點」放大到填滿，
 * 字同時變白；移出時圓改以「游標離開的那一點」為中心縮小，所以從哪邊出去、顏色就往哪邊收。
 * 約 0.55 秒、緩入緩出。
 *
 * 做法：pointerenter／pointerleave 時用 getBoundingClientRect 算游標在按鈕內的座標，寫進 CSS 變數
 * --x、--y；圓的直徑 --d 取「到最遠角的距離 × 2」確保蓋得滿。圓本身用 transform: scale(0→1) 做 transition，
 * 樣式在 home.module.css 的 .heroRoleBtn／.heroRoleFill。
 *
 * 移出時圓心會瞬間換到離開點 —— 那一刻圓是 scale(1)，而直徑是照新圓心重算的、一樣蓋滿整顆，所以看不到跳動。
 * 鍵盤 Tab 到按鈕時沒有游標位置，CSS 用預設值（正中央）填滿。
 */
import Link from "next/link";
import type { PointerEvent } from "react";
import styles from "@/app/home.module.css";

type Item = { path: string; label: string; icon: string };

function aim(e: PointerEvent<HTMLAnchorElement>, filled: boolean) {
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  // 游標可能剛好落在邊框外一點點（pointerleave 尤其），夾回按鈕範圍內
  const x = Math.min(Math.max(e.clientX - r.left, 0), r.width);
  const y = Math.min(Math.max(e.clientY - r.top, 0), r.height);
  const far = Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y));
  el.style.setProperty("--x", `${x}px`);
  el.style.setProperty("--y", `${y}px`);
  el.style.setProperty("--d", `${Math.ceil(far * 2) + 4}px`);
  if (filled) el.dataset.fill = "1";
  else delete el.dataset.fill;
}

export default function RoleButtons({ items }: { items: Item[] }) {
  return (
    <div className={styles.heroRoles} aria-label="我是屋主或買方">
      {items.map((r) => (
        <Link
          key={r.path}
          className={styles.heroRoleBtn}
          href={r.path}
          onPointerEnter={(e) => aim(e, true)}
          onPointerLeave={(e) => aim(e, false)}
        >
          <span className={styles.heroRoleFill} aria-hidden="true" />
          <span className={styles.heroRoleIcon} aria-hidden="true">
            {r.icon}
          </span>
          <span className={styles.heroRoleLabel}>{r.label}</span>
          <span className={styles.heroRoleArrow} aria-hidden="true">
            ›
          </span>
        </Link>
      ))}
    </div>
  );
}
