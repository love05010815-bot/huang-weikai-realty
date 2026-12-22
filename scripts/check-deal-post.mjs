/**
 * npm run check:deal-post —— 成交文的規則（src/lib/deal-post.ts）。
 */
import assert from "node:assert/strict";
import {
  buildPrompt, communityWarning, coverSource, currentMonth, fitFont, missingForPoster, missingForPrompt,
  monthLabel, monthShort, normalizeArea, parseMonth, posterFileName, posterText,
  DEFAULT_INPUT, HEADLINES, MIN_STORY,
} from "../src/lib/deal-post.ts";

let n = 0;
const t = (name, fn) => {
  fn();
  n += 1;
  console.log(`  ✓ ${name}`);
};

// 假資料：不是任何真實的人或案子。
const owner = { name: "王小明", alias: "小明", title: "測試房屋 店長", company: "測試房屋", phone: "0900-000-000", lineId: "@test" };
const story = "屋主是老客戶介紹的，一開始開價偏高，後來一起看了行情調整價格，三週就成交了。";
const base = { ...DEFAULT_INPUT, area: "梧棲", community: "幸福大樓", month: "2026-12", story };

t("成交年月：民國／西元、短版補零", () => {
  assert.equal(monthLabel("2026-12", "roc"), "115 年 12 月");
  assert.equal(monthLabel("2026-03", "ad"), "2026 年 3 月");
  assert.equal(monthShort("2026-03", "roc"), "115.03");
  assert.equal(monthShort("2026-03", "ad"), "2026.03");
});

t("年月格式不對 → null／空字串，不會印出 NaN", () => {
  assert.equal(parseMonth(""), null);
  assert.equal(parseMonth("2026-13"), null);
  assert.equal(parseMonth("115-12"), null);
  assert.equal(monthLabel("abc", "roc"), "");
  assert.equal(monthShort("", "ad"), "");
});

t("currentMonth 補零", () => {
  assert.equal(currentMonth(new Date(2026, 0, 5)), "2026-01");
  assert.equal(currentMonth(new Date(2026, 11, 21)), "2026-12");
});

t("行政區統一帶「區」，已經有的不重複加", () => {
  assert.equal(normalizeArea("梧棲"), "梧棲區");
  assert.equal(normalizeArea(" 梧棲區 "), "梧棲區");
  assert.equal(normalizeArea("台中市清水區"), "清水區");
  assert.equal(normalizeArea("埔里鎮"), "埔里鎮");
  assert.equal(normalizeArea("  "), "");
});

t("海報的字：有社區名 → 社區當主、區域當副", () => {
  const p = posterText(base, "賀成交", "");
  assert.equal(p.place, "幸福大樓");
  assert.equal(p.placeSub, "梧棲區");
  assert.equal(p.date, "115 年 12 月");
  assert.equal(p.dateShort, "115.12");
  assert.equal(p.signature, "");
});

t("海報的字：沒社區名 → 區域當主、副標空著（不會重複印兩次區域）", () => {
  const p = posterText({ ...base, community: "  " }, "賀成交", "");
  assert.equal(p.place, "梧棲區");
  assert.equal(p.placeSub, "");
});

t("大字空白 → 退回第一個預設；署名照傳進來的印", () => {
  const p = posterText(base, "  ", " 測試房屋　王小明 ");
  assert.equal(p.headline, HEADLINES[0]);
  assert.equal(p.signature, "測試房屋　王小明");
});

t("社區名混進樓層／門牌會提醒，正常社區名不會", () => {
  assert.ok(communityWarning("幸福大樓 12樓"));
  assert.ok(communityWarning("幸福大樓十二樓"));
  assert.ok(communityWarning("中山路100號"));
  assert.ok(communityWarning("中山路二段"));
  assert.equal(communityWarning("幸福大樓"), null);
  assert.equal(communityWarning("大道至尊"), null);
  assert.equal(communityWarning("101景觀家"), null);
  assert.equal(communityWarning(""), null);
});

t("缺什麼就說缺什麼：海報", () => {
  assert.deepEqual(missingForPoster(base, true), []);
  assert.deepEqual(missingForPoster(base, false), ["合照"]);
  assert.deepEqual(missingForPoster({ ...base, area: "", month: "" }, false), ["區域", "成交年月", "合照"]);
  // 社區名不是必填
  assert.deepEqual(missingForPoster({ ...base, community: "" }, true), []);
});

t("缺什麼就說缺什麼：文案（敘述太短不給複製）", () => {
  assert.deepEqual(missingForPrompt(base), []);
  const m = missingForPrompt({ ...base, story: "成交了" });
  assert.equal(m.length, 1);
  assert.ok(m[0].includes(String(MIN_STORY)));
});

t("指令：帶入地點、年月、敘述與語氣", () => {
  const p = buildPrompt(base, owner);
  assert.ok(p.includes("台中市梧棲區「幸福大樓」"));
  assert.ok(p.includes("115 年 12 月"));
  assert.ok(p.includes(story));
  assert.ok(p.includes("溫馨感謝"));
  assert.ok(buildPrompt({ ...base, tone: "pro" }, owner).includes("專業穩重"));
  assert.ok(p.includes("#梧棲區房屋") && p.includes("#幸福大樓") && p.includes("#測試房屋"));
});

t("指令：沒社區名不會出現空的引號或空的 hashtag", () => {
  const p = buildPrompt({ ...base, community: "" }, owner);
  assert.ok(p.includes("地點：台中市梧棲區\n"));
  assert.ok(!p.includes("「」"));
  assert.ok(!/#(\s|$)/m.test(p));
});

t("指令：禁止事項一條都不能少（門牌樓層／客戶姓名／金額／誇大／頭銜）", () => {
  const p = buildPrompt(base, owner);
  for (const must of ["門牌", "樓層", "客戶的姓名", "成交價", "保證", "全台第一", "不可以編出", "頭銜"]) {
    assert.ok(p.includes(must), `少了：${must}`);
  }
});

t("指令：emoji 是「一定要」不是「可以」，兩個版本都有下限", () => {
  const p = buildPrompt(base, owner);
  assert.ok(p.includes("一定要用 emoji"));
  assert.ok(p.includes("每一段的開頭都要有一個 emoji"));
  assert.ok(p.includes("8 到 14 個") && p.includes("5 到 8 個"));
  assert.ok(!p.includes("可以放一個 emoji"));
});

t("指令：聯絡方式勾了才有電話與 LINE", () => {
  const on = buildPrompt({ ...base, withContact: true }, owner);
  assert.ok(on.includes("0900-000-000") && on.includes("@test"));
  const off = buildPrompt({ ...base, withContact: false }, owner);
  assert.ok(!off.includes("0900-000-000") && !off.includes("@test"));
});

t("照片取景：橫照片放進正方形 → 裁左右、高度全用", () => {
  const r = coverSource(4000, 3000, 1080, 1080);
  assert.equal(r.h, 3000);
  assert.equal(r.w, 3000);
  assert.equal(r.x, 500);
  assert.equal(r.y, 0);
});

t("照片取景：取景位置 0／1 貼邊，超出範圍會被夾住，永遠不會取到圖外", () => {
  assert.equal(coverSource(4000, 3000, 1080, 1080, 1, 0, 0.5).x, 0);
  assert.equal(coverSource(4000, 3000, 1080, 1080, 1, 1, 0.5).x, 1000);
  assert.equal(coverSource(4000, 3000, 1080, 1080, 1, 5, 0.5).x, 1000);
  for (const [z, fx, fy] of [[1, 0, 0], [2, 1, 1], [3, 0.3, 0.9], [0.2, 0.5, 0.5]]) {
    const r = coverSource(3000, 4000, 860, 520, z, fx, fy);
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 3000.001 && r.y + r.h <= 4000.001, JSON.stringify(r));
    // 長寬比跟框一樣，照片才不會被壓扁
    assert.ok(Math.abs(r.w / r.h - 860 / 520) < 1e-9);
  }
});

t("照片取景：放大 2 倍 → 取的範圍剩一半；壞尺寸不會除以零", () => {
  assert.equal(coverSource(4000, 3000, 1080, 1080, 2).w, 1500);
  assert.deepEqual(coverSource(0, 0, 1080, 1080), { x: 0, y: 0, w: 0, h: 0 });
});

t("字太長會縮，但不會小於下限", () => {
  const measure = (text) => (size) => text.length * size;
  assert.equal(fitFont(measure("賀成交"), 860, 190, 110), 190);
  const long = fitFont(measure("恭喜成交囉"), 860, 190, 110);
  assert.ok(long < 190 && long * 5 <= 860);
  assert.equal(fitFont(measure("很長很長很長很長的社區名字"), 300, 68, 34), 34);
});

t("下載檔名：沒有空格與不能當檔名的字元，沒社區名不會出現連續底線", () => {
  assert.equal(posterFileName(base), "成交海報_梧棲區_幸福大樓_115.12.jpg");
  assert.equal(posterFileName({ ...base, community: "" }), "成交海報_梧棲區_115.12.jpg");
  assert.equal(posterFileName({ ...base, community: "幸福/大樓 A" }), "成交海報_梧棲區_幸福_大樓_A_115.12.jpg");
});

console.log(`\n成交文：${n} 項全過`);
