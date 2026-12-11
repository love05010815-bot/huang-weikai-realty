/**
 * 短影音製作（/admin/video-maker）—— Claude 那一側的三個指令（連正式資料庫與 Blob，要帶 .env.local）
 *
 *   npm run video-maker -- list
 *       列出專案與狀態（等待製作的排前面）
 *   npm run video-maker -- pull <編號>
 *       把他上傳的範本／素材／音樂與需求拉到本機，並把專案標成「製作中」
 *   npm run video-maker -- push <編號> <影片檔> <封面檔> [備註]
 *       把成品傳上 Blob、記成新的一版（歷次版本都留著）。封面沒有就寫 -
 *       例：npm run video-maker -- push AB2CD3 ../宣傳影片/AB2CD3/成品/final.mp4 ../宣傳影片/AB2CD3/成品/cover.jpg "第二版：片尾換標語"
 *
 * 檔案拉到 repo 外面（預設 ../宣傳影片/<編號>/，可用環境變數 VIDEO_MAKER_DIR 改）—— 官網 repo 是公開的，素材不進版控。
 *   <編號>/需求.md、影片風格範本/、素材/、背景音樂/、成品/（空的，做好的放這裡）
 *
 * 實際剪片不在這支腳本裡：ffmpeg＋無頭 Chrome，做法參考 ../宣傳影片/專案/（config.js、page.html、make.js）。
 * 這支只 INSERT 新版本與 UPDATE started_at，沒有 DELETE；成品只會傳到 video-maker/<編號>/out/ 底下。
 */
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { register } from "node:module";
register("./alias-hooks.mjs", import.meta.url);

const { db } = await import("../src/lib/db.ts");
const { listMakerProjects, getMakerProject, markMakerStarted, addMakerVersion } = await import("../src/lib/video-maker-store.ts");
const { KIND_DIR, KIND_TEXT, STATUS_TEXT, cleanNote, formatBytes, makerStatus, outputPrefix, safeFileName } = await import(
  "../src/lib/video-maker-plan.ts"
);

const [cmd, id, videoArg, coverArg, ...noteParts] = process.argv.slice(2);
const OUT_ROOT = process.env.VIDEO_MAKER_DIR || path.resolve("..", "宣傳影片");

const VIDEO_TYPES = { ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm" };
const COVER_TYPES = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

async function list() {
  const all = await listMakerProjects();
  if (all.length === 0) return console.log("還沒有任何專案。");
  const order = { waiting: 0, working: 1, draft: 2, done: 3 };
  all.sort((a, b) => order[makerStatus(a)] - order[makerStatus(b)]);
  for (const p of all) {
    const bytes = p.files.reduce((s, f) => s + f.size, 0);
    console.log(
      `${p.id}  [${STATUS_TEXT[makerStatus(p)]}]  ${p.name}  （原始檔 ${p.files.length} 個 ${formatBytes(bytes)}、成品 ${p.versions.length} 版；建立 ${p.createdAt.slice(0, 10)}）`,
    );
  }
}

async function pull() {
  const p = await getMakerProject(id);
  if (!p) throw new Error(`找不到編號 ${id}`);
  const dir = path.join(OUT_ROOT, p.id);
  fs.mkdirSync(path.join(dir, "成品"), { recursive: true });

  const brief = [`# ${p.name}（編號 ${p.id}）`, "", `狀態：${STATUS_TEXT[makerStatus(p)]}`, "", "## 他寫的需求", "", p.brief || "（沒寫）", ""];
  const used = new Set();
  let failed = 0;
  for (const kind of Object.keys(KIND_DIR)) {
    const mine = p.files.filter((f) => f.kind === kind);
    brief.push(`## ${KIND_TEXT[kind]}（${mine.length} 個）→ ${KIND_DIR[kind]}/`, "");
    if (mine.length === 0) {
      brief.push("（沒有）", "");
      continue;
    }
    const sub = path.join(dir, KIND_DIR[kind]);
    fs.mkdirSync(sub, { recursive: true });
    for (const f of mine) {
      // 同名的檔加上資料庫 id，不互蓋
      let name = safeFileName(f.name);
      if (used.has(`${kind}/${name.toLowerCase()}`)) name = `${f.id}_${name}`;
      used.add(`${kind}/${name.toLowerCase()}`);
      const dest = path.join(sub, name);
      if (fs.existsSync(dest) && fs.statSync(dest).size === f.size) {
        console.log(`  ＝ ${KIND_DIR[kind]}/${name}（已經有了，跳過）`);
      } else {
        const res = await fetch(f.url);
        if (!res.ok || !res.body) {
          failed += 1;
          console.warn(`  ⚠ ${KIND_DIR[kind]}/${name} 抓不到（${res.status}）`);
          brief.push(`- ⚠ ${name}（抓不到，${res.status}）`);
          continue;
        }
        await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest));
        console.log(`  ✓ ${KIND_DIR[kind]}/${name}（${formatBytes(f.size)}）`);
      }
      brief.push(`- ${name}（${formatBytes(f.size)}${f.contentType ? `、${f.contentType}` : ""}）`);
    }
    brief.push("");
  }
  if (p.versions.length > 0) {
    brief.push("## 已經交過的版本", "");
    for (const v of p.versions) brief.push(`- 第 ${v.no} 版（${v.createdAt.slice(0, 16).replace("T", " ")} UTC）${v.note ? `：${v.note}` : ""}　${v.videoUrl}`);
    brief.push("");
  }
  brief.push("## 做完之後", "", `npm run video-maker -- push ${p.id} <影片檔> <封面檔> "這一版改了什麼"`, "");
  fs.writeFileSync(path.join(dir, "需求.md"), brief.join("\n"), "utf8");

  if (failed > 0) {
    console.warn(`有 ${failed} 個檔沒抓到，先不標成製作中。再跑一次 pull 試試。`);
    process.exitCode = 1;
  } else {
    await markMakerStarted(p.id);
    console.log("已標成「製作中」。");
  }
  console.log(`拉好了：${dir}`);
}

async function push() {
  const p = await getMakerProject(id);
  if (!p) throw new Error(`找不到編號 ${id}`);
  if (!videoArg) throw new Error("少了影片檔路徑");
  if (!coverArg) throw new Error("少了封面檔路徑（真的沒有封面就寫 - ）");
  if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error(".env.local 裡沒有 BLOB_READ_WRITE_TOKEN，傳不上去");

  const videoExt = path.extname(videoArg).toLowerCase();
  if (!VIDEO_TYPES[videoExt]) throw new Error(`影片檔要是 ${Object.keys(VIDEO_TYPES).join("／")}（收到 ${videoExt || "沒有副檔名"}）`);
  if (!fs.existsSync(videoArg)) throw new Error(`找不到影片檔：${videoArg}`);
  const noCover = coverArg === "-";
  const coverExt = noCover ? "" : path.extname(coverArg).toLowerCase();
  if (!noCover) {
    if (!COVER_TYPES[coverExt]) throw new Error(`封面檔要是 ${Object.keys(COVER_TYPES).join("／")}（收到 ${coverExt || "沒有副檔名"}）`);
    if (!fs.existsSync(coverArg)) throw new Error(`找不到封面檔：${coverArg}`);
  }
  const videoSize = fs.statSync(videoArg).size;
  if (videoSize === 0) throw new Error("影片檔是空的");
  const coverSize = noCover ? 0 : fs.statSync(coverArg).size;

  const { put, del } = await import("@vercel/blob");
  const prefix = outputPrefix(p.id);
  const uploaded = [];
  try {
    console.log(`  上傳影片（${formatBytes(videoSize)}）…`);
    const video = await put(`${prefix}video${videoExt}`, fs.createReadStream(videoArg), {
      access: "public",
      addRandomSuffix: true,
      contentType: VIDEO_TYPES[videoExt],
      multipart: videoSize > 20 * 1024 * 1024,
    });
    uploaded.push(video.url);
    let coverUrl = "";
    if (!noCover) {
      console.log(`  上傳封面（${formatBytes(coverSize)}）…`);
      const cover = await put(`${prefix}cover${coverExt}`, fs.readFileSync(coverArg), {
        access: "public",
        addRandomSuffix: true,
        contentType: COVER_TYPES[coverExt],
      });
      uploaded.push(cover.url);
      coverUrl = cover.url;
    }
    const note = cleanNote(noteParts.join(" "));
    const no = await addMakerVersion(p.id, { videoUrl: video.url, coverUrl, videoSize, coverSize, note });
    console.log(`  ✓ 第 ${no} 版${note ? `：${note}` : ""}`);
    console.log(`    影片 ${video.url}`);
    if (coverUrl) console.log(`    封面 ${coverUrl}`);
    console.log(`已傳回編號 ${p.id}，他在 /admin/video-maker?p=${p.id} 看得到。`);
  } catch (e) {
    // 沒記進資料庫的檔不要留在 Blob 上占空間（只刪這一次剛傳上去的）
    if (uploaded.length > 0) await del(uploaded).catch(() => null);
    throw e;
  }
}

try {
  if (cmd === "list") await list();
  else if (cmd === "pull" && id) await pull();
  else if (cmd === "push" && id) await push();
  else {
    console.log('用法：npm run video-maker -- list | pull <編號> | push <編號> <影片檔> <封面檔|-> ["備註"]');
    process.exitCode = 1;
  }
} catch (e) {
  console.error(`失敗：${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
