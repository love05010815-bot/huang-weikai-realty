/**
 * npm run check:storyboard —— 開箱介紹詞（原拍攝分鏡）的規則（src/lib/shoot-plan.ts）。
 */
import assert from "node:assert/strict";
import {
  MAX_FRAMES_PER_CLIP,
  exportFileName,
  exportText,
  frameTimes,
  handoffSentence,
  isProjectId,
  newProjectId,
  parseShootResult,
  projectStatus,
  resultText,
  sceneText,
  spokenLength,
} from "../src/lib/shoot-plan.ts";

let n = 0;
const t = (name, fn) => {
  fn();
  n += 1;
  console.log(`  ✓ ${name}`);
};

t("截圖秒數：10 秒影片截 4 張、平均分布、不碰頭尾", () => {
  assert.deepEqual(frameTimes(10), [1.3, 3.8, 6.3, 8.8]);
});
t("截圖秒數：短影片至少 3 張、很長的最多 10 張", () => {
  assert.equal(frameTimes(3).length, 3);
  assert.equal(frameTimes(300).length, MAX_FRAMES_PER_CLIP);
  assert.ok(frameTimes(300).every((x) => x > 0 && x < 300));
});
t("截圖秒數：不到 1.5 秒只截中間一張；長度讀不到回空陣列", () => {
  assert.deepEqual(frameTimes(1), [0.5]);
  assert.deepEqual(frameTimes(0), []);
  assert.deepEqual(frameTimes(Infinity), []);
  assert.deepEqual(frameTimes(NaN), []);
});

const L = [
  "一進門就是客廳跟餐廳，兩個連在一起，格局很方正，沙發、餐桌怎麼擺都不會卡卡的，走起路來也很順，不用繞來繞去。",
  "客廳跟餐廳在同一個空間，煮好飯端出來，家人就坐在旁邊看電視，講話都聽得到，一家人在家的時間自然就會待在一起。",
  "客餐廳採一字型的開放式規劃，格局方正、沒有畸零角落，家具配置的彈性高，空間利用率也好，實際使用起來會比坪數感覺更寬敞。",
  "從玄關到落地窗是一條完整的採光軸線，自然光可以深入室內，公共空間的明亮度相當好，白天在家幾乎不需要依賴人工照明。",
  "客廳與餐廳整合在同一個場域，動線單純不迂迴，目前是全新未入住的屋況，交屋之後可以依照自己的需求直接規劃裝修。",
];
// 12/10 之前的長度（30–50 字）：現在要退
const OLD_LEN = "客廳這一整面落地窗一拉開，光線整個照進來，白天在家幾乎都不用開燈。";
const good = { scenes: [{ space: "客廳＋餐廳", clips: [1, 3, 3, "x", 0], lines: L }], note: "整體提醒" };

t("介紹詞：合格的過關，字串也吃（JSON 文字）；clips 去重、不是正整數的丟掉", () => {
  const a = parseShootResult(good);
  assert.ok(a.ok);
  assert.equal(a.result.scenes[0].lines.length, 5);
  assert.deepEqual(a.result.scenes[0].clips, [1, 3]);
  assert.ok(parseShootResult(JSON.stringify(good)).ok);
  assert.deepEqual(parseShootResult({ scenes: [{ space: "主臥", lines: L }] }).result.scenes[0].clips, []);
});
t("介紹詞：每個場景要剛好五版，少一版多一版都退並說是哪個場景", () => {
  const four = { scenes: [{ space: "主臥", lines: L.slice(0, 4) }] };
  const r = parseShootResult(four);
  assert.ok(!r.ok && r.error.includes("主臥") && r.error.includes("4 種"));
  assert.ok(!parseShootResult({ scenes: [{ space: "主臥", lines: [...L, L[0] + "喔"] }] }).ok);
  assert.ok(!parseShootResult({ scenes: [{ space: "主臥" }] }).ok);
});
t("介紹詞：太短、太長、空的、重複的都退，並說是第幾版", () => {
  const short = structuredClone(good);
  short.scenes[0].lines[2] = "客廳很大，採光很好。";
  const r1 = parseShootResult(short);
  assert.ok(!r1.ok && r1.error.includes("第 3 版") && r1.error.includes("太短"));
  const long = structuredClone(good);
  long.scenes[0].lines[4] = L[0] + L[1];
  const r2 = parseShootResult(long);
  assert.ok(!r2.ok && r2.error.includes("第 5 版") && r2.error.includes("太長"));
  const dup = structuredClone(good);
  dup.scenes[0].lines[1] = L[0];
  assert.ok(!parseShootResult(dup).ok);
  const empty = structuredClone(good);
  empty.scenes[0].lines[0] = " ";
  assert.ok(!parseShootResult(empty).ok);
});
t("介紹詞：沒場景名、沒場景、不是 JSON、舊的分鏡格式（plans）都退", () => {
  assert.ok(!parseShootResult({ scenes: [{ space: "", lines: L }] }).ok);
  assert.ok(!parseShootResult({ scenes: [] }).ok);
  assert.ok(!parseShootResult("{壞掉").ok);
  assert.ok(!parseShootResult(null).ok);
  assert.ok(!parseShootResult({ plans: [{ title: "A", shots: [{ shot: "x", line: "y" }] }] }).ok);
});
t("字數只數要念的字，標點空白不算；範例每句都在 45–55 字內；舊的三十幾字長度現在太短", () => {
  assert.equal(spokenLength("欸，今天 帶你看！3房"), 8);
  for (const l of L) assert.ok(spokenLength(l) >= 45 && spokenLength(l) <= 55, `${spokenLength(l)} 字：${l}`);
  const old = structuredClone(good);
  old.scenes[0].lines[1] = OLD_LEN;
  const r = parseShootResult(old);
  assert.ok(!r.ok && r.error.includes("太短") && r.error.includes("50 字上下"));
});
t("複製用的文字：一個場景＝場景名＋五句編號；全部＝場景之間空一行", () => {
  const r = parseShootResult({ scenes: [good.scenes[0], { space: "主臥", lines: L }] }).result;
  const one = sceneText(r.scenes[0]).split("\n");
  assert.equal(one.length, 6);
  assert.equal(one[0], "【客廳＋餐廳】");
  assert.ok(one[1].startsWith("口語 1｜") && one[2].startsWith("口語 2｜"));
  assert.ok(one[3].startsWith("專業 1｜") && one[5].startsWith("專業 3｜"));
  assert.ok(resultText(r).includes("\n\n【主臥】"));
});
t("導出文字檔：開頭是房子名稱、有每個場景與提醒；檔名去掉不能用的字", () => {
  const result = parseShootResult(good).result;
  const txt = exportText({ name: "清水協和丰景", result });
  assert.ok(txt.startsWith("清水協和丰景｜開箱介紹詞\n1 個場景，每個 2 句口語＋3 句專業\n\n【客廳＋餐廳】\n口語 1｜"));
  assert.ok(txt.includes("專業 3｜") && txt.endsWith("※ 整體提醒\n"));
  assert.ok(!exportText({ name: "x", result: { ...result, note: "" } }).includes("※"));
  assert.equal(exportFileName("梧棲 A/B:社區?"), "梧棲_A_B_社區_介紹詞.txt");
  assert.equal(exportFileName("  "), "開箱_介紹詞.txt");
});
t("編號：6 碼、沒有 0/O/1/I；亂打的不認", () => {
  for (let i = 0; i < 200; i++) assert.ok(isProjectId(newProjectId()));
  assert.equal(newProjectId(() => 0), "AAAAAA");
  assert.ok(!isProjectId("ABC10O"));
  assert.ok(!isProjectId("abcdef"));
  assert.ok(!isProjectId("ABCDEFG"));
  assert.ok(!isProjectId(123456));
});
t("狀態從資料算：沒按＝還在傳、按了＝等介紹詞、有介紹詞＝好了", () => {
  const result = parseShootResult(good).result;
  assert.equal(projectStatus({ requestedAt: null, result: null }), "draft");
  assert.equal(projectStatus({ requestedAt: "2026-12-09T00:00:00Z", result: null }), "waiting");
  assert.equal(projectStatus({ requestedAt: null, result }), "done");
});
t("交接那句話帶名稱與編號", () => {
  const s = handoffSentence({ id: "ABCDEF", name: "梧棲三房" });
  assert.ok(s.includes("梧棲三房") && s.includes("ABCDEF"));
});

console.log(`\n開箱介紹詞：${n} 項全過`);
