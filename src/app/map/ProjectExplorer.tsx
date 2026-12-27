"use client";

/**
 * 台中港市鎮中心 —— 建案地圖（總成）
 *
 * 2026-08-23 系統擁有者拍板：原本「地圖」與「建案總覽」是分開的兩層，
 * 現在合併成一個 —— **點地圖上的大樓圖示就顯示該建案**，
 * 下方接著列出瑋凱在該建案的在售物件。
 *
 * 🔴 2026-10-02 系統擁有者拍板：**詳情面板那一段建案資料（建設公司／位置／完工／屋齡／戶數／
 *    周邊機能／資料出處）整段不顯示了**，日後每棟直接做成「社區銷售報告書」（/map/report/<id>，
 *    後台 /admin/reports），**點案名那幾個字直接開報告書**。沒有報告書的建案案名就是純文字。
 *    不要把 <dl> 加回來。
 *
 * ## 版面為什麼長這樣
 *
 * 詳情放在地圖「下方」而不是右側欄：在售物件是完整的物件卡片
 * （照片相簿＋賣點條列＋兩顆按鈕），320px 的側欄塞不下，硬塞會變成
 * 一直換行的窄長條。地圖下方是全寬，卡片才排得開。
 *
 * ## 在售物件哪裡來
 *
 * **後台 `/admin/map-listings`（建案地圖物件）**，資料在 `map_listing` 表。
 * 這是跟「精選好案」**完全分開**的一套 —— 2026-08-23 系統擁有者拍板。
 *
 * 先前那版是拿精選好案的 `area` 欄做文字比對來掛（「清水區・聯悅聚」），已廢除：
 * 打錯字物件就默默消失，而且沒辦法「只上架到地圖、不上架到首頁」。
 *
 * ⚠️ 這裡的物件卡片**刻意不放「影片賞析」按鈕**（系統擁有者指定）。
 * 🚫 2026-10-20 下午系統擁有者拍板：「物件介紹 ↗」外連拿掉、賣點不列、**整張卡點了進站內單戶頁
 *    `/map/listing/<id>`**（跟精選好案同一套畫面，資料從太平洋官網抓）。卡上只剩「預約諮詢」「＋ 比較」。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ZONES } from "@/data/port-zones";
import {
  AREA_LABEL,
  COORDS,
  PROJECTS,
  STATUS_LABEL,
  AREA_FILTERS,
  projectStats,
  type Project,
  type ProjectArea,
  type ProjectStatus,
} from "@/data/port-projects";
import LeafletMap from "./LeafletMap";
import CompareBar, { type CompareItem } from "@/app/_ui/compare/CompareBar";
import { useCompare } from "@/app/_ui/compare/useCompare";
import { COMPARE_MAX, COMPARE_MIN, compareHref } from "@/lib/map-compare";
import FavButton from "@/app/_ui/favorites/FavButton";
import { recordTrail } from "@/app/_ui/favorites/store";
import { looseTotal, priceText, type LooseGroup, type ProjectInventoryMap } from "@/lib/project-inventory";
import ProjectInventory from "./ProjectInventory";
import styles from "./Map.module.css";

/*
 * 🔴 2026-10-20 晚上系統擁有者拍板：「物件不用區分我 key 的跟您抓到的，我 key 的部分全部移除，都改以官網抓到的資料為主」。
 *    所以上面那段「在售物件哪裡來（map_listing）」已經不是這頁的現況：
 *      ・詳情面板只剩一段 —— 太平洋官網在這個建案的在售物件（`inventory` prop，lib/project-inventory-data.ts 在伺服器對好的），
 *        一列一戶、整列進 /map/unit/<S 編號>、「＋ 比較」勾的也是 S 編號；
 *      ・他在後台 key 的 map_listing 卡片、⭐ 星號物件**都不畫了**（後台與 /map/listing/<id> 那條路還在，只是地圖不吃）；
 *        他在後台點過的「這戶屬於哪個建案」仍是對照的第一順位（overrides）。
 *    `ProjectListing`／`SoloMapListing` 兩個型別留著給還 import 它們的檔案，這頁自己不再用。
 */
type AreaFilter = "all" | ProjectArea;

/**
 * 掛在建案底下的在售物件。
 *
 * ⚠️ 這批資料來自 **`map_listing` 表**（後台 `/admin/map-listings`），
 *    跟「精選好案」是兩套，不共用。2026-08-23 系統擁有者拍板。
 */
export type ProjectListing = {
  id: string;
  title: string;
  /** 原始值，PhotoCarousel 自己會解析成網址 */
  photos: string[];
};


/** 中文數字對照。只用來認建案名稱結尾的序號，不是通用轉換器。 */
const CJK_NUM: Record<string, number> = {
  〇: 0, 零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4,
  五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};

/** 中文數字轉阿拉伯數字，支援 1–99（十／十二／二十／二十三）。看不懂回 null。 */
function cjkNumber(text: string): number | null {
  const at = text.indexOf("十");
  if (at >= 0) {
    const tens = at === 0 ? 1 : CJK_NUM[text.slice(0, at)];
    const ones = at === text.length - 1 ? 0 : CJK_NUM[text.slice(at + 1)];
    if (tens === undefined || ones === undefined) return null;
    return tens * 10 + ones;
  }
  let n = 0;
  for (const ch of text) {
    const d = CJK_NUM[ch];
    if (d === undefined) return null;
    n = n * 10 + d;
  }
  return n;
}

/** 名稱結尾的序號：半形 1、全形１、中文一 都認。 */
const SEQ_TAIL = /^(.*?)([0-9０-９]+|[〇零一二三四五六七八九十]+)$/;

/**
 * 把建案名稱拆成「系列名 + 序號」。沒有序號的話 seq = -1。
 *
 * 為什麼要拆：同系列的案子要照 1、2、3 排（中港雲頂1→中港雲頂3、遠雄之星1…8），
 * 直接比字串會排成 1、10、2。
 *
 * ⚠️ **只認名稱結尾的數字**，中間的不算 —— 否則「三井」「五權」這種名字
 *    會被誤判成序號，整個系列的分組就跑掉了。
 */
function nameKey(name: string): { base: string; seq: number } {
  const m = SEQ_TAIL.exec(name);
  if (!m) return { base: name, seq: -1 };
  const ascii = m[2].replace(/[０-９]/g, (c) =>
    String.fromCharCode(c.charCodeAt(0) - 0xfee0)
  );
  const seq = /^[0-9]+$/.test(ascii) ? Number(ascii) : cjkNumber(m[2]);
  if (seq === null) return { base: name, seq: -1 };
  return { base: m[1], seq };
}

const TONE_SWATCH: Record<ProjectStatus, string> = {
  presale: "#D9466F",
  newly: "#1E6FA8",
  completed: "#2F7A34",
  // 待確認：中性灰，跟三個真階段的紅／藍／綠一眼分得開
  unknown: "#7A756E",
};

/** 明確對照，不要用 `badge${status}` 組字串 —— CSS Modules 的類名是雜湊過的，
    組錯了不會報錯，只是樣式默默不見。 */
const BADGE_CLASS: Record<ProjectStatus, string> = {
  presale: styles.badgePresale,
  newly: styles.badgeNewly,
  completed: styles.badgeDone,
  unknown: styles.badgeUnknown,
};

/**
 * 沒有建案、自己帶座標的在售物件（2026-09-17）。
 * 地圖上是一顆星號，點了在下方顯示這一戶 —— 沒有建案資訊可以顯示，所以只有物件本身。
 */
export type SoloMapListing = ProjectListing & { lat: number; lng: number };

export default function ProjectExplorer({
  reports = [],
  inventory = {},
  loose = [],
}: {
  /** 📄 有已發佈「社區銷售報告書」的建案 id（後台 /admin/reports 發佈的），詳情面板多一顆入口 */
  reports?: string[];
  /**
   * 🏢 太平洋官網在各建案的在售物件（lib/project-inventory-data.ts 在伺服器對好的）。
   * 2026-10-20 晚上起這是地圖上**唯一**的一套在售物件：詳情面板那一段、清單的「在售 N」、圖釘上的 ★ 都看它。
   */
  inventory?: ProjectInventoryMap;
  /**
   * 📍 掛不上任何建案的官網在售物件，照座標分組（2026-12-27 他要的：「未歸類在我設定的區域內的物件也要抓取進去」）。
   * 地圖上一組一顆橘色小圓點、清單最底下照行政區收合、點了在詳情面板列出那個點上的每一戶。
   * ⚠️ 不跟著區域篩選臉走（它們沒有 area，篩下去會整批消失）；搜尋框有字時才照標題／行政區濾。
   */
  loose?: LooseGroup[];
}) {
  const hasReport = useMemo(() => new Set(reports), [reports]);
  const [area, setArea] = useState<AreaFilter>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** 📍 選到哪一顆小圓點（LooseGroup.key）。跟 selectedId 互斥：選建案就清掉它，反之亦然 */
  const [looseKey, setLooseKey] = useState<string | null>(null);

  const stats = useMemo(() => projectStats(), []);
  /** 🏢 建案 id → 官網在售幾間 */
  const invCount = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [id, list] of Object.entries(inventory)) out[id] = list.length;
    return out;
  }, [inventory]);
  const invTotal = useMemo(() => Object.values(inventory).reduce((s, l) => s + l.length, 0), [inventory]);

  /** 每個區域各有幾案。商圈現在都是 0 —— 照實顯示，不要藏 */
  const areaCounts = useMemo(() => {
    const m: Partial<Record<ProjectArea, number>> = {};
    for (const p of PROJECTS) m[p.area] = (m[p.area] ?? 0) + 1;
    return m;
  }, []);
  /**
   * 圖例要列哪幾個階段。**只列全站真的有建案的**，用 `TONE_SWATCH` 的順序（預售→新成屋→成屋→待確認）。
   *
   * 為什麼不直接列 `Object.keys(TONE_SWATCH)`：`unknown`（待確認）是 2026-09-02 為了
   * 「只有案名、沒有銷售階段」那批新增的，2026-09-05 系統擁有者把最後 18 案的階段補完之後
   * **全站 0 案是 unknown** —— 再照 keys 列，圖例上就會有一顆灰點對不到任何圖釘。
   *
   * ⚠️ 用全站算、不是用篩選後的 `rows` 算 —— 用 rows 的話換一顆篩選臉圖例就會少一格、跳動。
   * ⚠️ `unknown` 這個值**不要因為現在 0 案就刪掉**，下一批「只有案名」的資料進來就會再用到。
   */
  const legendStatuses = useMemo(() => {
    const has = new Set(PROJECTS.map((p) => p.status));
    return (Object.keys(TONE_SWATCH) as ProjectStatus[]).filter((k) => has.has(k));
  }, []);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = PROJECTS.filter((p) => {
      if (area !== "all" && p.area !== area) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.alias?.toLowerCase().includes(q) ||
        p.builder.toLowerCase().includes(q)
      );
    });

    // 先數出每個「建商＋系列名」有幾個案子。**兩案以上才算系列**。
    //
    // 為什麼要這道門檻：名稱結尾帶數字不代表就是系列。只有一個案子的話，
    // 讓它憑一個數字就插隊到建商最前面太粗暴（例如未來有人取名「長虹天一」）。
    // 有同伴才成系列，這樣單獨一案永遠不會影響別人的位置。
    const seriesSize = new Map<string, number>();
    for (const p of list) {
      const k = nameKey(p.name);
      if (k.seq < 0) continue;
      const key = p.builder + "//" + k.base;
      seriesSize.set(key, (seriesSize.get(key) ?? 0) + 1);
    }
    const inSeries = (p: Project, k: { base: string; seq: number }) =>
      k.seq >= 0 && (seriesSize.get(p.builder + "//" + k.base) ?? 0) >= 2;

    return list.sort((a, b) => {
      // ① 依建商名稱排序（系統擁有者拍板，原本是戶數多到少）。
      // 中文要用 localeCompare 指定 zh-Hant，不能用原生字串比較 ——
      // 原生是照 Unicode 編碼排，跟人類直覺的順序對不上，同一家建商也不會排在一起。
      const byBuilder = a.builder.localeCompare(b.builder, "zh-Hant");
      if (byBuilder !== 0) return byBuilder;

      const ka = nameKey(a.name);
      const kb = nameKey(b.name);
      const sa = inSeries(a, ka);
      const sb = inSeries(b, kb);

      // ② 系列案整串排在同一家建商的最前面（2026-08-24 系統擁有者拍板）：
      //    遠雄 → 之星1…8、幸福成、星呈；聖璽 → 中港雲頂1、中港雲頂3。
      if (sa !== sb) return sa ? -1 : 1;

      // ③ 系列之間先比系列名，同一系列內部照序號小到大
      if (sa && sb) {
        const byBase = ka.base.localeCompare(kb.base, "zh-Hant");
        return byBase !== 0 ? byBase : ka.seq - kb.seq;
      }

      // ④ 非系列案維持戶數多到少；戶數一樣才比名字，讓順序固定不跳動
      const byUnits = (b.units ?? 0) - (a.units ?? 0);
      return byUnits !== 0 ? byUnits : a.name.localeCompare(b.name, "zh-Hant");
    });
  }, [area, query]);

  const selected = useMemo(
    () => PROJECTS.find((p) => p.id === selectedId) ?? null,
    [selectedId]
  );
  const onSelect = useCallback((p: Project) => {
    setLooseKey(null);
    setSelectedId(p.id);
  }, []);

  /** 📍 沒掛上建案的物件：搜尋框有字就照標題／行政區濾（建案搜「遠雄」時不要留一地圓點） */
  const looseShown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return loose;
    return loose
      .map((g) => (g.district.toLowerCase().includes(q) ? g : { ...g, items: g.items.filter((it) => it.title.toLowerCase().includes(q)) }))
      .filter((g) => g.items.length > 0);
  }, [loose, query]);
  const looseCount = useMemo(() => looseTotal(loose), [loose]);
  const solo = useMemo(
    () =>
      looseShown.map((g) => ({
        id: g.key,
        title: g.items.length > 1 ? `${g.items[0].title} 等 ${g.items.length} 間` : g.items[0].title,
        lat: g.lat,
        lng: g.lng,
        count: g.items.length,
      })),
    [looseShown],
  );
  const looseByDistrict = useMemo(() => {
    const m = new Map<string, LooseGroup[]>();
    for (const g of looseShown) {
      const k = g.district || "其他";
      const list = m.get(k);
      if (list) list.push(g);
      else m.set(k, [g]);
    }
    return [...m.entries()].map(([district, groups]) => ({ district, groups, n: looseTotal(groups) })).sort((a, b) => b.n - a.n);
  }, [looseShown]);
  const selectedLoose = useMemo(() => (looseKey ? (loose.find((g) => g.key === looseKey) ?? null) : null), [loose, looseKey]);

  /**
   * 🔀 物件比較（2026-09-10 系統擁有者指定）：卡片上「＋ 比較」勾起來、畫面底下浮一條比較列、
   * 「開始比較」開新分頁 /map/compare。勾選狀態在 useCompare（sessionStorage）。
   *
   * 比較列要顯示建案名＋標題，所以先把 listings 攤成 id → 那一戶。
   * sessionStorage 裡若留著已下架的 id（別的分頁勾的、之後成交了），這裡對不到就自動剔除，
   * 「已選 N 件」才不會把看不見的那戶也算進去。
   */
  const compare = useCompare();
  const listingIndex = useMemo(() => {
    const m = new Map<string, CompareItem>();
    for (const [projectId, list] of Object.entries(inventory)) {
      const project = PROJECTS.find((p) => p.id === projectId)?.name ?? "";
      for (const l of list) m.set(l.id, { id: l.id, title: l.title, project });
    }
    // 📍 沒掛上建案的也能勾比較；「建案」那格放行政區
    for (const g of loose) for (const l of g.items) m.set(l.id, { id: l.id, title: l.title, project: g.district });
    return m;
  }, [inventory, loose]);
  const compareItems = useMemo(
    () => compare.ids.map((id) => listingIndex.get(id)).filter((x): x is CompareItem => x !== undefined),
    [compare.ids, listingIndex],
  );
  const { replace: replaceCompare } = compare;
  const staleCompare = compareItems.length !== compare.ids.length;
  useEffect(() => {
    if (staleCompare) replaceCompare(compareItems.map((x) => x.id));
  }, [staleCompare, compareItems, replaceCompare]);

  /**
   * 左側清單依區域分組（2026-09-04 系統擁有者拿另一家的互動地圖當範本：
   * 左邊長條清單、右上地圖、右下物件資訊）。順序照 AREA_FILTERS，0 案的區不出現。
   * 組內順序就是 `rows` 的順序（建商→系列→戶數），編號只是視覺上的序號，不是 id。
   */
  const groups = useMemo(
    () =>
      AREA_FILTERS.map((f) => ({ ...f, items: rows.filter((p) => p.area === f.value) })).filter(
        (g) => g.items.length > 0
      ),
    [rows]
  );

  /**
   * 從清單點建案：手機上清單在最下面、詳情在地圖下面 —— 點了之後詳情在畫面外，
   * 看起來就像「按鈕沒反應」（這頁被回報過三次的老毛病）。≤900px 時捲到詳情。
   * 桌機兩欄並排，詳情就在右邊，不用捲。地圖自己會移到那根圖釘（見 LeafletMap 的換選取 effect）。
   */
  const detailRef = useRef<HTMLElement>(null);
  const pickFromList = useCallback((p: Project) => {
    setLooseKey(null);
    setSelectedId(p.id);
    if (typeof window !== "undefined" && window.innerWidth <= 900) {
      // 等 React 把詳情畫出來再捲，不然捲到的是舊的空狀態
      window.setTimeout(() => detailRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }), 0);
    }
  }, []);

  /** 📍 點小圓點（地圖上或清單裡）：同樣要在手機上捲到詳情，不然像沒反應 */
  const pickLoose = useCallback((key: string) => {
    setSelectedId(null);
    setLooseKey(key);
    if (typeof window !== "undefined" && window.innerWidth <= 900) {
      window.setTimeout(() => detailRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }), 0);
    }
  }, []);

  /**
   * ❤️ 瀏覽足跡（2026-10-02）：點到哪個建案就記一筆，存在客戶自己的瀏覽器（lib/favorites.ts）。
   * 記的是「建案」不是在售物件 —— 收藏頁回來會現查那個建案現在有幾件在售。
   */
  useEffect(() => {
    if (!selected) return;
    recordTrail({
      kind: "project",
      key: selected.id,
      title: selected.name,
      sub: `${selected.builder}・${AREA_LABEL[selected.area]}`,
    });
  }, [selected]);

  /**
   * `/map?project=<id>`：收藏頁的「到地圖看這個建案」會帶著 id 回來，進頁就選中那一案並捲到詳情
   * （地圖自己會移到那根圖釘，見 LeafletMap 的換選取 effect）。
   *
   * 用 window.location 而不是 useSearchParams —— 這頁是靜態產生＋定時重生的（page.tsx 的 revalidate），
   * useSearchParams 會要求整頁包 Suspense，不包 build 直接失敗。
   * 捲動用 setTimeout 不用 requestAnimationFrame、也不帶 behavior:"smooth"：
   * 兩個都在這頁實測過會「沒捲、也不報錯」（見 learning_silent_failure_pattern）。
   */
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("project");
    if (!id || !PROJECTS.some((p) => p.id === id)) return;
    setSelectedId(id);
    window.setTimeout(() => detailRef.current?.scrollIntoView({ block: "start" }), 0);
  }, []);

  return (
    // 比較列浮在畫面底下時多留一段底部空間，最後一張卡的按鈕才不會被它蓋住
    <div className={compareItems.length > 0 ? `${styles.explorer} ${styles.explorerWithBar}` : styles.explorer}>
      {/* 概況統計列（39個建案／19家建商／…）2026-08-27 系統擁有者指定拿掉。
          `stats` 本身沒有刪 —— 下面的篩選膠囊還在用它顯示各階段案數。 */}

      {/* ── 左側工具：搜尋＋區域臉（桌機在左欄最上面、手機在最上面）──
          2026-09-04 版面重排：左側長條清單、右上地圖、右下詳情＋在售物件。
          `.explorer` 是格線，三個格子用 grid-area 擺位（tools／list／main），
          手機只是換一份 grid-template-areas，DOM 順序不動。 */}
      <div className={styles.tools}>
        <label className={styles.search}>
          <span className={styles.srOnly}>搜尋建案或建商</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜尋建案或建商，例如：遠雄、聯悅"
            className={styles.searchInput}
          />
        </label>

      {/* ── 篩選：一排，依區域（2026-08-27 系統擁有者指定，原本上面還有一排銷售階段）──

          ⚠️ 沙鹿那四個商圈目前案數都是 0（39 案全在重劃區內），這是刻意留的空位，
             系統擁有者說之後會補商圈的建案。**不要因為現在是 0 就把它們藏起來** ——
             藏了他補完資料會找不到臉在哪。案數照實顯示，點下去有專屬的空狀態文字。

          ⚠️ 「核心區」不在這排（系統擁有者：不需要核心區這塊）。還掛著那個值的 3 案
             目前只有「全部」看得到，詳見 port-projects.ts 的 ProjectArea 註解。 */}
      <div className={styles.chips} role="group" aria-label="依區域篩選">
        <button
          type="button"
          className={area === "all" ? styles.chipOn : styles.chip}
          onClick={() => setArea("all")}
          aria-pressed={area === "all"}
        >
          {`全部（${stats.total}）`}
        </button>
        {AREA_FILTERS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            className={area === value ? styles.chipOn : styles.chip}
            onClick={() => setArea(value)}
            aria-pressed={area === value}
          >
            {`${label}（${areaCounts[value] ?? 0}）`}
          </button>
        ))}
      </div>
      </div>

      {/* ── 左側建案清單（桌機在左欄、手機在最下面）──
          2026-08-26 曾拍板「不要一進來就攤開清單、收進 <details>」；2026-09-04 系統擁有者
          拿另一家的互動地圖當範本改成長條側欄，清單重新變成常駐可見。
          ⚠️ 這份清單也是這頁在 Google 上幾乎全部的關鍵字面（「梧棲重劃區建案」「遠雄之星」…），
             常駐可見比收合更好，**不要再收回 <details> 或改成點了才渲染**。 */}
      <aside className={styles.sideList} aria-label="建案清單">
        <div className={styles.sideHead}>
          <span>{`建案清單 ${rows.length}／${stats.total}`}</span>
          {invTotal + looseCount > 0 && <span className={styles.sideMine}>{`在售 ${invTotal + looseCount} 間`}</span>}
        </div>
        {rows.length === 0 ? (
          <p className={styles.empty}>沒有符合的建案。換個關鍵字或篩選試試。</p>
        ) : (
          groups.map((g) => (
            <section key={g.value} className={styles.sideGroup}>
              <h3 className={styles.sideGroupHead}>
                <span>{g.label}</span>
                <em>{g.items.length}</em>
              </h3>
              <ol className={styles.sideRows}>
                {g.items.map((p, i) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className={p.id === selectedId ? styles.sideRowOn : styles.sideRow}
                      onClick={() => pickFromList(p)}
                      aria-pressed={p.id === selectedId}
                    >
                      <span className={styles.sideNum}>{String(i + 1).padStart(2, "0")}</span>
                      <span className={styles.sideText}>
                        <b>{p.name}</b>
                        <em>{p.builder}</em>
                      </span>
                      <span className={styles.sideMeta}>
                        {(invCount[p.id] ?? 0) > 0 && <u>{`在售 ${invCount[p.id]}`}</u>}
                        {!COORDS[p.id] && <s>未標位置</s>}
                        <i style={{ background: TONE_SWATCH[p.status] }} aria-hidden="true" />
                      </span>
                      <span className={styles.sideArrow} aria-hidden="true">→</span>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          ))
        )}
        {/* 📍 沒掛上建案的在售物件（2026-12-27）：照行政區收合，預設不展開 —— 三四百列攤開會把建案清單擠到看不見。
            放在建案清單後面、不受「沒有符合的建案」空狀態影響。 */}
        {looseByDistrict.length > 0 && (
          <section className={styles.sideGroup}>
            <h3 className={styles.sideGroupHead}>
              <span>不在建案清單裡的在售物件</span>
              <em>{looseTotal(looseShown)}</em>
            </h3>
            {looseByDistrict.map((d) => (
              <details key={d.district} className={styles.sideLoose} open={query.trim() !== "" || d.groups.some((g) => g.key === looseKey)}>
                <summary>
                  <span>{d.district}</span>
                  <em>{`${d.n} 間`}</em>
                </summary>
                <ol className={styles.sideRows}>
                  {d.groups.map((g) => (
                    <li key={g.key}>
                      <button
                        type="button"
                        className={g.key === looseKey ? styles.sideRowOn : styles.sideRow}
                        onClick={() => pickLoose(g.key)}
                        aria-pressed={g.key === looseKey}
                      >
                        <span className={styles.sideDot} aria-hidden="true" />
                        <span className={styles.sideText}>
                          <b>{g.items[0].title}</b>
                          <em>
                            {[g.items[0].kind, priceText(g.items[0].price)].filter(Boolean).join("・")}
                            {g.items.length > 1 ? `（這個點共 ${g.items.length} 間）` : ""}
                          </em>
                        </span>
                        <span className={styles.sideMeta} />
                        <span className={styles.sideArrow} aria-hidden="true">→</span>
                      </button>
                    </li>
                  ))}
                </ol>
              </details>
            ))}
          </section>
        )}
      </aside>

      {/* ── 右欄：地圖在上、選中的建案＋在售物件在下 ──
          2026-08-26 曾拍板「地圖左、詳情右、點了才顯示」；2026-09-04 系統擁有者改成
          「地圖與物件資訊顯示可以大一點」的上下堆疊，詳情永遠在地圖正下方 —— 桌機手機都一樣，
          所以文案可以放心寫「下方」。 */}
      <div className={styles.mainCol}>
        <div className={styles.lmWrap}>
          <LeafletMap
            projects={rows}
            area={area}
            selectedId={selectedId}
            onSelect={onSelect}
            /* ★ 徽章：2026-10-20 晚上起代表「這棟有在售物件（官網）」，不再是「我有物件」 */
            mine={invCount}
            /* 📍 沒掛上建案的官網在售物件：橘色小圓點（2026-12-27） */
            solo={solo}
            selectedSoloId={looseKey}
            onSelectSolo={pickLoose}
          />
          <div className={styles.lmBar}>
            <div className={styles.lmLegend}>
              {legendStatuses.map((k) => (
                <span key={k}>
                  <i style={{ background: TONE_SWATCH[k] }} />
                  {STATUS_LABEL[k]}
                </span>
              ))}
              <span>
                {/* 用 b 不用 i —— `.lmLegend i` 是那三個色塊的規則（14x14 圓角方塊），
                    星星套上去會被框成一個方塊 */}
                <b className={styles.lmStarMine} aria-hidden="true">
                  ★
                </b>
                有在售物件
              </span>
              {looseCount > 0 && (
                <span>
                  <b className={styles.lmDotLegend} aria-hidden="true" />
                  不在建案清單裡的在售物件
                </span>
              )}
              {/* 商圈色塊。**只標名稱、不標戶數**（2026-08-26 系統擁有者指定） */}
              {ZONES.map((z) => (
                <span key={z.id}>
                  <i className={styles.lmZoneChip} style={{ background: z.color }} />
                  {z.name}
                </span>
              ))}
            </div>
            <p className={styles.lmNote}>
              {/* 不要寫「資訊會出現在下方／右邊」—— 桌機在右、手機在下，
                  寫死方位一定有一半的人被誤導 */}
              {rows.length === 0
                ? // 選到還沒有建案的商圈時，講清楚是「這一區還沒有」，
                  // 不要讓畫面看起來像壞掉。地圖色塊仍然在，客戶還是看得到位置。
                  "這一區目前沒有我在追蹤的建案。地圖上的色塊還在，可以先看看位置；" +
                  "想找這一帶的房子直接跟我說，我手上不一定有掛在網站上。"
                : `地圖上有 ${rows.length} 個建案，有 ★ 的目前有在售物件。點大樓圖示看那個建案的在售物件（資料來自太平洋房屋官網），有社區銷售報告書的建案點案名直接開；` +
                  "縮小到看整個生活圈時，建案會收成一顆藍色膠囊，點它就展開。" +
                  (looseCount > 0 ? `橘色小圓點是不在建案清單裡的在售物件（透天、土地、其他社區，共 ${looseCount} 間），位置照太平洋房屋官網標示，點了一樣看得到。` : "")}
            </p>
            {/* ⚠️ 這行不可以拿掉。商圈沒有官方界線，不講清楚就等於對外發表
                沒查證過的界線 —— 這個專案 8/21 已經因為同樣的事把土地分區那層
                整個下架過一次。

                ⚠️ 2026-08-27 後半句改過：色塊**不再是「照地標圈出來的」**，
                五塊全部是系統擁有者本人用 /map?zones=1 點的（見 port-zones.ts 檔頭）。
                原本那句還在講沙鹿車站、靜宜大學那串地標，已經與事實不符。
                「非官方界線／沒有法定分區」這半句是事實也是重點，不要動。 */}
            <p className={styles.lmZoneNote}>
              色塊為<b>商圈範圍示意</b>，非官方界線 —— 商圈本來就沒有法定分區，
              這裡是依在地實務認知標示的概略範圍，僅供辨位參考。
            </p>
          </div>
        </div>

        {/* ── 選中的建案（桌機在右欄、手機在地圖下方）── */}
        <section ref={detailRef} className={styles.detailPane} aria-live="polite">
          {selected ? (
            <>
              <header className={styles.detailHead}>
                <div>
                  <h3 className={styles.detailTitle}>
                    {/* 📄 有已發佈的社區銷售報告書 → 案名就是連結，直接開（2026-10-02 系統擁有者拍板）。
                        開新分頁 —— 這頁載入很重（Leaflet＋七百多案），同分頁跳走再回來，選中的建案與捲動位置都會掉。
                        沒有報告書的建案案名是純文字，不給一顆點了會 404 的連結。 */}
                    {hasReport.has(selected.id) ? (
                      <Link
                        className={styles.detailTitleLink}
                        href={`/map/report/${selected.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`開 ${selected.name} 的社區銷售報告書`}
                      >
                        {selected.name}
                        <em className={styles.detailTitleHint}>📄 社區銷售報告書 →</em>
                      </Link>
                    ) : (
                      selected.name
                    )}
                    <span className={BADGE_CLASS[selected.status]}>{STATUS_LABEL[selected.status]}</span>
                  </h3>
                  {selected.alias && <p className={styles.detailAlias}>{`又稱 ${selected.alias}`}</p>}
                </div>
                <div className={styles.detailHeadBtns}>
                  {/* ❤️ 收藏這個建案（2026-10-02）。存客戶瀏覽器，收藏頁在 /favorites */}
                  <FavButton
                    kind="project"
                    id={selected.id}
                    title={selected.name}
                    sub={`${selected.builder}・${AREA_LABEL[selected.area]}`}
                  />
                  <button type="button" className={styles.detailClose} onClick={() => setSelectedId(null)}>
                    關閉 ✕
                  </button>
                </div>
              </header>

              {/* 🔴 這裡原本有一段 <dl>（建設公司／位置／完工／屋齡／戶數／周邊機能／資料出處），
                  2026-10-02 系統擁有者拍板整段拿掉：建案的介紹日後都做成「社區銷售報告書」，
                  點上面的案名直接開。不要加回來。 */}

              {/* 🏢 這個建案目前的在售物件 —— 2026-10-20 晚上起只有這一段（太平洋官網同步表）。
                  他在後台 key 的 map_listing 卡片依他指示整段拿掉；那邊點過的建案歸屬只拿來當對照依據（overrides）。 */}
              {(inventory[selected.id]?.length ?? 0) > 0 ? (
                <div className={styles.mineBlock}>
                  {(inventory[selected.id]?.length ?? 0) >= COMPARE_MIN && (
                    <p className={styles.cmpHelp}>
                      {`想把幾戶放在一起看？按「＋ 比較」勾起來（最多 ${COMPARE_MAX} 件，可跨建案），再按畫面底下的「開始比較」。`}
                    </p>
                  )}
                  <ProjectInventory projectName={selected.name} items={inventory[selected.id] ?? []} divider={false} compare={compare} />
                </div>
              ) : (
                <div className={styles.noMine}>
                  <p>
                    {`太平洋房屋官網目前沒有 ${selected.name} 在售中的物件。這一區釋出速度很快，`}
                    想找這個建案可以先跟我說，有案子我第一時間通知你。
                  </p>
                  <Link className={styles.cta} href="/card/booking">
                    {`想找 ${selected.name}？預約諮詢`}
                  </Link>
                </div>
              )}
            </>
          ) : selectedLoose ? (
            <>
              <header className={styles.detailHead}>
                <div>
                  <h3 className={styles.detailTitle}>
                    {selectedLoose.items.length > 1 ? `${selectedLoose.district}・這個位置的 ${selectedLoose.items.length} 間在售物件` : selectedLoose.items[0].title}
                  </h3>
                  <p className={styles.detailAlias}>
                    {`${selectedLoose.district}｜不在我的建案清單裡，位置照太平洋房屋官網標示（概略位置，實際以現場為準）`}
                  </p>
                </div>
                <div className={styles.detailHeadBtns}>
                  <button type="button" className={styles.detailClose} onClick={() => setLooseKey(null)}>
                    關閉 ✕
                  </button>
                </div>
              </header>
              <div className={styles.mineBlock}>
                <ProjectInventory projectName={selectedLoose.district} items={selectedLoose.items} divider={false} compare={compare} />
              </div>
            </>
          ) : (
            <p className={styles.detailEmpty}>
              點清單裡的建案、或地圖上的大樓圖示，這裡就會顯示那個建案目前在售的物件（資料來自太平洋房屋官網，每 30 分鐘更新）；有社區銷售報告書的建案，點案名直接開。
            </p>
          )}
        </section>
      </div>

      {/* 🔀 浮在畫面底下的比較列（position: fixed，放哪裡都一樣；勾了才出現） */}
      <CompareBar
        items={compareItems}
        href={compareHref(compareItems.map((x) => x.id))}
        onRemove={compare.remove}
        onClear={compare.clear}
      />
    </div>
  );
}
