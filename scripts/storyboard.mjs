/**
 * 開箱拍攝分鏡 —— Claude 那一側的三個指令（連正式資料庫，要帶 .env.local）
 *
 *   npm run storyboard -- list                 列出案子與狀態（等分鏡的排前面）
 *   npm run storyboard -- pull <編號>           把這間的空景截圖拉到本機，一段影片拼成一張圖＋brief.md
 *   npm run storyboard -- push <編號> <json檔>  把分鏡寫回資料庫（先過 parseShootResult，不合格不寫）
 *
 * 截圖拉到 repo 外面（預設 ../影片/開箱分鏡/<編號>_<名稱>/）—— 官網 repo 是公開的，屋內照片不進版控。
 * 只讀 shoot_project／shoot_frame；push 只 UPDATE 指定編號那一列的 result。沒有 DELETE。
 *
 * 分鏡 JSON 的形狀（細節 src/lib/shoot-plan.ts）：
 *   { "plans": [ { "title": "A｜…", "idea": "…", "shots": [ { "time": "0–5 秒", "space": "玄關",
 *       "shot": "怎麼拍", "line": "逐字口播稿", "tip": "選填" } ], "caption": "選填" } ], "note": "選填" }
 */
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";
register("./alias-hooks.mjs", import.meta.url);

const { db } = await import("../src/lib/db.ts");
const { listShootProjects, getShootProject, saveShootResult } = await import("../src/lib/shoot-store.ts");
const { projectStatus, STATUS_TEXT, planSpokenLength, estimateSeconds } = await import("../src/lib/shoot-plan.ts");

const [cmd, id, file] = process.argv.slice(2);
const OUT_ROOT = process.env.SHOOT_DIR || path.resolve("..", "影片", "開箱分鏡");

const safe = (s) => String(s).replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 40);

async function list() {
  const all = await listShootProjects();
  if (all.length === 0) return console.log("還沒有任何案子。");
  const order = { waiting: 0, draft: 1, done: 2 };
  all.sort((a, b) => order[projectStatus(a)] - order[projectStatus(b)]);
  for (const p of all) {
    const frames = p.clips.reduce((n, c) => n + c.frames.length, 0);
    console.log(`${p.id}  [${STATUS_TEXT[projectStatus(p)]}]  ${p.name}  （${p.clips.length} 段、${frames} 張；建立 ${p.createdAt.slice(0, 10)}）`);
  }
}

async function pull() {
  const p = await getShootProject(id);
  if (!p) throw new Error(`找不到編號 ${id}`);
  const dir = path.join(OUT_ROOT, `${p.id}_${safe(p.name)}`);
  fs.mkdirSync(dir, { recursive: true });
  const sharp = (await import("sharp")).default;

  const brief = [`# ${p.name}（編號 ${p.id}）`, "", "## 他寫的重點", "", p.notes || "（沒寫）", "", "## 空景", ""];
  for (const c of p.clips) {
    // 一段影片的截圖拼成一張橫排圖（每張高 480），一次看完鏡頭怎麼掃
    const tiles = [];
    for (const f of c.frames) {
      const res = await fetch(f.url);
      if (!res.ok) {
        console.warn(`  ⚠ 第 ${c.no} 段 ${f.t} 秒那張抓不到（${res.status}），跳過`);
        continue;
      }
      const buf = await sharp(Buffer.from(await res.arrayBuffer())).resize({ height: 480 }).jpeg({ quality: 82 }).toBuffer();
      const meta = await sharp(buf).metadata();
      tiles.push({ buf, w: meta.width ?? 270, t: f.t });
    }
    if (tiles.length === 0) continue;
    // 一列最多 5 張，超過換列（一張圖太寬會被縮到看不清楚）
    const PER_ROW = 5;
    const GAP = 6;
    const rows = [];
    for (let i = 0; i < tiles.length; i += PER_ROW) rows.push(tiles.slice(i, i + PER_ROW));
    const width = Math.max(...rows.map((r) => r.reduce((s, t) => s + t.w, 0) + GAP * (r.length - 1)));
    const height = rows.length * 480 + GAP * (rows.length - 1);
    const composite = [];
    rows.forEach((r, ri) => {
      let x = 0;
      for (const t of r) {
        composite.push({ input: t.buf, left: x, top: ri * (480 + GAP) });
        x += t.w + GAP;
      }
    });
    const name = `clip${String(c.no).padStart(2, "0")}${c.label ? "_" + safe(c.label) : ""}.jpg`;
    await sharp({ create: { width, height, channels: 3, background: "#222" } }).composite(composite).jpeg({ quality: 84 }).toFile(path.join(dir, name));
    brief.push(
      `- 第 ${c.no} 段｜${c.label || "（沒標空間）"}｜${c.dur > 0 ? `影片 ${c.dur} 秒` : "照片"}｜${tiles.length} 張（${tiles.map((t) => `${t.t}s`).join("、")}）→ ${name}`,
    );
    console.log(`  ✓ ${name}（${tiles.length} 張）`);
  }
  if (p.result) brief.push("", "## 已經寫過的分鏡", "", "```json", JSON.stringify(p.result, null, 2), "```");
  fs.writeFileSync(path.join(dir, "brief.md"), brief.join("\n"), "utf8");
  console.log(`拉好了：${dir}`);
}

async function push() {
  if (!file) throw new Error("少了 json 檔路徑");
  const raw = fs.readFileSync(file, "utf8");
  const result = await saveShootResult(id, raw);
  for (const pl of result.plans) {
    const n = planSpokenLength(pl);
    console.log(`  ✓ ${pl.title}：${pl.shots.length} 個鏡頭、口播 ${n} 字（約 ${estimateSeconds(n)} 秒）`);
  }
  console.log(`已寫回編號 ${id}，他在 /admin/storyboard?p=${id} 看得到。`);
}

try {
  if (cmd === "list") await list();
  else if (cmd === "pull" && id) await pull();
  else if (cmd === "push" && id) await push();
  else {
    console.log("用法：npm run storyboard -- list | pull <編號> | push <編號> <json檔>");
    process.exitCode = 1;
  }
} catch (e) {
  console.error(`失敗：${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
