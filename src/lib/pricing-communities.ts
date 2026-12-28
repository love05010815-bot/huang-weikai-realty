/**
 * 開價速算可以搜的社區名（後台 /admin/pricing 與同事版 /pricing 共用）。
 *
 * 來源＝建案地圖那份建案（名稱＋他親手點的座標），只有梧棲、清水、沙鹿、龍井 —— 跟成交資料的範圍一樣。
 * 有座標的才收；別名另外算一筆。
 */
import { AREA_LABEL, COORDS, PROJECTS } from "@/data/port-projects";
import type { Community } from "@/lib/garbage-truck";

export function pricingCommunities(): Community[] {
  const out: Community[] = [];
  const seen = new Set<string>();
  for (const p of PROJECTS) {
    const c = COORDS[p.id];
    if (!c) continue;
    for (const name of [p.name, p.alias]) {
      if (!name || seen.has(`${name}|${p.area}`)) continue;
      seen.add(`${name}|${p.area}`);
      out.push({ name, area: AREA_LABEL[p.area], lat: c.lat, lng: c.lng });
    }
  }
  return out;
}
