/**
 * 🏅 實績數字（2026-12-01）
 *
 * - <TrackRecordStrip>：首頁 hero 最底下那一排（年資／累計成交／千萬經紀人／單年最高）
 * - <TrackRecordYears>：/about「我的戰績」底下的歷年成交件數長條
 *
 * 兩個都是 server component、純渲染：資料由頁面查好傳進來（lib/track-record.ts）。
 * 每個數字旁邊都印它涵蓋的期間 —— 沒有口徑的數字不放。
 * 樣式在 home.module.css 的「實績數字」那段（兩頁都用那份 CSS）。
 */
import { CAREER_YEARS, YEARS } from "@/config/profile";
import { trackPeriodText, trackTiles, trackYearNote, type TrackRecord } from "@/lib/track-record-text";
import styles from "../home.module.css";

export function TrackRecordStrip({ record }: { record: TrackRecord | null }) {
  const tiles = trackTiles(record, CAREER_YEARS, YEARS);
  return (
    <div className={styles.trackStrip} aria-label="實績數字">
      <ul className={styles.trackGrid}>
        {tiles.map((t) => (
          <li key={t.label} className={styles.trackTile}>
            <div className={styles.trackNum}>
              {t.num}
              <small>{t.unit}</small>
            </div>
            <div className={styles.trackLabel}>{t.label}</div>
            <div className={styles.trackNote}>{t.note}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TrackRecordYears({ record }: { record: TrackRecord | null }) {
  if (!record) return null;
  const max = Math.max(...record.years.map((y) => y.count));
  // 新到舊：最近的一年在最上面
  const rows = [...record.years].reverse();
  return (
    <div className={styles.trackYears}>
      <h3 className={styles.trackYearsTitle}>
        歷年成交 <strong>{record.total.toLocaleString("en-US")}</strong> 件
      </h3>
      <p className={styles.trackYearsPeriod}>{trackPeriodText(record)}</p>
      <ul className={styles.trackBars}>
        {rows.map((y) => {
          const note = trackYearNote(y);
          return (
            <li key={y.roc} className={styles.trackBarRow}>
              <span className={styles.trackBarYear}>
                {y.roc} 年{note ? <small>{note}</small> : null}
              </span>
              <span className={styles.trackBarTrack} aria-hidden="true">
                <span className={styles.trackBarFill} style={{ width: `${Math.max(4, Math.round((y.count / max) * 100))}%` }} />
              </span>
              <span className={styles.trackBarCount}>{y.count} 件</span>
            </li>
          );
        })}
      </ul>
      <p className={styles.trackYearsNote}>件數是我本人經手成交的案件數，每成交一件記一筆；只列件數，不列客戶與金額。</p>
    </div>
  );
}
