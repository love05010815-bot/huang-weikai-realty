"use client";

/**
 * 成交紀錄的三個分頁：「成交紀錄」（清單＋建檔）／「統計數據」／「社區外觀照」（2026-12-08 加，?tab=photos）。跟屋主建檔同一套：
 * 分頁狀態放網址 `?tab=stats`，兩個面板都掛著只切顯示（切回清單時搜尋字、展開的卡片都還在）。
 * 用 useSearchParams 所以 page.tsx 那邊要包 Suspense。
 */
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@/app/admin/_ui/icons";
import styles from "./deals-admin.module.css";

type Tab = "list" | "stats" | "photos";

export default function DealsTabs({ list, stats, photos }: { list: React.ReactNode; stats: React.ReactNode; photos: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const raw = sp.get("tab");
  const tab: Tab = raw === "stats" ? "stats" : raw === "photos" ? "photos" : "list";

  function go(next: Tab) {
    const q = new URLSearchParams(sp.toString());
    if (next === "list") q.delete("tab");
    else q.set("tab", next);
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  return (
    <>
      <div className={styles.tabBar} role="tablist">
        <button type="button" role="tab" aria-selected={tab === "list"} className={`${styles.tabBtn} ${tab === "list" ? styles.tabOn : ""}`} onClick={() => go("list")}>
          <Icon name="money" size={15} /> 成交紀錄
        </button>
        <button type="button" role="tab" aria-selected={tab === "stats"} className={`${styles.tabBtn} ${tab === "stats" ? styles.tabOn : ""}`} onClick={() => go("stats")}>
          <Icon name="chart" size={15} /> 統計數據
        </button>
        <button type="button" role="tab" aria-selected={tab === "photos"} className={`${styles.tabBtn} ${tab === "photos" ? styles.tabOn : ""}`} onClick={() => go("photos")}>
          <span aria-hidden="true">📷</span> 社區外觀照
        </button>
      </div>
      <div hidden={tab !== "list"}>{list}</div>
      <div hidden={tab !== "stats"}>{stats}</div>
      <div hidden={tab !== "photos"}>{photos}</div>
    </>
  );
}
