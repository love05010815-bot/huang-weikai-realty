/**
 * 開價速算規則的檢查（src/lib/pricing.ts）—— 純函式、不進資料庫。
 * 用法：npm run check:pricing
 * 改到定位（geocodeDeal）、排除規則、範圍放寬（SCOPES）、同社區推定、開價與實拿算法前後都跑一次。
 */
import fs from "node:fs";
import { register } from "node:module";
register("./alias-hooks.mjs", import.meta.url);
const P = await import("../src/lib/pricing.ts");

let pass = true;
const ok = (cond, label, got, want) => {
  if (!cond) pass = false;
  console.log(`${cond ? "  ✅" : "  ❌"} ${String(label).padEnd(46)} ${String(got).padEnd(28)}${cond ? "" : "應為 " + want}`);
};
const eq = (label, got, want) => ok(JSON.stringify(got) === JSON.stringify(want), label, JSON.stringify(got), JSON.stringify(want));

const TODAY = "2026-12-01";
const ORIGIN = { lat: 24.25, lng: 120.53 };
/** 往北 m 公尺的點 */
const north = (m) => ({ lat: ORIGIN.lat + m / 111_195, lng: ORIGIN.lng });

let seq = 0;
function row({ date = "2026-06-01", built = "2020-01", ping = 30, unit = 30, type = "住宅大樓(11層含以上有電梯)", note = "", parkingPing = 0, parkingWan = 0, m = 100, door = "", floors = "十四層" }) {
  seq++;
  const at = north(m);
  return {
    id: `R${seq}`,
    address: `臺中市梧棲區測試路${seq}號五樓`,
    dealDate: date,
    builtYm: built,
    floor: "五層",
    totalFloors: floors,
    buildingType: type,
    buildingAreaM2: (ping + parkingPing) / 0.3025,
    parkingAreaM2: parkingPing / 0.3025,
    landAreaM2: 10,
    rooms: 3,
    halls: 2,
    baths: 2,
    totalPrice: (unit * ping + parkingWan) * 10_000,
    unitPriceM2: unit * 10_000 * 0.3025,
    parkingType: parkingPing ? "坡道平面" : "",
    parkingPrice: parkingWan * 10_000,
    note,
    lat: at.lat,
    lng: at.lng,
    door: door || `梧棲區|測試路||${seq}`,
  };
}
const deal = (o) => P.toNearDeal(row(o), ORIGIN);

console.log("\nA. 門牌 → 座標（用真的門牌檔）");
{
  const geo = JSON.parse(fs.readFileSync("public/data/garbage/geo/梧棲區.json", "utf8"));
  const a = P.geocodeDeal(geo, "梧棲區", "臺中市梧棲區八德路一段６８號二十二樓之１０");
  ok(a != null && a.lat > 24.2 && a.lat < 24.35 && a.lng > 120.45 && a.lng < 120.6, "全形門牌＋樓層定位得到", a ? `${a.lat},${a.lng}` : "null", "梧棲區內的座標");
  eq("門牌鍵不含樓層", a?.door, "梧棲區|八德路一段||68");
  const b = P.geocodeDeal(geo, "梧棲區", "臺中市梧棲區八德路一段68號三樓");
  eq("同門牌不同樓 → 同一個鍵", b?.door, a?.door);
  eq("沒有門牌號 → 不定位", P.geocodeDeal(geo, "梧棲區", "臺中市梧棲區八德路一段"), null);
  eq("資料裡沒有的路 → 不定位", P.geocodeDeal(geo, "梧棲區", "臺中市梧棲區不存在的路9號"), null);
  eq("號碼超出範圍太多 → 不定位", P.geocodeDeal(geo, "梧棲區", "臺中市梧棲區八德路一段99999號"), null);
}

console.log("\nB. 一筆成交：坪數、排除");
{
  const d = deal({ ping: 30, unit: 28, parkingPing: 8, parkingWan: 120 });
  eq("坪數不含車位", d.ping, 30);
  eq("單價 萬／坪", d.unitWan, 28);
  eq("總價含車位", d.totalWan, 960);
  eq("拆價的車位 → 可以算", d.skip, null);
  const b = deal({ parkingPing: 8, parkingWan: 0 });
  eq("有車位面積、車位價 0 → 車位未拆價", b.skip, P.FLAG_PARKING_BUNDLED);
  ok(b.flags.includes(P.FLAG_PARKING_BUNDLED), "車位未拆價有標籤", b.flags.join(","), "含車位未拆價");
  eq("親友交易 → 不算", deal({ note: "親友、員工、共有人或其他特殊關係間之交易" }).skip, "親友／特殊關係");
  eq("預售轉售 → 照算", deal({ note: "預售屋、或土地及建物分件登記案件" }).skip, null);
  eq("含增建 → 照算", deal({ note: "陽台外推；頂樓加蓋" }).skip, null);
  eq("距離（公尺）", deal({ m: 250 }).dist, 250);
  eq("屋齡是成交當時", deal({ date: "2026-01-01", built: "2016-01" }).ageAtDeal, 10);
}

console.log("\nC. 範圍：先 300 公尺拉長期間，不夠才放遠");
{
  const mk = (n, o) => Array.from({ length: n }, () => deal(o));
  let pool = mk(5, { m: 200, date: "2026-08-01" });
  eq("300 公尺近 1 年有 5 筆 → 第一階", P.autoScope(pool, "apt", TODAY).scope, { radius: 300, months: 12 });
  pool = [...mk(2, { m: 200, date: "2026-08-01" }), ...mk(3, { m: 200, date: "2025-03-01" }), ...mk(9, { m: 450, date: "2026-08-01" })];
  eq("近 1 年 2 筆、近 2 年 5 筆 → 留在 300 公尺拉到 2 年", P.autoScope(pool, "apt", TODAY).scope, { radius: 300, months: 24 });
  pool = [...mk(2, { m: 200, date: "2026-08-01" }), ...mk(5, { m: 450, date: "2026-08-01" })];
  eq("300 公尺 3 年都不夠 → 放到 500 公尺", P.autoScope(pool, "apt", TODAY).scope, { radius: 500, months: 24 });
  pool = mk(2, { m: 700, date: "2026-08-01" });
  const a = P.autoScope(pool, "apt", TODAY);
  eq("放到底也不夠 → 用筆數最多的那階並說不夠", [a.scope, a.enough], [{ radius: 800, months: 36 }, false]);
  eq("一筆都沒有 → 停在 300 公尺近 1 年", P.autoScope([], "apt", TODAY).scope, { radius: 300, months: 12 });
  pool = [...mk(5, { m: 200, date: "2026-08-01", parkingPing: 8, parkingWan: 0 }), ...mk(5, { m: 200, date: "2025-03-01" })];
  eq("車位未拆價的不算進樣本數", P.autoScope(pool, "apt", TODAY).scope, { radius: 300, months: 24 });
  pool = [...mk(5, { m: 200, type: "透天厝" }), ...mk(1, { m: 200 })];
  eq("別的型態不算", P.sameTypeDeals(pool, "apt", { radius: 300, months: 12 }, TODAY).length, 1);
  pool = [...mk(3, { m: 100, built: "2024-01" }), ...mk(4, { m: 100, built: "1995-01" })];
  eq("屋齡相近 ±10 年", P.sameTypeDeals(pool, "apt", { radius: 300, months: 12 }, TODAY, { age: 2, ageBand: 10, ping: null, pingPct: 0.4 }).length, 3);
  pool = [...mk(3, { m: 100, ping: 30 }), ...mk(4, { m: 100, ping: 60 })];
  eq("坪數相近 ±40%", P.sameTypeDeals(pool, "apt", { radius: 300, months: 12 }, TODAY, { age: null, ageBand: 10, ping: 32, pingPct: 0.4 }).length, 3);
}

console.log("\nD. 統計與手動勾選");
{
  const list = [20, 24, 26, 30, 40].map((unit) => deal({ unit }));
  const s = P.unitStats(list);
  eq("最低／中位／最高", [s.low, s.median, s.high], [20, 26, 40]);
  eq("四分位", [s.p25, s.p75], [24, 30]);
  eq("沒有樣本 → null", P.unitStats([]), null);
  const bad = deal({ unit: 5, note: "親友間交易" });
  eq("預設跳過親友", P.usable([...list, bad]).length, 5);
  eq("手動勾回來", P.usable([...list, bad], { [bad.id]: true }).length, 6);
  eq("手動勾掉一筆", P.usable(list, { [list[0].id]: false }).length, 4);
  const groups = P.otherTypeGroups([...list, deal({ type: "透天厝" }), deal({ type: "透天厝" }), deal({ type: "華廈(10層含以下有電梯)" })], "apt", { radius: 300, months: 12 }, TODAY);
  eq("其他類型照筆數排、不含自己", groups.map((g) => `${g.label}${g.deals.length}`), ["透天2", "華廈1"]);
}

console.log("\nE. 同社區（推定）");
{
  const door = "梧棲區|八德路一段||68";
  const pool = [
    deal({ m: 0, door, built: "2025-06", floors: "二十八層" }),
    deal({ m: 0, door, built: "2025-06", floors: "二十八層" }),
    deal({ m: 40, door: "梧棲區|八德路一段||66", built: "2025-06", floors: "二十八層" }),
    deal({ m: 60, door: "梧棲區|八德路一段||50", built: "2012-03", floors: "十四層" }),
    deal({ m: 260, door: "梧棲區|別的路||1", built: "2025-06", floors: "二十八層" }),
  ];
  const c = P.communityDeals(pool, door);
  eq("同門牌＋隔壁門牌同完工同樓高", [c.how, c.deals.length], ["built", 3]);
  eq("只有同門牌時 how=door", P.communityDeals(pool.slice(0, 2), door).how, "door");
  eq("這個門牌沒成交過 → null", P.communityDeals(pool, "梧棲區|八德路一段||999"), null);
  eq("用社區名查（沒有門牌）→ 80 公尺內當種子", P.communityDeals(pool, null).deals.length, 3);
  const g = P.guessSubject(pool, c, TODAY);
  eq("替他猜型態與屋齡", [g.type, g.age], ["apt", 1.5]);
  const houses = [deal({ m: 10, type: "透天厝", door: "梧棲區|甲路||1" }), deal({ m: 20, type: "透天厝", door: "梧棲區|甲路||3" })];
  eq("透天沒有社區：社區名查 → null", P.communityDeals(houses, null), null);
  eq("透天用地址查 → 只回同門牌", P.communityDeals(houses, "梧棲區|甲路||1").deals.length, 1);
  eq("沒有同社區 → 猜 300 公尺內最多的型態", P.guessSubject(houses, null, TODAY).type, "house");
  eq("車位價中位", P.typicalParkingWan([deal({ parkingPing: 8, parkingWan: 100 }), deal({ parkingPing: 8, parkingWan: 140 }), deal({})]), 120);
}

console.log("\nF. 區域趨勢");
{
  const mr = (dealDate, unit, extra = {}) => ({ dealDate, buildingType: "住宅大樓(11層含以上有電梯)", unitPriceM2: unit * 10_000 * 0.3025, parkingAreaM2: 0, parkingPrice: 0, note: "", ...extra });
  const rows = [
    ...Array.from({ length: 8 }, () => mr("2026-08-15", 33)),
    ...Array.from({ length: 8 }, () => mr("2025-08-15", 30)),
    mr("2026-08-20", 5, { note: "親友間交易" }),
  ];
  const t = P.marketTrends(rows, TODAY).apt;
  eq("8 季、最後一季是當季", [t.quarters.length, t.quarters[7].label, t.quarters[0].label], [8, "115Q4", "114Q1"]);
  eq("115Q3 筆數含親友（成交量照實）", t.quarters[6].n, 9);
  eq("115Q3 中位不含親友", t.quarters[6].median, 33);
  eq("近一年對前一年 +10%", t.changePct, 10);
  eq("樣本不到 8 筆不比漲跌", P.marketTrends(rows.slice(0, 12), TODAY).apt.changePct, null);
  eq("沒資料的型態", P.marketTrends(rows, TODAY).house.recent, { n: 0, median: null });
}

console.log("\nG. 開價與實拿");
{
  eq("成交＝單價×坪＋車位", P.dealPrice(28, 30, 120), 960);
  eq("留 8%：960 ÷ 0.92 → 1,040", P.askPrice(960, 8), 1040);
  eq("留 0% 就是成交價（到 10 萬）", P.askPrice(963, 0), 960);
  eq("300 萬以下到 1 萬", P.askPrice(250, 10), 278);
  const base = { price: 1000, feePct: 4, miscWan: 2, landTaxWan: 10, loanWan: 500, buyDate: "", buyPriceWan: 0, selfUse: false, today: TODAY };
  const a = P.sellerNet(base);
  eq("沒填買入資料：只扣服務費雜費土增", [a.feeWan, a.incomeTaxWan, a.netWan, a.cashWan], [40, null, 948, 448]);
  const b = P.sellerNet({ ...base, buyDate: "2023-06-01", buyPriceWan: 800 });
  // 持有 3 年多（超過 2 年未逾 5 年）35%；費用用實際 42 萬（> 3% 上限 30 萬）：(1000−800−42)×35% = 55.3
  eq("房地合一 2.0 持有 2–5 年 35%", b.incomeTaxWan, 55.3);
  eq("實拿再扣房地合一", b.netWan, 892.7);
  const c = P.sellerNet({ ...base, buyDate: "2010-06-01", buyPriceWan: 500 });
  ok(c.incomeTaxWan === null && /舊制/.test(c.taxNote), "105 年前取得 → 不算、講舊制", c.taxNote.slice(0, 16), "含「舊制」");
  eq("賠售 → 稅 0", P.sellerNet({ ...base, buyDate: "2023-06-01", buyPriceWan: 1200 }).incomeTaxWan, 0);
}

console.log(pass ? "\n全部通過 ✅" : "\n有項目沒過 ❌");
process.exit(pass ? 0 : 1);
