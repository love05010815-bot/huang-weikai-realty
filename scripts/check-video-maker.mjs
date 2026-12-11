/**
 * npm run check:video-maker —— 短影音製作的純規則（src/lib/video-maker-plan.ts）：
 * 編號、Blob 路徑守門、狀態轉換、清素材／送出的條件、版號、用量。
 */
import assert from "node:assert/strict";
import {
  MAKER_PREFIX,
  MAX_FILES_PER_PROJECT,
  MAX_NOTE,
  MAX_PROJECT_BYTES,
  MAX_SOURCE_BYTES,
  STATUS_TEXT,
  cleanNote,
  clearBlocker,
  formatBytes,
  guessContentType,
  handoffSentence,
  isFileKind,
  isMakerBlobUrl,
  isMakerId,
  isSourcePathFor,
  makerStatus,
  newMakerId,
  nextVersionNo,
  outputFileName,
  outputPrefix,
  projectUsage,
  publishHref,
  quotaProblem,
  requestBlocker,
  safeFileName,
  sourceFileProblem,
  sourcePath,
  sourcePrefix,
  totalUsage,
} from "../src/lib/video-maker-plan.ts";

let n = 0;
const t = (name, fn) => {
  fn();
  n += 1;
  console.log(`  ✓ ${name}`);
};

const HOST = "https://abc123.public.blob.vercel-storage.com";
const ID = "AB2CD3";
const file = (over = {}) => ({ id: 1, kind: "material", name: "a.mp4", url: `${HOST}/video-maker/${ID}/src/material-a.mp4`, size: 1000, contentType: "video/mp4", createdAt: "2026-12-11T01:00:00.000Z", ...over });
const ver = (no, at, over = {}) => ({ no, videoUrl: `${HOST}/video-maker/${ID}/out/v${no}.mp4`, coverUrl: "", videoSize: 5000, coverSize: 100, note: "", createdAt: at, ...over });
const proj = (over = {}) => ({ id: ID, name: "徵才短影音", brief: "", requestedAt: null, startedAt: null, clearedAt: null, createdAt: "2026-12-11T00:00:00.000Z", files: [], versions: [], ...over });

// ---- 編號 ----
t("編號：6 碼、不含 0／O／1／I，自己產生的一定認得", () => {
  for (let i = 0; i < 200; i++) assert.ok(isMakerId(newMakerId()));
  assert.equal(newMakerId(() => 0), "AAAAAA");
  for (const bad of ["", "abc123", "AB2CD", "AB2CD3X", "AB0CD3", "AB1CD3", "ABOCD3", "ABICD3", "../etc", null, 123456]) {
    assert.equal(isMakerId(bad), false, String(bad));
  }
});

// ---- 路徑守門 ----
t("前綴：原始檔與成品各有自己的資料夾，都在 video-maker/<編號>/ 底下", () => {
  assert.equal(MAKER_PREFIX, "video-maker/");
  assert.equal(sourcePrefix(ID), "video-maker/AB2CD3/src/");
  assert.equal(outputPrefix(ID), "video-maker/AB2CD3/out/");
  assert.equal(sourcePath(ID, "music", "我的 歌.MP3"), "video-maker/AB2CD3/src/music-我的_歌.mp3");
});
t("檔名：路徑分隔、問號井號拿掉；太長截斷但保留副檔名；空的給預設", () => {
  assert.equal(safeFileName("..\\..\\evil/../x.mp4"), "_.._evil_.._x.mp4");
  assert.ok(!safeFileName("a/b\\c").includes("/") && !safeFileName("a/b\\c").includes("\\"));
  assert.equal(safeFileName("a?b#c%d.mov"), "a_b_c_d.mov");
  const long = safeFileName("長".repeat(200) + ".MP4");
  assert.ok(long.endsWith(".mp4") && Array.from(long).length === 64);
  assert.equal(safeFileName(""), "file");
  assert.equal(safeFileName("...."), "file");
});
t("上傳路徑：只准這個專案的 src/ 底下一層，別的專案、別的前綴、往上跳都不准", () => {
  assert.ok(isSourcePathFor(`video-maker/${ID}/src/material-a.mp4`, ID));
  assert.equal(isSourcePathFor(`video-maker/ZZZZZZ/src/material-a.mp4`, ID), false);
  assert.equal(isSourcePathFor(`video-maker/${ID}/out/v1.mp4`, ID), false);
  assert.equal(isSourcePathFor(`video-maker/${ID}/src/`, ID), false);
  assert.equal(isSourcePathFor(`video-maker/${ID}/src/a/b.mp4`, ID), false);
  assert.equal(isSourcePathFor(`video-maker/${ID}/src/..`, ID), false);
  assert.equal(isSourcePathFor(`listings/photo.webp`, ID), false);
  assert.equal(isSourcePathFor(`tmp-publish/x.mp4`, ID), false);
  assert.equal(isSourcePathFor(`video-maker/${ID}/src/a.mp4`, "bad"), false);
});
t("Blob 網址：只認我們 Blob 網域＋這個專案＋指定的那一半（src／out）", () => {
  const src = `${HOST}/video-maker/${ID}/src/material-a-x9.mp4`;
  const out = `${HOST}/video-maker/${ID}/out/v1-ab.mp4`;
  assert.ok(isMakerBlobUrl(src, ID, "src"));
  assert.ok(isMakerBlobUrl(out, ID, "out"));
  assert.equal(isMakerBlobUrl(src, ID, "out"), false);
  assert.equal(isMakerBlobUrl(out, ID, "src"), false);
  assert.equal(isMakerBlobUrl(src, "ZZZZZZ", "src"), false, "別的專案");
  assert.equal(isMakerBlobUrl(`${HOST}/listings/a.webp`, ID, "src"), false, "精選好案的照片");
  assert.equal(isMakerBlobUrl(`${HOST}/tmp-publish/a.mp4`, ID, "src"), false, "上架暫存檔");
  assert.equal(isMakerBlobUrl(`https://evil.example.com/video-maker/${ID}/src/a.mp4`, ID, "src"), false);
  assert.equal(isMakerBlobUrl(`https://public.blob.vercel-storage.com.evil.com/video-maker/${ID}/src/a.mp4`, ID, "src"), false);
  assert.equal(isMakerBlobUrl(`http://abc123.public.blob.vercel-storage.com/video-maker/${ID}/src/a.mp4`, ID, "src"), false);
  assert.equal(isMakerBlobUrl(`${HOST}/video-maker/${ID}/src/`, ID, "src"), false, "只有資料夾");
  assert.equal(isMakerBlobUrl(`${HOST}/video-maker/${ID}/src/%2e%2e/%2e%2e/listings/a.webp`, ID, "src"), false, "編碼過的 ..");
  assert.ok(isMakerBlobUrl(`${HOST}/video-maker/${ID}/src/material-${encodeURIComponent("中文")}.mp4`, ID, "src"));
  assert.equal(isMakerBlobUrl("", ID, "src"), false);
  assert.equal(isMakerBlobUrl(null, ID, "src"), false);
});

// ---- 檔案檢查 ----
t("類別與格式：三類以外不收；.mov／.m4a 沒 type 就看副檔名", () => {
  assert.ok(isFileKind("template") && isFileKind("material") && isFileKind("music"));
  assert.equal(isFileKind("output"), false);
  assert.equal(guessContentType("IMG_1.MOV", ""), "video/quicktime");
  assert.equal(guessContentType("bgm.m4a", ""), "audio/mp4");
  assert.equal(guessContentType("x.mp4", "video/mp4"), "video/mp4");
  assert.equal(guessContentType("x.exe", "application/x-msdownload"), "");
  assert.equal(guessContentType("x.zip", ""), "");
});
t("檔案擋關：空檔、太大、認不得的格式、放錯類別都有說明", () => {
  assert.equal(sourceFileProblem({ name: "a.mp4", size: 1000, type: "video/mp4" }, "material"), null);
  assert.equal(sourceFileProblem({ name: "a.jpg", size: 1000, type: "image/jpeg" }, "material"), null);
  assert.equal(sourceFileProblem({ name: "a.mp3", size: 1000, type: "audio/mpeg" }, "music"), null);
  assert.match(sourceFileProblem({ name: "a.mp4", size: 0, type: "video/mp4" }, "material"), /空的/);
  assert.match(sourceFileProblem({ name: "a.mp4", size: MAX_SOURCE_BYTES + 1, type: "video/mp4" }, "material"), /太大/);
  assert.equal(sourceFileProblem({ name: "a.mp4", size: MAX_SOURCE_BYTES, type: "video/mp4" }, "material"), null);
  assert.match(sourceFileProblem({ name: "a.pdf", size: 10, type: "application/pdf" }, "template"), /格式/);
  assert.match(sourceFileProblem({ name: "a.mp3", size: 10, type: "audio/mpeg" }, "material"), /背景音樂/);
  assert.match(sourceFileProblem({ name: "a.jpg", size: 10, type: "image/jpeg" }, "music"), /聲音檔/);
});

// ---- 狀態 ----
const T0 = "2026-12-11T02:00:00.000Z";
const T1 = "2026-12-11T03:00:00.000Z";
const T2 = "2026-12-11T04:00:00.000Z";
const T3 = "2026-12-11T05:00:00.000Z";
t("狀態：剛建立＝還在傳檔案", () => {
  assert.equal(makerStatus(proj()), "draft");
  assert.equal(makerStatus(proj({ files: [file()] })), "draft");
});
t("狀態：按傳好了＝等待製作；Claude 拉走＝製作中；成品回來＝已完成", () => {
  assert.equal(makerStatus(proj({ requestedAt: T0 })), "waiting");
  assert.equal(makerStatus(proj({ requestedAt: T0, startedAt: T1 })), "working");
  assert.equal(makerStatus(proj({ requestedAt: T0, startedAt: T1, versions: [ver(1, T2)] })), "done");
});
t("狀態：做完後他要改版 → 回到等待製作；再拉＝製作中；第二版回來＝已完成", () => {
  const v1 = ver(1, T1);
  assert.equal(makerStatus(proj({ requestedAt: T2, startedAt: T0, versions: [v1] })), "waiting", "舊的拉檔時間不算");
  assert.equal(makerStatus(proj({ requestedAt: T2, startedAt: T3, versions: [v1] })), "working");
  assert.equal(makerStatus(proj({ requestedAt: T2, startedAt: T2, versions: [ver(2, T3), v1] })), "done");
});
t("狀態：他沒按傳好了、Claude 直接做完推回來也算已完成；拉了沒按不算製作中", () => {
  assert.equal(makerStatus(proj({ versions: [ver(1, T1)] })), "done");
  assert.equal(makerStatus(proj({ startedAt: T1 })), "draft");
});
t("狀態：時間壞掉不會當掉，四種狀態都有中文字", () => {
  assert.equal(makerStatus(proj({ requestedAt: "not-a-date" })), "draft");
  assert.equal(makerStatus(proj({ requestedAt: T0, startedAt: "x" })), "waiting");
  assert.deepEqual(Object.keys(STATUS_TEXT).sort(), ["done", "draft", "waiting", "working"]);
  assert.equal(STATUS_TEXT.waiting, "等待製作");
  assert.equal(STATUS_TEXT.working, "製作中");
  assert.equal(STATUS_TEXT.done, "已完成");
});

// ---- 送出／清素材的條件 ----
t("傳好了：沒有任何檔案不能送；改版時素材清掉了要寫需求", () => {
  assert.match(requestBlocker(proj()), /先上傳/);
  assert.equal(requestBlocker(proj({ files: [file()] })), null);
  assert.match(requestBlocker(proj({ versions: [ver(1, T1)] })), /需求欄/);
  assert.equal(requestBlocker(proj({ versions: [ver(1, T1)], brief: "片尾換標語" })), null);
});
t("清素材：有成品才准清；等改版／製作中不准清；沒素材不用清", () => {
  assert.match(clearBlocker(proj()), /沒有素材/);
  assert.match(clearBlocker(proj({ files: [file()] })), /還沒做出來/);
  assert.match(clearBlocker(proj({ files: [file()], requestedAt: T0, startedAt: T1 })), /還沒做出來/);
  assert.equal(clearBlocker(proj({ files: [file()], requestedAt: T0, versions: [ver(1, T1)] })), null);
  assert.match(clearBlocker(proj({ files: [file()], requestedAt: T2, versions: [ver(1, T1)] })), /改版/);
});

// ---- 版本 ----
t("版號：最大號＋1，刪掉中間的不回收", () => {
  assert.equal(nextVersionNo([]), 1);
  assert.equal(nextVersionNo([1, 2]), 3);
  assert.equal(nextVersionNo([1, 3]), 4);
  assert.equal(nextVersionNo([3]), 4);
});
t("備註：收掉換行與多餘空白、截到上限、不會把表情符號切一半", () => {
  assert.equal(cleanNote("  第二版：\n片尾換標語  "), "第二版： 片尾換標語");
  assert.equal(cleanNote(null), "");
  const long = cleanNote("😀".repeat(MAX_NOTE + 50));
  assert.equal(Array.from(long).length, MAX_NOTE);
  assert.doesNotThrow(() => encodeURIComponent(long), "沒有落單的半個字");
});
t("交接的那句話：第一次與改版講法不同，都帶名稱與編號", () => {
  const first = handoffSentence(proj());
  assert.ok(first.includes("徵才短影音") && first.includes(ID) && first.includes("短影音製作") && first.includes("傳好了"));
  const again = handoffSentence(proj({ versions: [ver(1, T1)] }));
  assert.ok(again.includes(ID) && again.includes("改版"));
});
t("下載檔名與上架連結", () => {
  assert.equal(outputFileName(proj(), ver(2, T1), "video", `${HOST}/x/v2-abc.mp4`), "徵才短影音_v2.mp4");
  assert.equal(outputFileName(proj(), ver(2, T1), "cover", `${HOST}/x/v2-abc.PNG`), "徵才短影音_v2_封面.png");
  assert.equal(outputFileName(proj({ name: "a/b" }), ver(1, T1), "cover", `${HOST}/x/noext`), "a_b_v1_封面.jpg");
  assert.equal(publishHref(ID, 2), "/admin/videos/publish?vm=AB2CD3&v=2");
});

// ---- 用量 ----
t("用量：原始檔與成品分開算，全部專案加總", () => {
  const p = proj({ files: [file({ size: 1000 }), file({ id: 2, size: 500 })], versions: [ver(1, T1)] });
  assert.deepEqual(projectUsage(p), { sourceBytes: 1500, outputBytes: 5100, totalBytes: 6600, sourceCount: 2 });
  assert.deepEqual(totalUsage([p, proj({ files: [file({ size: 10 })] })]), { sourceBytes: 1510, outputBytes: 5100, totalBytes: 6610, sourceCount: 3 });
  assert.deepEqual(totalUsage([]), { sourceBytes: 0, outputBytes: 0, totalBytes: 0, sourceCount: 0 });
});
t("額度：檔數與合計容量超過就擋，剛好到上限可以", () => {
  assert.equal(quotaProblem(proj(), 1000), null);
  assert.equal(quotaProblem(proj({ files: [file({ size: MAX_PROJECT_BYTES - 10 })] }), 10), null);
  assert.match(quotaProblem(proj({ files: [file({ size: MAX_PROJECT_BYTES - 10 })] }), 11), /合計/);
  const many = Array.from({ length: MAX_FILES_PER_PROJECT }, (_, i) => file({ id: i, size: 1 }));
  assert.match(quotaProblem(proj({ files: many }), 1), /最多/);
});
t("容量顯示", () => {
  assert.equal(formatBytes(0), "0 MB");
  assert.equal(formatBytes(500), "1 KB");
  assert.equal(formatBytes(5 * 1024 * 1024), "5.0 MB");
  assert.equal(formatBytes(150 * 1024 * 1024), "150 MB");
  assert.equal(formatBytes(1.5 * 1024 * 1024 * 1024), "1.50 GB");
});

console.log(`\ncheck:video-maker 全過（${n} 項）`);
