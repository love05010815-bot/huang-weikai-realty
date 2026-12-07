/**
 * 首頁 hero 的「我是屋主／我是買方」兩顆。
 *
 * 2026-12-07 一天內換了兩版：早上是「游標擴散填滿」（要算游標座標，所以當時是 client 元件），
 * 同日他改貼一段「立體方塊按鈕」的 CSS 指定照做 —— 那一版純 CSS 就做得出來，這支退回一般的 server 元件，
 * 只負責排 HTML。樣式與設計說明在 home.module.css 的 .heroRoleBtn。
 */
import Link from "next/link";
import styles from "@/app/home.module.css";

type Item = { path: string; label: string; icon: string };

export default function RoleButtons({ items }: { items: Item[] }) {
  return (
    <div className={styles.heroRoles} aria-label="我是屋主或買方">
      {items.map((r) => (
        <Link key={r.path} className={styles.heroRoleBtn} href={r.path}>
          <span className={styles.heroRoleIcon} aria-hidden="true">
            {r.icon}
          </span>
          {r.label}
          <span className={styles.heroRoleArrow} aria-hidden="true">
            ›
          </span>
        </Link>
      ))}
    </div>
  );
}
