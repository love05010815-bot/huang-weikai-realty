/**
 * 🏅 實績數字（2026-12-01）
 *
 * - <TrackRecordStrip>：首頁 hero 最底下那一塊（年資／累計成交／千萬經紀人／單年最高）
 * - <TrackRecordYears>：/about「我的戰績」底下的歷年成交件數長條
 *
 * 兩個都是 server component、純渲染：資料由頁面查好傳進來（lib/track-record.ts）。
 * 每個數字旁邊都印它涵蓋的期間 —— 沒有口徑的數字不放。
 * 樣式在 home.module.css 的「實績數字」那段（兩頁都用那份 CSS）。
 *
 * 2026-12-02 系統擁有者看過第一版（白底四張卡）：「版面設計過於單調古板，可以活潑帶點圖案或是質感設計」
 * → 改成深藍綠底的一整塊：底部一排城市剪影、右上蜜桃色光暈、每格一顆蜜桃色圖示章、數字捲進畫面時從 0 跳上來。
 *   顏色都是站上既有的（頁尾深藍綠 --footer／--contact、蜜桃 --accent），不引進新色。
 */
import type { ReactNode } from "react";
import Link from "next/link";
import { CAREER_YEARS, YEARS } from "@/config/profile";
import { trackPeriodText, trackTiles, trackYearNote, type TrackRecord, type TrackTile, type TrackTileKey } from "@/lib/track-record-text";
import CountUp from "./CountUp";
import SpotlightList from "./SpotlightList";
import styles from "../home.module.css";

/** 每格的圖示（線條圖，顏色跟著 currentColor）。裝飾用，語意已經在文字裡。 */
const ICONS: Record<TrackTileKey, ReactNode> = {
  // 年資：日曆
  career: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4M8.5 14.5l2.3 2.3 4.7-4.6" />
    </>
  ),
  // 累計成交：房子＋鑰匙孔
  total: (
    <>
      <path d="M3 11.2 12 4l9 7.2" />
      <path d="M5.5 9.6V20h13V9.6" />
      <circle cx="12" cy="13.2" r="1.7" />
      <path d="M12 14.9V17.5" />
    </>
  ),
  // 千萬經紀人：獎盃
  award: (
    <>
      <path d="M7.5 4h9v5a4.5 4.5 0 0 1-9 0V4Z" />
      <path d="M7.5 5.5H4.5c0 3 1.2 4.6 3.4 4.9M16.5 5.5h3c0 3-1.2 4.6-3.4 4.9" />
      <path d="M12 13.5V17M8.5 20h7M9.5 17h5" />
    </>
  ),
  // 單年最高：往上的折線
  best: (
    <>
      <path d="M3.5 20.5h17" />
      <path d="M4.5 16l4.6-4.8 3.6 3.2 6.3-7.4" />
      <path d="M15 7h4v4" />
    </>
  ),
  // 成交過的社區：兩棟樓
  community: (
    <>
      <path d="M4 20.5V7.5l7-3v16" />
      <path d="M11 10.5h9v10" />
      <path d="M2.5 20.5h19M7 9.5v.01M7 13v.01M7 16.5v.01M14.5 13.5v.01M17 13.5v.01M14.5 17v.01M17 17v.01" />
    </>
  ),
  // 逐筆明細：清單
  detail: (
    <>
      <rect x="4.5" y="3.5" width="15" height="17" rx="2.5" />
      <path d="M8 8.5h8M8 12h8M8 15.5h5" />
    </>
  ),
};

export function Icon({ name }: { name: TrackTileKey }) {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

/** 底部那排城市剪影（大樓＋斜屋頂的透天）。純裝飾。 */
function Skyline({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 1060 90" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 90V60h40V40h30v20h20V25h36v35h24V48l22-16 22 16v12h30V30h28v30h26V10h40v50h30V44h34v16h20V52l26-20 26 20v8h34V20h30v40h24V36h44v24h30V50h28v10h22V28h36v32h30V46l24-18 24 18v14h34V16h32v44h26V40h40v20h30V54h30v6h24V32h34v28h30V90Z" />
    </svg>
  );
}

/**
 * 深藍綠底的那一整塊數字（首頁 hero 底下、/deals 最上面共用）。
 * moreHref 有給就在最底下放一顆「看成交實績」的入口。
 */
export function StatStrip({
  tiles,
  headline,
  label,
  moreHref,
  moreText,
}: {
  tiles: readonly TrackTile[];
  headline: string;
  label: string;
  moreHref?: string;
  moreText?: string;
}) {
  return (
    <div className={styles.trackStrip} aria-label={label}>
      <Skyline className={styles.trackSkyline} />
      <div className={styles.trackHead}>
        {/* 2026-12-02 系統擁有者：「移除用數字說話」——原本標語前面有一顆蜜桃色小標籤，拿掉，只留這一句。 */}
        <p className={styles.trackHeadline}>{headline}</p>
      </div>
      <ul className={styles.trackGrid}>
        {tiles.map((t) => (
          <li key={t.key} className={styles.trackTile}>
            <span className={styles.trackIcon}>
              <Icon name={t.key} />
            </span>
            <div className={styles.trackNum}>
              <CountUp value={t.value} />
              <small>{t.unit}</small>
            </div>
            <div className={styles.trackLabel}>{t.label}</div>
            <div className={styles.trackNote}>{t.note}</div>
          </li>
        ))}
      </ul>
      {moreHref ? (
        <div className={styles.trackMore}>
          <Link href={moreHref} className={styles.trackMoreLink}>
            {moreText} <span aria-hidden="true">→</span>
          </Link>
        </div>
      ) : null}
    </div>
  );
}

/**
 * 每個數字一張獨立的卡片＋光暈邊框（首頁用）。
 *
 * 2026-12-07 系統擁有者：「這邊改為每個數字單獨的卡片」並指定「光暈邊框卡片（Spotlight Card）」動態 ——
 * 原本包住四格的那一整塊深藍綠底拿掉，四格各自成一張深藍綠卡片，直接站在 hero 的淺色底上；
 * 游標靠近時，蜜桃色的光只照亮游標附近那段邊框，卡片裡面也有一層很淡的光暈跟著走（座標由 SpotlightList 寫入）。
 * 卡片本身仍是深藍綠底＋細點底紋＋蜜桃圖示章 —— 12-02 他退過「白底四張卡」說單調古板，所以不做成白卡。
 * /deals 最上面那塊還是 <StatStrip>（整塊的版本），沒有動。
 */
export function StatCards({
  tiles,
  headline,
  label,
  moreHref,
  moreText,
}: {
  tiles: readonly TrackTile[];
  headline: string;
  label: string;
  moreHref?: string;
  moreText?: string;
}) {
  return (
    <div className={styles.trackCardsWrap} aria-label={label}>
      <p className={styles.trackCardsHeadline}>{headline}</p>
      <SpotlightList className={styles.trackCards}>
        {tiles.map((t) => (
          <li key={t.key} className={styles.trackCard}>
            <span className={styles.trackIcon}>
              <Icon name={t.key} />
            </span>
            <div className={styles.trackNum}>
              <CountUp value={t.value} />
              <small>{t.unit}</small>
            </div>
            <div className={styles.trackLabel}>{t.label}</div>
            <div className={styles.trackNote}>{t.note}</div>
          </li>
        ))}
      </SpotlightList>
      {moreHref ? (
        <div className={styles.trackMore}>
          <Link href={moreHref} className={styles.trackMoreLink}>
            {moreText} <span aria-hidden="true">→</span>
          </Link>
        </div>
      ) : null}
    </div>
  );
}

export function TrackRecordStrip({ record }: { record: TrackRecord | null }) {
  return (
    <StatCards
      tiles={trackTiles(record, CAREER_YEARS, YEARS)}
      headline="每一個數字，都是一個家的託付"
      label="實績數字"
      // 成交明細讀不到（record 是 null）就不放入口，免得點進去是空的
      moreHref={record ? "/deals" : undefined}
      moreText="看我成交過哪些社區"
    />
  );
}

export function TrackRecordYears({ record }: { record: TrackRecord | null }) {
  if (!record) return null;
  const max = Math.max(...record.years.map((y) => y.count));
  // 新到舊：最近的一年在最上面
  const rows = [...record.years].reverse();
  return (
    <div className={styles.trackYears}>
      <div className={styles.trackYearsHead}>
        <span className={styles.trackYearsIcon}>
          <Icon name="total" />
        </span>
        <div>
          <h3 className={styles.trackYearsTitle}>
            歷年成交 <strong>{record.total.toLocaleString("en-US")}</strong> 件
          </h3>
          <p className={styles.trackYearsPeriod}>{trackPeriodText(record)}</p>
        </div>
      </div>
      <ul className={styles.trackBars}>
        {rows.map((y, i) => {
          const note = trackYearNote(y);
          const isBest = record.best?.roc === y.roc;
          return (
            <li key={y.roc} className={`${styles.trackBarRow} ${isBest ? styles.trackBarRowBest : ""}`}>
              <span className={styles.trackBarYear}>
                {y.roc} 年{note ? <small>{note}</small> : null}
              </span>
              <span className={styles.trackBarTrack} aria-hidden="true">
                <span
                  className={styles.trackBarFill}
                  style={{ width: `${Math.max(6, Math.round((y.count / max) * 100))}%`, animationDelay: `${i * 90}ms` }}
                />
              </span>
              <span className={styles.trackBarCount}>
                {isBest ? <span className={styles.trackBarCrown}>🏆 最高</span> : null}
                {y.count} 件
              </span>
            </li>
          );
        })}
      </ul>
      <p className={styles.trackYearsNote}>
        件數是我本人經手成交的案件數，每成交一件記一筆；只列件數，不列客戶與金額。
        <br />
        <Link href="/deals" className={styles.trackYearsLink}>
          看我成交過哪些社區 →
        </Link>
      </p>
    </div>
  );
}
