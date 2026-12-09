/**
 * npm run check:yield —— 套房投報率試算的算法（src/lib/suite-yield.ts）。
 */
import assert from "node:assert/strict";
import {
  calcYield,
  cloneSheet,
  emptySheet,
  expenseAnnualOf,
  expenseBreakdown,
  listedRooms,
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

t("淨投報率＝（年租金 − 每年雜支）÷ 開價；每月的雜支 × 12", () => {
  const expenses = [
    { id: "e1", name: "公共電費", amount: "1,200", per: "month" },
    { id: "e2", name: "稅", amount: "18000", per: "year" },
  ];
  const r = calcYield({ rooms: rooms(...Array(8).fill("8500")), price: "1980", expenses });
  assert.equal(r.expenseAnnual, 32400);
  assert.equal(r.expenseCount, 2);
  assert.equal(r.netAnnual, 783600);
  assert.equal(fmtPct(r.yieldPct), "4.12");
  assert.equal(fmtPct(r.netYieldPct), "3.96");
  assert.equal(expenseAnnualOf(expenses[0], 8), 14400);
});

t("沒列任何雜支金額 → 淨投報率 null（不印成跟投報率一樣的數字）", () => {
  assert.equal(calcYield({ rooms: rooms("8000"), price: "1000" }).netYieldPct, null);
  assert.equal(calcYield({ rooms: rooms("8000"), price: "1000", expenses: [] }).netYieldPct, null);
  const r = calcYield({ rooms: rooms("8000"), price: "1000", expenses: [{ id: "e", name: "網路", amount: "", per: "month" }] });
  assert.equal(r.netYieldPct, null);
  assert.equal(r.expenseCount, 0);
});

t("雜支金額看不懂不猜：當 0、回報是哪一項；雜支比租金多 → 淨投報率是負的照實印", () => {
  const r = calcYield({
    rooms: rooms("1000"),
    price: "1000",
    expenses: [
      { id: "a", name: "x", amount: "一千", per: "month" },
      { id: "b", name: "y", amount: "2000", per: "month" },
    ],
  });
  assert.deepEqual(r.badExpenseIds, ["a"]);
  assert.equal(r.expenseAnnual, 24000);
  assert.equal(fmtPct(r.netYieldPct), "-0.12");
});

t("舊資料沒有 expenses 欄位 → 補成空陣列；per 不認得的當每月；複製會換新 id", () => {
  const st = reviveStore({ sheets: [{ id: "a", rooms: [] }, { id: "b", rooms: [], expenses: [{ name: "電", amount: "100", per: "week" }, 5] }] });
  assert.deepEqual(st.sheets[0].expenses, []);
  assert.equal(st.sheets[1].expenses.length, 1);
  assert.equal(st.sheets[1].expenses[0].per, "month");
  const c = cloneSheet(st.sheets[1]);
  assert.notEqual(c.expenses[0].id, st.sheets[1].expenses[0].id);
  assert.deepEqual(emptySheet().expenses, []);
});

t("雜支「每間」＝金額 × 表上列的間數 × 12（含空房、不含整列空白的）", () => {
  const rs = [...rooms("8000", "", "8000"), { id: "x", name: " ", rent: "", note: "" }];
  assert.equal(listedRooms(rs).length, 3);
  const r = calcYield({ rooms: rs, price: "1000", expenses: [{ id: "e", name: "網路", amount: "200", per: "room" }] });
  assert.equal(r.roomCount, 3);
  assert.equal(r.expenseAnnual, 7200);
  assert.equal(expenseAnnualOf({ amount: "200", per: "room" }, 9), 21600);
  assert.equal(expenseAnnualOf({ amount: "200", per: "room" }, 0), 0);
  assert.equal(reviveStore({ sheets: [{ id: "a", rooms: [], expenses: [{ amount: "1", per: "room" }] }] }).sheets[0].expenses[0].per, "room");
});

t("紙上三格：每間／每月／每年互相換算（9 間）", () => {
  assert.deepEqual(expenseBreakdown({ amount: "200", per: "room" }, 9), { perRoom: 200, monthly: 1800, annual: 21600 });
  assert.deepEqual(expenseBreakdown({ amount: "1,800", per: "month" }, 9), { perRoom: 200, monthly: 1800, annual: 21600 });
  assert.deepEqual(expenseBreakdown({ amount: "18000", per: "year" }, 9), { perRoom: 18000 / 12 / 9, monthly: 1500, annual: 18000 });
  assert.equal(fmtInt(expenseBreakdown({ amount: "18000", per: "year" }, 9).perRoom), "167");
  assert.equal(expenseBreakdown({ amount: "1200", per: "month" }, 0).perRoom, null);
  assert.equal(expenseBreakdown({ amount: "", per: "month" }, 9), null);
  assert.equal(expenseBreakdown({ amount: "一千", per: "month" }, 9), null);
});

t("照片：舊資料沒有 photos → 空陣列；沒 id 的丟掉、最多 6 張；複製換新 id、順序與說明不變", () => {
  const many = Array.from({ length: 9 }, (_, i) => ({ id: `p${i}`, caption: `第 ${i + 1} 張` }));
  const st = reviveStore({ sheets: [{ id: "a", rooms: [] }, { id: "b", rooms: [], photos: [{ caption: "沒 id" }, 7, ...many] }] });
  assert.deepEqual(st.sheets[0].photos, []);
  assert.equal(st.sheets[1].photos.length, 6);
  assert.deepEqual(st.sheets[1].photos[0], { id: "p0", caption: "第 1 張" });
  assert.deepEqual(emptySheet().photos, []);
  const c = cloneSheet(st.sheets[1]);
  assert.equal(c.photos.length, 6);
  assert.deepEqual(c.photos.map((p) => p.caption), st.sheets[1].photos.map((p) => p.caption));
  assert.ok(c.photos.every((p, i) => p.id !== st.sheets[1].photos[i].id));
});

console.log(`\ncheck:yield 全部通過（${n} 項）`);
