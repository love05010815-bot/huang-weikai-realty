/**
 * npm run check:yield —— 套房投報率試算的算法（src/lib/suite-yield.ts）。
 */
import assert from "node:assert/strict";
import {
  calcYield,
  cloneSheet,
  emptySheet,
  fmtInt,
  fmtPct,
  fmtWan,
  fmtYuanAsWan,
  parseAmount,
  reviveStore,
  rocDate,
} from "../src/lib/suite-yield.ts";

let n = 0;
const t = (name, fn) => {
  fn();
  n += 1;
  console.log(`  ✓ ${name}`);
};
const rooms = (...rents) => rents.map((rent, i) => ({ id: `r${i}`, name: `套房 ${i + 1}`, rent, note: "" }));

t("投報率＝月租合計 × 12 ÷ 開價（8 間 × 8,500、開價 1,980 萬 → 4.12%）", () => {
  const r = calcYield({ rooms: rooms(...Array(8).fill("8500")), price: "1980" });
  assert.equal(r.monthly, 68000);
  assert.equal(r.annual, 816000);
  assert.equal(r.priceWan, 1980);
  assert.equal(fmtPct(r.yieldPct), "4.12");
  assert.equal(r.roomCount, 8);
  assert.equal(r.rentedCount, 8);
});

t("每間租金不同照實加總（7000＋7500＋8000＋12000、開價 1,288 萬 → 3.21%）", () => {
  const r = calcYield({ rooms: rooms("7000", "7500", "8000", "12000"), price: "1288" });
  assert.equal(r.monthly, 34500);
  assert.equal(fmtPct(r.yieldPct), "3.21");
});

t("空房（租金空白）算 0、仍算一間", () => {
  const r = calcYield({ rooms: rooms("8000", "", "8000"), price: "1000" });
  assert.equal(r.monthly, 16000);
  assert.equal(r.roomCount, 3);
  assert.equal(r.rentedCount, 2);
  assert.deepEqual(r.badRentIds, []);
});

t("金額吃千分位、全形數字、尾巴的元／萬", () => {
  assert.equal(parseAmount("8,500").value, 8500);
  assert.equal(parseAmount("８５００").value, 8500);
  assert.equal(parseAmount(" 8500 元").value, 8500);
  assert.equal(parseAmount("1,980萬").value, 1980);
  assert.equal(parseAmount("1688.5").value, 1688.5);
  assert.deepEqual(parseAmount("  "), { value: 0, blank: true });
});

t("看不懂的金額不猜：那一間當 0、回報是哪一間", () => {
  const r = calcYield({ rooms: rooms("8000", "八千", "約9000", "-500"), price: "1000" });
  assert.equal(r.monthly, 8000);
  assert.deepEqual(r.badRentIds, ["r1", "r2", "r3"]);
});

t("開價沒填／0／看不懂 → 投報率 null，不是 0 也不是 Infinity", () => {
  for (const price of ["", "0", "兩千萬"]) {
    const r = calcYield({ rooms: rooms("8000"), price });
    assert.equal(r.yieldPct, null, price);
    assert.equal(r.priceWan, null, price);
  }
  assert.equal(calcYield({ rooms: rooms("8000"), price: "" }).badPrice, false);
  assert.equal(calcYield({ rooms: rooms("8000"), price: "兩千萬" }).badPrice, true);
});

t("沒有租金 → 投報率 null（不印 0.00%）", () => {
  assert.equal(calcYield({ rooms: rooms("", ""), price: "1980" }).yieldPct, null);
  assert.equal(calcYield({ rooms: [], price: "1980" }).yieldPct, null);
});

t("數字格式", () => {
  assert.equal(fmtInt(816000), "816,000");
  assert.equal(fmtWan(1980), "1,980");
  assert.equal(fmtWan(1688.5), "1,688.5");
  assert.equal(fmtYuanAsWan(816000), "81.6");
  assert.equal(fmtPct(5), "5.00");
  assert.equal(rocDate(new Date(2026, 11, 8)), "115 年 12 月 8 日");
});

t("新的一張：5 間空白、日期是今天（民國）", () => {
  const s = emptySheet(new Date(2026, 11, 8));
  assert.equal(s.rooms.length, 5);
  assert.ok(s.rooms.every((r) => r.rent === ""));
  assert.equal(s.date, "115 年 12 月 8 日");
  assert.equal(new Set(s.rooms.map((r) => r.id)).size, 5);
});

t("複製：新 id、房間 id 也換新、內容一樣", () => {
  const a = { ...emptySheet(), name: "大智路透天", price: "1980" };
  a.rooms[0].rent = "8500";
  const b = cloneSheet(a);
  assert.notEqual(b.id, a.id);
  assert.equal(b.name, "大智路透天（複製）");
  assert.equal(b.rooms[0].rent, "8500");
  assert.notEqual(b.rooms[0].id, a.rooms[0].id);
  b.rooms[0].rent = "9000";
  assert.equal(a.rooms[0].rent, "8500");
});

t("localStorage 讀回壞資料不會炸：補成一張空白的", () => {
  for (const raw of [null, "x", 42, {}, { sheets: "no" }, { sheets: [null, 3] }]) {
    const st = reviveStore(raw);
    assert.equal(st.sheets.length, 1);
    assert.equal(st.currentId, st.sheets[0].id);
  }
});

t("讀回：欄位缺的補空字串、currentId 不存在就指到第一張、重複 id 會換掉", () => {
  const st = reviveStore({
    currentId: "gone",
    sheets: [
      { id: "a", name: "A 棟", price: 1980, rooms: [{ id: "r", name: "1F", rent: "8000" }, "bad"] },
      { id: "a", name: "B 棟", rooms: "no" },
    ],
  });
  assert.equal(st.sheets.length, 2);
  assert.equal(st.currentId, "a");
  assert.equal(st.sheets[0].price, "");
  assert.deepEqual(st.sheets[0].rooms, [{ id: "r", name: "1F", rent: "8000", note: "" }]);
  assert.notEqual(st.sheets[1].id, "a");
  assert.deepEqual(st.sheets[1].rooms, []);
});

console.log(`\ncheck:yield 全部通過（${n} 項）`);
