/**
 * 對外的實績數字（src/lib/track-record-text.ts）—— 純函式、不進資料庫。
 * 用法：node --experimental-strip-types scripts/check-track-record.mjs
 * 數字全是編的（真的件數只在資料庫）。
 */
import { register } from "node:module";
register("./alias-hooks.mjs", import.meta.url);
const T = await import("../src/lib/track-record-text.ts");
const D = await import("../src/lib/deals-text.ts");

let pass = true;
const ok = (cond, label, got = "", want = "") => {
  if (!cond) pass = false;
  console.log(`${cond ? "  ✅" : "  ❌"} ${String(label).padEnd(40)} ${String(got).slice(0, 70)}${cond ? "" : "  應為 " + want}`);
};
const eq = (label, got, want) => ok(JSON.stringify(got) === JSON.stringify(want), label, JSON.stringify(got), JSON.stringify(want));

const legacy = [
  { ym: "2020-10", count: 2 }, { ym: "2020-12", count: 1 },
  { ym: "2021-03", count: 5 }, { ym: "2021-09", count: 4 },
  { ym: "2022-01", count: 7 }, { ym: "2022-06", count: 0 },
  { ym: "2026-02", count: 3 }, // 今年也有歷年件數：跟建檔的比大小、不相加
  { ym: "bad", count: 9 }, { ym: "2031-01", count: 9 },
];
const days = ["2026-01-04", "2026-02-10", "2026-02-11", "2026-09-30", "2022-01-15", "2027-01-01", "亂打"];
const today = "2026-12-01";
const r = T.buildTrackRecord(days, legacy, today);

console.log("A. 合併規則");
eq("每年件數", r.years.map((y) => [y.roc, y.count]), [[109, 3], [110, 9], [111, 7], [115, 5]]);
eq("累計", r.total, 24);
eq("起訖年月", [r.since, r.until], [{ roc: 109, month: 10 }, { roc: 115, month: 9 }]);
eq("第一年標幾月起", r.years[0].fromMonth, 10);
eq("今年標到最後一筆成交那個月", r.years.at(-1).untilMonth, 9);
eq("整年不標", [r.years[1].fromMonth, r.years[1].untilMonth], [null, null]);
eq("單年最高只看整年", [r.best.roc, r.best.count], [110, 9]);
const rows = days.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today).map((day) => ({ day, method: "dev", priceWan: null, feeWan: null, perfWan: null }));
const admin = D.sumByYear(rows, today, legacy.filter((l) => /^\d{4}-\d{2}$/.test(l.ym) && l.ym <= "2026-12")).reduce((s, y) => s + y.count, 0);
eq("跟後台統計分頁的合計一樣", r.total, admin);

console.log("B. 邊界");
eq("沒資料回 null", T.buildTrackRecord([], [], today), null);
eq("今天格式不對回 null", T.buildTrackRecord(days, legacy, ""), null);
const dec = T.buildTrackRecord(["2026-12-05"], [], "2026-12-20");
eq("12 月就是整年、不標", dec.years[0].untilMonth, null);
const one = T.buildTrackRecord(["2026-03-05"], [], "2026-06-20");
eq("只有不完整的一年就沒有單年最高", one.best, null);
eq("同一年又是第一年又是今年", T.trackYearNote(one.years[0]), "3～3 月");

console.log("C. 文字");
eq("期間", T.trackPeriodText(r), "民國 109 年 10 月～115 年 9 月");
eq("年份小註", r.years.map(T.trackYearNote), ["10 月起", "", "", "至 9 月"]);
const tiles = T.trackTiles(r, 15, ["112", "113", "114"]);
eq("四格的順序", tiles.map((t) => t.label), ["不動產經驗", "累計成交", "連續千萬經紀人", "單年最高成交"]);
ok(tiles.every((t) => t.note.length > 0), "每一格都有口徑");
eq("數字是數字（跳數字動畫要用）", tiles.map((t) => t.value), [15, 24, 3, 9]);
eq("讀不到資料庫只剩兩格", T.trackTiles(null, 15, ["112", "113", "114"]).map((t) => t.label), ["不動產經驗", "連續千萬經紀人"]);
const all = JSON.stringify(tiles);
ok(!/第一|最強|唯一|No\.?1/i.test(all), "沒有絕對用語");

console.log(pass ? "\n全部通過 ✅" : "\n有項目沒過 ❌");
process.exit(pass ? 0 : 1);
