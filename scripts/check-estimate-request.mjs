/**
 * 行情試算 →「請瑋凱本人看一次」的文字與驗證（src/lib/estimate-request-text.ts）—— 純函式、不進資料庫。
 * 用法：node --experimental-strip-types scripts/check-estimate-request.mjs
 * 改到欄位驗證、通知文字、編號格式前後都跑一次。
 */
import { register } from "node:module";
register("./alias-hooks.mjs", import.meta.url);
const T = await import("../src/lib/estimate-request-text.ts");

let pass = true;
const ok = (cond, label, got = "", want = "") => {
  if (!cond) pass = false;
  console.log(`${cond ? "  ✅" : "  ❌"} ${String(label).padEnd(40)} ${String(got).slice(0, 60)}${cond ? "" : "  應為 " + want}`);
};
const eq = (label, got, want) => ok(JSON.stringify(got) === JSON.stringify(want), label, JSON.stringify(got), JSON.stringify(want));

console.log("A. 欄位驗證");
eq("沒填稱呼擋下", T.validateRequestContact({ name: "  " }), { ok: false, error: "請填怎麼稱呼您" });
eq("只填稱呼就過（電話選填）", T.validateRequestContact({ name: " 王先生 " }), {
  ok: true,
  value: { name: "王先生", phone: "", place: "", note: "" },
});
eq("電話去掉橫線空白", T.validateRequestContact({ name: "王", phone: "0912-345 678" }).value?.phone, "0912345678");
ok(!T.validateRequestContact({ name: "王", phone: "12345" }).ok, "電話太短擋下");
eq("非字串當成沒填", T.validateRequestContact({ name: "王", phone: 912345678, place: null }).value, {
  name: "王",
  phone: "",
  place: "",
  note: "",
});
const long = T.validateRequestContact({ name: "王", note: "🏠".repeat(600), place: "路".repeat(100) }).value;
eq("補充截到上限（算字不算碼位）", Array.from(long.note).length, T.NOTE_MAX);
ok(!/[\uD800-\uDBFF]$/.test(long.note), "截字不會把表情符號切一半");
eq("社區截到上限", long.place.length, T.PLACE_MAX);

console.log("B. 編號");
eq("LINE 那一句", T.requestConfirmText("EV-ABC234"), "行情諮詢 EV-ABC234");
eq("從訊息裡找得到編號", "行情諮詢 ev-abc234 謝謝".match(T.REQUEST_CODE_RE)?.[0].toUpperCase(), "EV-ABC234");
ok(!T.REQUEST_CODE_RE.test("預約確認 BK-ABC234"), "不會把買方的 BK 編號認成行情諮詢");
ok(!/BK-[A-Z0-9]{6}/i.test(T.requestConfirmText("EV-ABC234")), "行情諮詢那一句不會被買方那條路接走");

console.log("C. 文字");
const input = { district: "沙鹿區", type: "apt", ping: 35, age: 3 };
eq("房子一行", T.houseLine(input), "沙鹿區 住宅大樓 35 坪・屋齡 3 年");
eq("新成屋", T.houseLine({ ...input, age: 0 }), "沙鹿區 住宅大樓 35 坪・新成屋");
const snap = T.snapshotOf({ ok: true, input, stats: { sample: 51, totalMedian: 1050, totalLow: 787.5, totalHigh: 1641.5 } });
eq("有數字的快照", snap, { ok: true, sample: 51, medianWan: 1050, lowWan: 787.5, highWan: 1641.5 });
const none = T.snapshotOf({ ok: false, input, sample: 1 });
eq("樣本不足的快照", none, { ok: false, sample: 1, medianWan: null, lowWan: null, highWan: null });
ok(T.snapshotLine(snap).includes("中價位約 1,050 萬") && T.snapshotLine(snap).includes("比對 51 筆"), "快照一行（有數字）", T.snapshotLine(snap));
ok(T.snapshotLine(none).includes("樣本不足") && T.snapshotLine(none).includes("1 筆"), "快照一行（樣本不足）", T.snapshotLine(none));

const withPhone = { code: "EV-ABC234", input, contact: { name: "王先生", phone: "0912345678", place: "好社區", note: "12 樓有車位" }, snapshot: snap };
const noPhone = { ...withPhone, contact: { name: "王先生", phone: "", place: "", note: "" } };
eq("開發追蹤地址（有社區）", T.leadAddress(withPhone), "沙鹿區好社區");
eq("開發追蹤地址（沒填）", T.leadAddress(noPhone), "沙鹿區（屋主沒填社區或路段）");
ok(T.leadNote(withPhone).includes("EV-ABC234") && T.leadNote(withPhone).includes("屋主補充：12 樓有車位"), "開發追蹤描述帶編號與補充");
ok(!T.leadNote(noPhone).includes("屋主補充"), "沒補充就不印那一行");

const n1 = T.requestNotifyText(withPhone, { siteUrl: "https://example.test", leadCreated: true });
ok(n1.includes("電話：0912345678") && n1.includes("沒出現就打 0912345678"), "通知：有電話");
ok(n1.includes("/admin/leads?area=%E6%B2%99%E9%B9%BF%E5%8D%80&openExternalBrowser=1"), "通知：後台連結帶區域與 openExternalBrowser");
const n2 = T.requestNotifyText(noPhone, { siteUrl: "https://example.test", leadCreated: false });
ok(n2.includes("電話：（沒留）") && n2.includes("他沒留電話"), "通知：沒電話要講明");
ok(n2.includes("沒有放進開發追蹤") && !n2.includes("/admin/leads"), "通知：開發追蹤寫入失敗要照實講");
const all = [n1, n2, T.requestConfirmReply(withPhone, "瑋凱"), T.leadNote(withPhone)].join("\n");
ok(!all.includes("估價"), "對內對外都不寫「估價」");
ok(T.requestConfirmReply(withPhone, "瑋凱").includes("不是委託"), "回屋主那則講明不是委託");

console.log(pass ? "\n全部通過 ✅" : "\n有項目沒過 ❌");
process.exit(pass ? 0 : 1);
