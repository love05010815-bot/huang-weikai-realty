/**
 * /admin/fb「⏰ 排程」規則的回歸測試（src/app/admin/fb/schedule-core.ts）。
 *
 *   node --experimental-strip-types scripts/check-fb-schedule.mjs
 *
 * 測的是他 2026-12-24 選的規則：當天晚開機會補發、過了當天不補（定期的照原節奏往後推、指定的標錯過）、
 * 發完往後推 N 天、同一時間先發排得早的。
 */
const { addDays, clampDays, dueNow, emptySched, hm, nextUp, normalizeSched, plannedOn, rollOver, settle, ymd } = await import("../src/app/admin/fb/schedule-core.ts");

let pass = 0;
const fails = [];
function eq(name, got, want) {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a === b) pass++;
  else fails.push(`✗ ${name}\n   得到 ${a}\n   應為 ${b}`);
}
const titleOf = (id) => "文案" + id;
const rule = (o) => ({ id: "r1", adId: "A", identityId: "I", everyDays: 5, time: "09:00", nextDate: "2026-12-24", enabled: true, ...o });
const once = (o) => ({ id: "o1", adId: "B", identityId: "I", date: "2026-12-24", time: "14:30", status: "wait", ...o });
const st = (o) => ({ ...emptySched(), on: true, ...o });

// 日期工具：本機日期、跨月跨年
eq("ymd 用本機日期", ymd(new Date(2026, 11, 24, 1, 5)), "2026-12-24");
eq("hm 補零", hm(new Date(2026, 11, 24, 1, 5)), "01:05");
eq("addDays 跨年", addDays("2026-12-29", 5), "2027-01-03");
eq("addDays 跨二月", addDays("2027-02-26", 7), "2027-03-05");
eq("clampDays 亂填 → 7", clampDays("abc"), 7);
eq("clampDays 上下限", [clampDays(0), clampDays(999), clampDays("5")], [7, 60, 5]);

// 到期判斷
eq("時間還沒到 → 不發", dueNow(st({ rules: [rule()] }), "2026-12-24", "08:59"), []);
eq("時間剛到 → 發", dueNow(st({ rules: [rule()] }), "2026-12-24", "09:00").map((d) => d.id), ["r1"]);
eq("當天晚開機 → 補發", dueNow(st({ rules: [rule()] }), "2026-12-24", "21:40").map((d) => d.id), ["r1"]);
eq("還沒到那一天 → 不發", dueNow(st({ rules: [rule({ nextDate: "2026-12-25" })] }), "2026-12-24", "23:59"), []);
eq("停用的定期 → 不發", dueNow(st({ rules: [rule({ enabled: false })] }), "2026-12-24", "10:00"), []);
eq("已發過的指定 → 不發", dueNow(st({ onces: [once({ status: "done" })] }), "2026-12-24", "23:00"), []);
eq(
  "同一天多篇：照排定時間先後",
  dueNow(st({ rules: [rule({ time: "15:00" }), rule({ id: "r2", time: "08:00" })], onces: [once()] }), "2026-12-24", "23:00").map((d) => d.id),
  ["r2", "o1", "r1"],
);
eq("同一分鐘：指定的先", dueNow(st({ rules: [rule({ time: "14:30" })], onces: [once()] }), "2026-12-24", "23:00").map((d) => d.id), ["o1", "r1"]);

// 換日：過了當天不補
{
  const s = rollOver(st({ rules: [rule({ nextDate: "2026-12-20" })], onces: [once({ date: "2026-12-23" })] }), "2026-12-24", titleOf, 1);
  eq("定期錯過：照原節奏推到今天以後（12/20 → 12/25）", s.rules[0].nextDate, "2026-12-25");
  eq("指定錯過：標成 missed", s.onces[0].status, "missed");
  eq("錯過各寫一筆紀錄", s.log.map((l) => l.status + ":" + l.kind).sort(), ["missed:once", "missed:rule"]);
  eq("推完今天不會發", dueNow(s, "2026-12-24", "23:59"), []);
}
{
  const s0 = st({ rules: [rule({ nextDate: "2026-12-19" })] });
  eq("定期錯過剛好輪到今天 → 今天照發", dueNow(rollOver(s0, "2026-12-24", titleOf, 1), "2026-12-24", "09:00").map((d) => d.id), ["r1"]);
}
{
  const s0 = st({ rules: [rule()], onces: [once()] });
  eq("沒有過期的 → 原物件不變（不多寫一次 IndexedDB）", rollOver(s0, "2026-12-24", titleOf, 1) === s0, true);
}
{
  const s = rollOver({ ...st({ rules: [rule({ nextDate: "2026-12-01" })], onces: [once({ date: "2026-12-01" })] }), on: false }, "2026-12-24", titleOf, 1);
  eq("總開關關著：照樣往後推、但不寫錯過紀錄", [s.rules[0].nextDate >= "2026-12-24", s.onces[0].status, s.log.length], [true, "missed", 0]);
}
{
  const s = rollOver(st({ rules: [rule({ nextDate: "2026-12-01", enabled: false })] }), "2026-12-24", titleOf, 1);
  eq("停用的定期：往後推、不寫紀錄", [s.rules[0].nextDate, s.log.length], ["2026-12-26", 0]);
}

// 發完／略過
{
  const s0 = st({ rules: [rule()], onces: [once()] });
  const dueR = dueNow(s0, "2026-12-24", "23:00").find((d) => d.kind === "rule");
  const s1 = settle(s0, dueR, "2026-12-24", "launched", "ok", "文案A", 5);
  eq("定期發完 → 下一次＝今天＋5 天", s1.rules[0].nextDate, "2026-12-29");
  eq("定期發完 → 今天不會再發一次", dueNow(s1, "2026-12-24", "23:59").map((d) => d.id), ["o1"]);
  const dueO = dueNow(s1, "2026-12-24", "23:59")[0];
  const s2 = settle(s1, dueO, "2026-12-24", "skipped", "今天已達每日上限", "文案B", 6);
  eq("指定被略過 → skipped＋原因", [s2.onces[0].status, s2.onces[0].note], ["skipped", "今天已達每日上限"]);
  eq("紀錄新的在前", s2.log.map((l) => l.status), ["skipped", "launched"]);
  eq("都處理完 → 今天沒有到期的", dueNow(s2, "2026-12-24", "23:59"), []);
  const s3 = settle(s0, dueR, "2026-12-24", "skipped", "上限", "文案A", 7);
  eq("定期被略過 → 一樣等下一輪（不是明天再試）", s3.rules[0].nextDate, "2026-12-29");
}
{
  // 晚了一天才發（補發不會發生在隔天，但 nextDate 手動改過時）：下一次從「實際發的那天」算
  const s0 = st({ rules: [rule({ everyDays: 7 })] });
  eq("每 7 天", settle(s0, dueNow(s0, "2026-12-24", "09:00")[0], "2026-12-24", "launched", "", "", 1).rules[0].nextDate, "2026-12-31");
}

// 畫面用
{
  const s = st({ rules: [rule({ nextDate: "2026-12-26" })], onces: [once({ date: "2026-12-25", time: "20:00" }), once({ id: "o2", status: "done", date: "2026-12-24" })] });
  eq("下一篇：最近的那筆", nextUp(s, "2026-12-24"), { date: "2026-12-25", time: "20:00", adId: "B", kind: "once" });
  eq("沒有排定的 → null", nextUp(st({}), "2026-12-24"), null);
  eq("某天排了哪幾篇：定期照節奏推算（12/26 起每 5 天 → 12/31 有）", plannedOn(s, "2026-12-31").map((x) => x.adId), ["A"]);
  eq("不是輪到的那天 → 沒有", plannedOn(s, "2026-12-30"), []);
  eq("同一天定期＋指定", plannedOn(st({ rules: [rule()], onces: [once()] }), "2026-12-24").map((x) => x.adId), ["A", "B"]);
}

// 讀回來的資料
eq("空的／壞的 → 空排程", normalizeSched(null), emptySched());
eq(
  "格式不對的丟掉、缺的補預設",
  normalizeSched({ on: 1, rules: [rule({ everyDays: 0, enabled: undefined }), { id: "x", adId: "A", nextDate: "12/24", time: "9:00" }], onces: [once(), { id: "y" }] }),
  { on: true, rules: [rule({ everyDays: 7, enabled: true })], onces: [once()], log: [] },
);

if (fails.length) {
  console.log(fails.join("\n"));
  console.log(`\n✗ ${fails.length} 項沒過（${pass} 項通過）`);
  process.exit(1);
}
console.log(`✅ FB 排程規則 ${pass} 項全過`);
