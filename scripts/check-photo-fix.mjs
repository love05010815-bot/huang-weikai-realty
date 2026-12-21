/**
 * npm run check:photo-fix —— 照片美化的規則（src/lib/photo-fix.ts）。
 */
import assert from "node:assert/strict";
import {
  addPixels, applyLuts, autoParams, buildLuts, buildPrompt, emptyHisto, fitSize, outputName, percentile,
  MAX_WB_SHIFT, MIN_GAMMA, TARGET_MEDIAN,
} from "../src/lib/photo-fix.ts";

let n = 0;
const t = (name, fn) => {
  fn();
  n += 1;
  console.log(`  ✓ ${name}`);
};

/** 造一張假照片：values 是 [r,g,b,幾個像素] 的清單。 */
const img = (parts) => {
  const out = [];
  for (const [r, g, b, count] of parts) for (let i = 0; i < count; i += 1) out.push(r, g, b, 255);
  return new Uint8ClampedArray(out);
};
const histoOf = (data) => addPixels(emptyHisto(), data);
const medianAfter = (data, strength = 1) => {
  const p = autoParams(histoOf(data), strength);
  const copy = new Uint8ClampedArray(data);
  applyLuts(copy, buildLuts(p));
  const h = histoOf(copy);
  return percentile(h.luma, h.total, 0.5) / 255;
};

// 偏暗的室內：大片灰牆（亮度 110 上下）＋黑窗框＋一小塊過曝的窗。
const dark = img([[20, 20, 20, 300], [90, 90, 90, 2000], [110, 110, 110, 5000], [130, 130, 130, 2000], [255, 255, 255, 700]]);
// 本來就亮的照片。
const bright = img([[30, 30, 30, 300], [200, 200, 200, 6000], [235, 235, 235, 3000], [255, 255, 255, 700]]);

t("偏暗的照片 → 中間亮度被拉到目標附近", () => {
  const before = percentile(histoOf(dark).luma, histoOf(dark).total, 0.5) / 255;
  const after = medianAfter(dark);
  assert.ok(before < 0.45, `before ${before}`);
  assert.ok(Math.abs(after - TARGET_MEDIAN) < 0.04, `after ${after}`);
});

t("本來就亮的照片 → 不會被明顯壓暗（拉黑點加對比，中間亮度最多掉 4%）", () => {
  const before = percentile(histoOf(bright).luma, histoOf(bright).total, 0.5) / 255;
  assert.ok(medianAfter(bright) >= before - 0.04);
  assert.ok(autoParams(histoOf(bright)).gamma <= 1);
});

t("強度 0 → 完全不動；強度越大越亮", () => {
  const p0 = autoParams(histoOf(dark), 0);
  assert.deepEqual(p0, { black: 0, white: 255, gamma: 1, gain: [1, 1, 1] });
  const copy = new Uint8ClampedArray(dark);
  applyLuts(copy, buildLuts(p0));
  assert.deepEqual(copy, dark);
  assert.ok(medianAfter(dark, 0.5) < medianAfter(dark, 1));
  assert.ok(medianAfter(dark, 1) < medianAfter(dark, 1.5));
});

t("幾乎全黑的照片 → gamma 有下限，不會炸成一片灰白", () => {
  const night = img([[8, 8, 8, 9000], [30, 30, 30, 1000]]);
  const p = autoParams(histoOf(night));
  assert.ok(p.gamma >= MIN_GAMMA);
});

t("偏黃的照片 → 白平衡往中性靠，但每個色版最多動 8%", () => {
  const warm = img([[180, 150, 100, 10000]]);
  const { gain } = autoParams(histoOf(warm));
  assert.ok(gain[0] < 1 && gain[2] > 1);
  for (const g of gain) assert.ok(Math.abs(g - 1) <= MAX_WB_SHIFT + 1e-9);
});

t("對照表單調遞增（不會把亮的變得比暗的還暗）", () => {
  const [lr] = buildLuts(autoParams(histoOf(dark)));
  for (let i = 1; i < 256; i += 1) assert.ok(lr[i] >= lr[i - 1]);
  assert.equal(lr[255], 255);
});

t("透明度不被動到", () => {
  const data = new Uint8ClampedArray([100, 100, 100, 77]);
  applyLuts(data, buildLuts({ black: 0, white: 255, gamma: 0.6, gain: [1, 1, 1] }));
  assert.equal(data[3], 77);
  assert.ok(data[0] > 100);
});

t("輸出尺寸：長邊超過上限才縮，比例不變", () => {
  assert.deepEqual(fitSize(2000, 1500), { w: 2000, h: 1500 });
  assert.deepEqual(fitSize(4032, 3024, 2400), { w: 2400, h: 1800 });
  assert.deepEqual(fitSize(3024, 4032, 2400), { w: 1800, h: 2400 });
});

t("檔名：加「_美化」、一律 .jpg", () => {
  assert.equal(outputName("IMG_1234.HEIC"), "IMG_1234_美化.jpg");
  assert.equal(outputName("客廳.1.png"), "客廳.1_美化.jpg");
  assert.equal(outputName(""), "照片_美化.jpg");
});

t("ChatGPT 指令：禁止事項永遠都在；選項只影響要做的事", () => {
  const all = buildPrompt({ brighten: true, removeFurniture: true });
  const keep = buildPrompt({ brighten: false, removeFurniture: false });
  for (const p of [all, keep]) {
    assert.ok(p.includes("絕對不能改的"));
    assert.ok(p.includes("不要新增任何原本沒有的東西"));
    assert.ok(p.includes("不要修掉牆面或天花板的瑕疵"));
    assert.ok(p.includes("長寬比例"));
  }
  assert.ok(all.includes("調亮") && !keep.includes("調亮"));
  assert.ok(all.includes("可移動的家具（沙發") && keep.includes("家具保留在原位"));
});

console.log(`\n照片美化：${n} 項全過`);
