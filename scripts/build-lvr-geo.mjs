/**
 * 把實價登錄成交的門牌換成座標，存進 lvr_geo（開價速算 /admin/pricing 查「周邊 300 公尺」用）。
 *
 * 用法（連正式資料庫，要帶 .env.local）：
 *   npm run build:lvr-geo
 *
 * 只補還沒有列的成交（或 GEO_VER 比較舊的）；只 INSERT／覆寫自己那一列，不動 lvr_deal、沒有 DELETE。
 * 線上每次查詢也會順手補新進來的，這支是給「第一次全量」與「門牌資料換版後重算」用的。
 */
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";
register("./alias-hooks.mjs", import.meta.url);

const { fillLvrGeo } = await import("../src/lib/pricing-data.ts");
const { db } = await import("../src/lib/db.ts");

const cache = new Map();
const loadGeo = async (district) => {
  if (!cache.has(district)) cache.set(district, JSON.parse(fs.readFileSync(path.join("public", "data", "garbage", "geo", `${district}.json`), "utf8")));
  return cache.get(district);
};

const r = await fillLvrGeo(loadGeo, 100000);
if (r.missing === 0) console.log("沒有需要定位的成交。");
else console.log(`這次處理 ${r.located + r.failed} 筆：定位到 ${r.located}、定不到 ${r.failed}（${((r.located / (r.located + r.failed)) * 100).toFixed(1)}%），還剩 ${r.left} 筆。`);
const total = await db.$queryRawUnsafe("SELECT COUNT(*) AS n, SUM(lat IS NOT NULL) AS ok FROM lvr_geo");
console.log(`lvr_geo 現在 ${Number(total[0].n)} 列，其中有座標 ${Number(total[0].ok)} 列。`);
await db.$disconnect();
