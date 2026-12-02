/**
 * 對外的成交實績（src/lib/public-deals-text.ts）—— 純函式、不進資料庫。
 * 用法：node --experimental-strip-types scripts/check-public-deals.mjs
 * 資料全是編的。重點是去識別化：改到 toPublicDeal、maskPrice 前後都跑一次。
 */
import { register } from "node:module";
register("./alias-hooks.mjs", import.meta.url);
const T = await import("../src/lib/public-deals-text.ts");

let pass = true;
const ok = (cond, label, got = "", want = "") => {
  if (!cond) pass = false;
  console.log(`${cond ? "  ✅" : "  ❌"} ${String(label).padEnd(40)} ${String(got).slice(0, 70)}${cond ? "" : "  應為 " + want}`);
};
const eq = (label, got, want) => ok(JSON.stringify(got) === JSON.stringify(want), label, JSON.stringify(got), JSON.stringify(want));

console.log("A. 總價遮到百萬位");
eq("650", T.maskPrice(650), "6XX 萬");
eq("1288（不進位成 13XX）", T.maskPrice(1288), "12XX 萬");
eq("1299.9", T.maskPrice(1299.9), "12XX 萬");
eq("214", T.maskPrice(214), "2XX 萬");
eq("98", T.maskPrice(98), "近百萬");
eq("12500", T.maskPrice(12500), "1.2 億");
eq("沒填", [T.maskPrice(null), T.maskPrice(0), T.maskPrice(NaN)], ["", "", ""]);

console.log("B. 一筆成交 → 對外");
const lookup = T.buildProjectLookup([
  { id: "p1", name: "聯悅臻", aliases: ["聯悅臻A棟"] },
  { id: "p2", name: "好社區", alias: "好社區一期" },
  { id: "p3", name: "撞名" },
  { id: "p4", name: "撞名" },
]);
const raw = { dealDate: "2026-06-18", method: "dev", community: " 聯悦臻 ", address: "台中市梧棲區臨港路四段999號12樓之3", priceWan: 1288 };
const d = T.toPublicDeal(raw, lookup);
eq("欄位", d, { roc: 115, month: 6, district: "梧棲區", community: "聯悦臻", priceText: "12XX 萬", method: "dev", projectId: "p1" });
const dump = JSON.stringify(d);
ok(!/臨港路|999|12樓|1288|18/.test(dump), "路名、門牌、樓層、精確金額、日都不在輸出裡", dump);
eq("異體字對得上建案、顯示用他填的原字", [d.projectId, d.community], ["p1", "聯悦臻"]);
eq("別名也對得上", T.toPublicDeal({ ...raw, community: "好社區一期" }, lookup).projectId, "p2");
eq("同名兩個建案就不連", T.toPublicDeal({ ...raw, community: "撞名" }, lookup).projectId, null);
eq("對不上建案就不連", T.toPublicDeal({ ...raw, community: "沒這個案" }, lookup).projectId, null);
const noComm = T.toPublicDeal({ ...raw, community: "", address: "台中市清水區民權一街88號" }, lookup);
eq("沒填社區：不拿路名補", [noComm.community, T.dealPlaceText(noComm), noComm.district], [null, "非社區物件", "清水區"]);
ok(!JSON.stringify(noComm).includes("民權"), "沒填社區的那筆也不帶路名");
eq("日期格式不對不顯示", T.toPublicDeal({ ...raw, dealDate: "115/6/18" }, lookup), null);
eq("沒地址、沒金額", [T.toPublicDeal({ ...raw, address: null, priceWan: null }, lookup).district, T.toPublicDeal({ ...raw, address: null, priceWan: null }, lookup).priceText], ["", ""]);

console.log("C. 社區統計與分組");
const mk = (date, method, community, addr = "台中市梧棲區某路1號", price = 500) => T.toPublicDeal({ dealDate: date, method, community, address: addr, priceWan: price }, lookup);
const deals = [
  mk("2026-10-05", "dev", "隱富"),
  mk("2026-02-01", "both", "隱富"),
  mk("2026-02-03", "sale", "隱富"),
  mk("2026-06-18", "dev", "聯悦臻"),
  mk("2026-07-01", "sale", "聯悅臻"),
  mk("2026-03-01", "sale", "好社區", "台中市清水區某街2號"),
  mk("2026-01-04", "dev", "", "台中市清水區民權一街88號"),
];
const cs = T.communityStats(deals);
eq("件數多的在前、同件數看誰最近", cs.map((c) => [c.name, c.count]), [["隱富", 3], ["聯悦臻", 2], ["好社區", 1]]);
eq("異體字算同一個社區", cs[1].count, 2);
eq("最近一次", [cs[0].lastRoc, cs[0].lastMonth], [115, 10]);
eq("屋主委託的戶數（開發＋獨得）", cs.map((c) => c.sellerSide), [2, 1, 0]);
eq("沒填社區的不算社區", cs.length, 3);
const gm = T.groupByMonth(deals);
eq("月份新到舊", gm.map((g) => `${g.roc}-${g.month}:${g.deals.length}`), ["115-10:1", "115-7:1", "115-6:1", "115-3:1", "115-2:2", "115-1:1"]);
eq("各區件數", T.districtCounts(deals), [{ district: "梧棲區", count: 5 }, { district: "清水區", count: 2 }]);

console.log("D. 文字");
eq("角色三種都有對客戶的說法", Object.keys(T.ROLE_TEXT).sort(), ["both", "dev", "sale"]);
ok(!/開發|獨得|業績|點數|服務費/.test(JSON.stringify(T.ROLE_TEXT)), "對外不出現行內話");

console.log(pass ? "\n全部通過 ✅" : "\n有項目沒過 ❌");
process.exit(pass ? 0 : 1);
