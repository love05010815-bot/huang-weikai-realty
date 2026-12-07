"use client";

/**
 * 光暈邊框卡片（Spotlight Card）的外層 —— 一個 <ul>，游標在它上面移動時，
 * 把「游標相對每一張卡片的座標」寫進那張卡的 CSS 變數 --x、--y。
 *
 * 光是每張卡自己畫的（::before 照亮邊框那一圈、::after 內部柔光，都是以 --x／--y 為圓心的 radial-gradient），
 * 所以游標在某張卡上時，隔壁卡拿到的是「卡片外面的座標」，剛好只有靠近游標的那一側邊緣被微微點亮。
 * 游標離開整排就把 --lit 收回 0，光淡出。
 *
 * 卡片（<li>）由伺服器渲染好當 children 傳進來，這支只管座標；樣式見 home.module.css 的 .trackCard。
 * 觸控裝置沒有游標：手指滑過會亮一下，放開（pointerleave／pointercancel）就熄。
 */
import type { PointerEvent, ReactNode } from "react";

export default function SpotlightList({ className, children }: { className?: string; children: ReactNode }) {
  const aim = (e: PointerEvent<HTMLUListElement>) => {
    const list = e.currentTarget;
    for (const el of Array.from(list.children) as HTMLElement[]) {
      const r = el.getBoundingClientRect();
      el.style.setProperty("--x", `${Math.round(e.clientX - r.left)}px`);
      el.style.setProperty("--y", `${Math.round(e.clientY - r.top)}px`);
    }
    list.style.setProperty("--lit", "1");
  };
  const off = (e: PointerEvent<HTMLUListElement>) => e.currentTarget.style.setProperty("--lit", "0");

  return (
    <ul className={className} onPointerMove={aim} onPointerEnter={aim} onPointerLeave={off} onPointerCancel={off}>
      {children}
    </ul>
  );
}
