/**
 * npm run check:video-publish —— 影片上架的純規則（src/lib/video-publish-plan.ts）。
 */
import assert from "node:assert/strict";
import {
  facebookAsReel,
  instagramBlocker,
  isPublishTempUrl,
  isTiktokUploadUrl,
  planTiktokChunks,
  socialCaption,
} from "../src/lib/video-publish-plan.ts";

let n = 0;
const t = (name, fn) => {
  fn();
  n += 1;
  console.log(`  ✓ ${name}`);
};
const MB = 1024 * 1024;

t("TikTok 切塊：官方例子 50,000,123 位元組、10,000,000 一塊 → 5 塊，尾巴 123 併進最後一塊", () => {
  const p = planTiktokChunks(50_000_123, 10_000_000);
  assert.equal(p.totalChunkCount, 5);
  assert.equal(p.chunkSize, 10_000_000);
  assert.deepEqual(p.ranges[0], { start: 0, end: 9_999_999 });
  assert.deepEqual(p.ranges[4], { start: 40_000_000, end: 50_000_122 });
});

t("TikTok 切塊：不到兩塊的量整支一次傳（塊大小＝檔案大小）", () => {
  for (const size of [1, 4 * MB, 10 * MB, 20 * MB - 1]) {
    const p = planTiktokChunks(size);
    assert.equal(p.totalChunkCount, 1);
    assert.equal(p.chunkSize, size);
    assert.deepEqual(p.ranges, [{ start: 0, end: size - 1 }]);
  }
});

t("TikTok 切塊：任何大小都首尾相接、不重疊、每塊 5MB 以上、最後一塊不超過 128MB", () => {
  for (const size of [20 * MB, 20 * MB + 1, 35 * MB + 7, 199 * MB + 999, 1024 * MB]) {
    const p = planTiktokChunks(size);
    assert.equal(p.totalChunkCount, Math.floor(size / p.chunkSize));
    assert.equal(p.ranges.length, p.totalChunkCount);
    let next = 0;
    p.ranges.forEach((r, i) => {
      assert.equal(r.start, next);
      const len = r.end - r.start + 1;
      assert.ok(len >= 5 * MB);
      assert.ok(len <= (i === p.ranges.length - 1 ? 128 * MB : 64 * MB));
      next = r.end + 1;
    });
    assert.equal(next, size);
  }
});

t("TikTok 切塊：大小不對就丟錯，不回一份空計畫", () => {
  assert.throws(() => planTiktokChunks(0));
  assert.throws(() => planTiktokChunks(Number.NaN));
});

t("暫存網址：只認自己 Blob 的 tmp-publish/ 底下", () => {
  assert.ok(isPublishTempUrl("https://abc123.public.blob.vercel-storage.com/tmp-publish/a-xyz.mp4"));
  assert.ok(!isPublishTempUrl("https://abc123.public.blob.vercel-storage.com/listings/a.jpg"));
  assert.ok(!isPublishTempUrl("https://evil.example.com/tmp-publish/a.mp4"));
  assert.ok(!isPublishTempUrl("http://abc123.public.blob.vercel-storage.com/tmp-publish/a.mp4"));
  assert.ok(!isPublishTempUrl("https://public.blob.vercel-storage.com.evil.com/tmp-publish/a.mp4"));
  assert.ok(!isPublishTempUrl("不是網址"));
});

t("TikTok 上傳網址：只認 tiktokapis.com 的子網域", () => {
  assert.ok(isTiktokUploadUrl("https://open-upload.tiktokapis.com/video/?upload_id=1&upload_token=x"));
  assert.ok(!isTiktokUploadUrl("https://tiktokapis.com.evil.com/video/"));
  assert.ok(!isTiktokUploadUrl("http://open-upload.tiktokapis.com/video/"));
});

t("Facebook：直式 3～90 秒才當 Reels，其餘發成一般影片；讀不到資訊當 Reels", () => {
  assert.equal(facebookAsReel({ width: 1080, height: 1920, seconds: 60 }), true);
  assert.equal(facebookAsReel({ width: 1080, height: 1920, seconds: 90.5 }), false);
  assert.equal(facebookAsReel({ width: 1080, height: 1920, seconds: 2 }), false);
  assert.equal(facebookAsReel({ width: 1920, height: 1080, seconds: 60 }), false);
  assert.equal(facebookAsReel(null), true);
});

t("Instagram：超過 300MB、不到 3 秒、超過 15 分鐘都擋", () => {
  assert.equal(instagramBlocker({ width: 1080, height: 1920, seconds: 60 }, 80 * MB), null);
  assert.ok(instagramBlocker(null, 301 * MB));
  assert.ok(instagramBlocker({ width: 1080, height: 1920, seconds: 2 }, MB));
  assert.ok(instagramBlocker({ width: 1080, height: 1920, seconds: 901 }, MB));
});

t("貼文文字：標題＋空行＋說明；說明第一行就是標題時不重複；表情符號不切半", () => {
  assert.equal(socialCaption("買房三件事", "先看地段\n#海線"), "買房三件事\n\n先看地段\n#海線");
  assert.equal(socialCaption("買房三件事", "買房三件事\n先看地段"), "買房三件事\n先看地段");
  assert.equal(socialCaption("買房三件事", ""), "買房三件事");
  const cut = socialCaption("🏠🏠🏠", "", 2);
  assert.equal(cut, "🏠🏠");
});

console.log(`\n影片上架規則 ${n} 項全過`);
