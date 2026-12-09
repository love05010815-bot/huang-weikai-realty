/**
 * npm run check:storyboard —— 開箱拍攝分鏡的規則（src/lib/shoot-plan.ts）。
 */
import assert from "node:assert/strict";
import {
  MAX_FRAMES_PER_CLIP,
  estimateSeconds,
  frameTimes,
  handoffSentence,
  isProjectId,
  newProjectId,
  parseShootResult,
  planFullText,
  planScriptText,
  planSpokenLength,
  projectStatus,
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

const good = {
  plans: [
    {
      title: "A｜像帶朋友看房",
      idea: "從門口一路走進去",
      shots: [
        { time: "0–5 秒", space: "玄關", shot: "手持往前走", line: "欸，今天帶你看一間我自己很喜歡的房子。", tip: "走慢一點" },
        { time: "5–12 秒", space: "客廳", shot: "從左掃到右", line: "一進門就是這個客廳，採光很好。" },
      ],
      caption: "梧棲三房",
    },
  ],
  note: "整體提醒",
};

t("分鏡：合格的過關，字串也吃（JSON 文字）", () => {
  const a = parseShootResult(good);
  assert.ok(a.ok);
  assert.equal(a.result.plans[0].shots.length, 2);
  assert.equal(a.result.plans[0].shots[1].tip, "");
  assert.ok(parseShootResult(JSON.stringify(good)).ok);
});
t("分鏡：缺口播稿、缺拍法、沒鏡頭、不是 JSON 都退，並說是哪一個", () => {
  const noLine = structuredClone(good);
  noLine.plans[0].shots[1].line = " ";
  const r1 = parseShootResult(noLine);
  assert.ok(!r1.ok && r1.error.includes("第 1 組第 2 個鏡頭") && r1.error.includes("口播稿"));
  const noShot = structuredClone(good);
  noShot.plans[0].shots[0].shot = "";
  assert.ok(!parseShootResult(noShot).ok);
  assert.ok(!parseShootResult({ plans: [{ title: "A", shots: [] }] }).ok);
  assert.ok(!parseShootResult({ plans: [] }).ok);
  assert.ok(!parseShootResult("{壞掉").ok);
  assert.ok(!parseShootResult(null).ok);
});
t("分鏡：超過 4 組退", () => {
  const many = { plans: Array(5).fill(good.plans[0]) };
  assert.ok(!parseShootResult(many).ok);
});
t("口播字數只數要念的字，標點空白不算；換算秒數", () => {
  assert.equal(spokenLength("欸，今天 帶你看！3房"), 8);
  const plan = parseShootResult(good).result.plans[0];
  assert.equal(planSpokenLength(plan), spokenLength(plan.shots[0].line) + spokenLength(plan.shots[1].line));
  assert.equal(estimateSeconds(270), 60);
});
t("複製用的文字：口播稿一個鏡頭一行；整組分鏡有拍法、口播、貼文說明", () => {
  const plan = parseShootResult(good).result.plans[0];
  assert.equal(planScriptText(plan).split("\n").length, 2);
  const full = planFullText(plan);
  assert.ok(full.includes("【鏡頭 2】5–12 秒｜客廳"));
  assert.ok(full.includes("拍法：從左掃到右"));
  assert.ok(full.includes("提醒：走慢一點"));
  assert.ok(full.includes("【貼文說明】"));
});
t("編號：6 碼、沒有 0/O/1/I；亂打的不認", () => {
  for (let i = 0; i < 200; i++) assert.ok(isProjectId(newProjectId()));
  assert.equal(newProjectId(() => 0), "AAAAAA");
  assert.ok(!isProjectId("ABC10O"));
  assert.ok(!isProjectId("abcdef"));
  assert.ok(!isProjectId("ABCDEFG"));
  assert.ok(!isProjectId(123456));
});
t("狀態從資料算：沒按＝還在傳、按了＝等分鏡、有分鏡＝好了", () => {
  const result = parseShootResult(good).result;
  assert.equal(projectStatus({ requestedAt: null, result: null }), "draft");
  assert.equal(projectStatus({ requestedAt: "2026-12-09T00:00:00Z", result: null }), "waiting");
  assert.equal(projectStatus({ requestedAt: null, result }), "done");
});
t("交接那句話帶名稱與編號", () => {
  const s = handoffSentence({ id: "ABCDEF", name: "梧棲三房" });
  assert.ok(s.includes("梧棲三房") && s.includes("ABCDEF"));
});

console.log(`\n開箱拍攝分鏡：${n} 項全過`);
