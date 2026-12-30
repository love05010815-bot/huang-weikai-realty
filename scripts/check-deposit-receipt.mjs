/**
 * npm run check:deposit-receipt —— 定金收據的規則（src/lib/deposit-receipt.ts）。
 * 測試資料全是編的。
 */
import assert from "node:assert/strict";
import {
  CONSENT_ITEMS,
  NOTICE_LINES,
  amountChinese,
  consentIntro,
  emptyDraft,
  fileBase,
  missing,
  newReceiptNo,
  parseAmount,
  payText,
  rocParts,
  rocStamp,
  rocText,
  termsParas,
  TERMS_MAX,
  TERMS_MAX_LINES,
} from "../src/lib/deposit-receipt.ts";

let n = 0;
const t = (name, fn) => {
  fn();
  n += 1;
  console.log(`  ✓ ${name}`);
};
const NOW = new Date(2026, 11, 28, 17, 5);
const full = () => ({
  ...emptyDraft(NOW),
  agentName: "王小明",
  tenantName: "陳大同",
  address: "臺中市梧棲區測試路 1 號",
  holdTo: "2026-12-31",
  amount: "10000",
  pay: "cash",
});

t("民國日期：2026-12-28 → 115 年 12 月 28 日；不存在的日期回空", () => {
  assert.equal(rocText("2026-12-28"), "115 年 12 月 28 日");
  assert.equal(rocText("2026-02-30"), "");
  assert.equal(rocText(""), "");
  assert.equal(rocParts("1911-01-01"), null);
  assert.equal(rocStamp(NOW), "115/12/28 17:05");
});

t("收據編號帶民國年月日與時分", () => {
  assert.equal(newReceiptNo(NOW), "DR-1151228-1705");
  assert.equal(emptyDraft(NOW).issueDate, "2026-12-28");
});

t("金額只收正整數，逗號與全形數字可以", () => {
  assert.equal(parseAmount("10,000"), 10000);
  assert.equal(parseAmount("１２０００"), 12000);
  assert.equal(parseAmount("5000元整"), 5000);
  assert.equal(parseAmount("0"), null);
  assert.equal(parseAmount("1.5"), null);
  assert.equal(parseAmount("一萬"), null);
  assert.equal(parseAmount(""), null);
});

t("金額大寫", () => {
  assert.equal(amountChinese(10000), "壹萬");
  assert.equal(amountChinese(10500), "壹萬零伍佰");
  assert.equal(amountChinese(12000), "壹萬貳仟");
  assert.equal(amountChinese(5000), "伍仟");
  assert.equal(amountChinese(100000), "壹拾萬");
  assert.equal(amountChinese(100001), "壹拾萬零壹");
  assert.equal(amountChinese(1010), "壹仟零壹拾");
  assert.equal(amountChinese(20015), "貳萬零壹拾伍");
  assert.equal(amountChinese(100000000), "壹億");
  assert.equal(amountChinese(100010000), "壹億零壹萬");
  assert.equal(amountChinese(0), "");
});

t("新版 Word 不收身分證統一編號：草稿沒有那兩格、缺漏檢查不會要、聲明書的個資告知也不提", () => {
  const d = emptyDraft(NOW);
  assert.equal("tenantId" in d, false);
  assert.equal("agentId" in d, false);
  assert.ok(!missing(d).some((x) => x.includes("身分證")));
  assert.ok(!CONSENT_ITEMS.map((x) => x.body).join("").includes("身分證"));
});

t("租約條件說明：可不填；一行一項、空行拿掉、超過行數併到最後一行、超過字數截掉", () => {
  assert.deepEqual(termsParas(""), []);
  assert.deepEqual(termsParas("  \n \n"), []);
  assert.deepEqual(termsParas(" 月租 15000 \r\n\r\n含管理費\n"), ["月租 15000", "含管理費"]);
  const many = Array.from({ length: TERMS_MAX_LINES + 3 }, (_, i) => `第${i + 1}項`).join("\n");
  const out = termsParas(many);
  assert.equal(out.length, TERMS_MAX_LINES);
  assert.ok(out[TERMS_MAX_LINES - 1].includes(`第${TERMS_MAX_LINES + 3}項`));
  assert.equal(Array.from(termsParas("字".repeat(TERMS_MAX + 50)).join("")).length, TERMS_MAX);
  assert.deepEqual(missing({ ...full(), terms: "" }), []);
});

t("填齊了就沒有缺項；租賃時間可以整組不填", () => {
  assert.deepEqual(missing(full()), []);
});

t("缺什麼講什麼", () => {
  const d = { ...full(), tenantName: " ", amount: "abc", pay: "" };
  const m = missing(d);
  assert.ok(m.includes("承租人姓名"));
  assert.ok(m.includes("定金金額"));
  assert.ok(m.includes("付款方式"));
  assert.equal(m.length, 3);
});

t("期限迄日比起日早、租賃時間只填一半都要擋", () => {
  assert.ok(missing({ ...full(), holdTo: "2026-12-01" }).some((x) => x.includes("迄日比起日早")));
  assert.ok(missing({ ...full(), leaseFrom: "2027-01-01" }).some((x) => x.includes("租賃時間")));
  assert.deepEqual(missing({ ...full(), leaseFrom: "2027-01-01", leaseTo: "2027-12-31" }), []);
});

t("轉帳要 5 碼數字、支票要票號", () => {
  assert.ok(missing({ ...full(), pay: "transfer", payRef: "123" }).length === 1);
  assert.deepEqual(missing({ ...full(), pay: "transfer", payRef: "12345" }), []);
  assert.ok(missing({ ...full(), pay: "check", payRef: "" }).length === 1);
  assert.equal(payText({ pay: "transfer", payRef: "12345" }), "轉帳／匯款（帳號末五碼：12345）");
});

t("注意事項三條照 Word 原文、聲明書六點都在且引用收據編號", () => {
  assert.equal(NOTICE_LINES.length, 3);
  assert.ok(NOTICE_LINES[2].includes("加倍返還"));
  assert.equal(CONSENT_ITEMS.length, 6);
  assert.ok(consentIntro("DR-1151228-1705").includes("DR-1151228-1705"));
  const all = CONSENT_ITEMS.map((x) => x.head + x.body).join("");
  for (const must of ["電子簽章法第 5 條", "電子簽章法第 4 條", "親自", "紙本", "當場交付", "個人資料保護法", "租約條件說明"]) {
    assert.ok(all.includes(must), `聲明書少了：${must}`);
  }
});

t("檔名不帶 Windows 不能用的字元", () => {
  assert.equal(fileBase({ no: "DR-1151228-1705", tenantName: " 陳/大同 " }), "定金收據_陳大同_DR-1151228-1705");
  assert.equal(fileBase({ no: "DR-1151228-1705", tenantName: "" }), "定金收據_DR-1151228-1705");
});

console.log(`\ncheck:deposit-receipt 全部通過（${n} 項）`);
