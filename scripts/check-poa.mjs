/**
 * npm run check:poa —— 授權書的規則（src/lib/poa.ts）與圖片包 PDF（src/lib/image-pdf.ts）。
 * 測試資料全是編的（身分證字號用公開的範例號 A123456789）。
 */
import assert from "node:assert/strict";
import {
  POA_CONSENT_ITEMS,
  POA_ITEMS,
  buildNoText,
  chosenItems,
  emptyPoa,
  landText,
  newPoaNo,
  poaConsentIntro,
  poaFileBase,
  poaIsTaiwanId,
  poaMissing,
  poaRoc,
  poaStamp,
} from "../src/lib/poa.ts";
import { buildImagePdf, jpegComponents } from "../src/lib/image-pdf.ts";

let n = 0;
const t = (name, fn) => {
  fn();
  n += 1;
  console.log(`  ✓ ${name}`);
};
const NOW = new Date(2026, 11, 30, 9, 5);
const full = () => {
  const d = emptyPoa(NOW);
  d.landLots = "123";
  d.items[0] = true;
  d.principal.name = "王小明";
  d.principal.id = "A123456789";
  d.agent.name = "陳大同";
  d.agent.id = "A123456789";
  return d;
};

t("編號與日期是民國年", () => {
  assert.equal(newPoaNo(NOW), "PA-1151230-0905");
  assert.equal(emptyPoa(NOW).signDate, "2026-12-30");
  assert.deepEqual(poaRoc("2026-12-30"), { y: 115, m: 12, d: 30 });
  assert.equal(poaRoc("2026-02-30"), null);
  assert.equal(poaStamp(NOW), "115/12/30 09:05");
});

t("授權事項七項照原稿、預設全部沒勾", () => {
  assert.equal(POA_ITEMS.length, 7);
  assert.ok(POA_ITEMS[4].includes("連帶保證人"));
  assert.ok(POA_ITEMS[5].includes("本票"));
  const d = emptyPoa(NOW);
  assert.deepEqual(d.items, [false, false, false, false, false, false, false]);
  assert.deepEqual(chosenItems(d), []);
});

t("其他有字才算第 8 項", () => {
  const d = full();
  d.other = "　";
  assert.deepEqual(chosenItems(d), [1]);
  d.other = "代領權狀";
  d.items[6] = true;
  assert.deepEqual(chosenItems(d), [1, 7, 8]);
});

t("填齊了就可以簽", () => assert.deepEqual(poaMissing(full()), []));

t("沒勾授權事項、沒有不動產標示、沒姓名字號都擋", () => {
  const lack = poaMissing(emptyPoa(NOW));
  assert.ok(lack.some((x) => x.includes("授權事項")));
  assert.ok(lack.some((x) => x.includes("不動產標示")));
  for (const k of ["授權人姓名", "授權人身分證字號", "代理人姓名", "代理人身分證字號"]) assert.ok(lack.includes(k), k);
});

t("只有建物門牌（沒地號）也算有標示", () => {
  const d = full();
  d.landLots = "";
  assert.ok(poaMissing(d).some((x) => x.includes("不動產標示")));
  d.buildings[1].address = "臺中市梧棲區測試路 1 號";
  assert.deepEqual(poaMissing(d), []);
});

t("出生年月日可不填，填了要是正確的日期", () => {
  const d = full();
  d.agent.birth = "1990-02-31";
  assert.ok(poaMissing(d).some((x) => x.includes("代理人出生年月日")));
  d.agent.birth = "1990-02-28";
  assert.deepEqual(poaMissing(d), []);
});

t("座落與建號的文字", () => {
  const d = full();
  assert.equal(landText(d), "");
  d.landCity = "臺中市";
  d.landSection = " 測試段 ";
  assert.equal(landText(d), "臺中市　測試段");
  assert.equal(buildNoText({ address: "", section: "測試段", subsection: "", buildNo: "456", share: "" }), "測試段　建號 456");
  assert.equal(buildNoText({ address: "", section: "", subsection: "", buildNo: "", share: "" }), "");
});

t("身分證檢查碼", () => {
  assert.equal(poaIsTaiwanId("a123456789"), true);
  assert.equal(poaIsTaiwanId("A123456788"), false);
});

t("同意聲明書：七點、引用編號、有「第三人得要求紙本或用印」", () => {
  assert.equal(POA_CONSENT_ITEMS.length, 7);
  assert.ok(poaConsentIntro("PA-1").includes("PA-1"));
  assert.ok(POA_CONSENT_ITEMS.some((x) => x.body.includes("印鑑")));
  assert.ok(POA_CONSENT_ITEMS.some((x) => x.body.includes("個人資料保護法")));
});

t("檔名去掉不能用的字元", () => {
  const d = full();
  d.principal.name = "王 小/明";
  assert.equal(poaFileBase(d), "授權書_王小明_PA-1151230-0905");
});

t("PDF：兩頁、xref 每個位置都指到對的物件、圖原封不動放進去", () => {
  // 假的 JPEG：SOI＋SOF0（3 個分量）＋一些位元組（含 0x0A、0xFF，確認沒有被當文字處理）
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x10, 0x00, 0x10, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0x0a, 0xff, 0x00, 0xff, 0xd9]);
  assert.equal(jpegComponents(jpeg), 3);
  const page = { jpeg, widthPx: 1680, heightPx: 2376, widthMm: 210, heightMm: 297 };
  const pdf = buildImagePdf([page, page]);
  const text = Buffer.from(pdf).toString("latin1");
  assert.ok(text.startsWith("%PDF-1.4"));
  assert.ok(text.trimEnd().endsWith("%%EOF"));
  assert.ok(text.includes("/Count 2"));
  assert.ok(text.includes("/MediaBox [0 0 595.28 841.89]"));
  const xrefAt = Number(/startxref\n(\d+)\n/.exec(text)[1]);
  assert.equal(text.slice(xrefAt, xrefAt + 4), "xref");
  const rows = text.slice(xrefAt).split("\n").slice(3, 3 + 8);
  rows.forEach((row, i) => {
    const at = Number(row.slice(0, 10));
    assert.ok(text.slice(at).startsWith(`${i + 1} 0 obj`), `物件 ${i + 1}`);
  });
  const at = text.indexOf("stream\n", text.indexOf("/DCTDecode")) + 7;
  assert.deepEqual([...pdf.slice(at, at + jpeg.length)], [...jpeg]);
  assert.throws(() => buildImagePdf([]));
});

console.log(`\n授權書規則 ${n} 項全過`);
