/**
 * 同事工具入口（/team）的外掛安裝檔與手冊 —— 傳上 Blob、記進設定（連正式資料庫與 Blob，要帶 .env.local）
 *
 *   npm run team:publish -- list
 *       現在入口上放的是哪一版
 *   npm run team:publish -- <post591|fb> <版本> <zip 檔> <手冊 html>
 *       例：npm run team:publish -- post591 1.6.16 ../591刊登助手_v1.6.16.zip ../591刊登助手_同事手冊_v1.6.16.html
 *
 * 同事按「下載安裝檔」拿到的就是這裡放的那一版。出了新版的同事包要再跑一次，不然入口上還是舊的。
 * 🔴 同事包要不要發、什麼時候發，是他決定的（換 key、換授權碼那種版本尤其是）：他說發才跑這支。
 *
 * 檔名帶亂數（猜不到），而且網址不會送到瀏覽器 —— 下載一律走 /team/file/<slot>，那裡會認入口的 cookie。
 * 舊版的檔留著不刪（沒有 DELETE、沒有 del）；設定只 upsert team_hub_files 這一筆。
 */
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";
register("./alias-hooks.mjs", import.meta.url);

const { db } = await import("../src/lib/db.ts");
const { FILE_SLOTS, isFileSlot, parseFiles } = await import("../src/lib/team-hub-core.ts");

const K_FILES = "team_hub_files";
const [slot, version, zipArg, manualArg] = process.argv.slice(2);

async function readRaw() {
  const rows = await db.$queryRaw`SELECT v FROM appointment_config WHERE k = ${K_FILES} LIMIT 1`;
  return rows[0]?.v ?? null;
}

async function list() {
  const files = parseFiles(await readRaw());
  for (const s of FILE_SLOTS) {
    const f = files[s];
    console.log(f ? `${s}  v${f.version}  ${f.zipName}  （${f.at.slice(0, 10)} 放上去）` : `${s}  （還沒放）`);
  }
}

async function publish() {
  if (!isFileSlot(slot)) throw new Error(`第一個參數要是 ${FILE_SLOTS.join("／")} 其中一個`);
  if (!/^\d+\.\d+\.\d+$/.test(version || "")) throw new Error("版本要像 1.6.16");
  for (const [p, ext] of [[zipArg, ".zip"], [manualArg, ".html"]]) {
    if (!p || !fs.existsSync(p)) throw new Error(`找不到檔案：${p}`);
    if (path.extname(p).toLowerCase() !== ext) throw new Error(`${p} 應該是 ${ext} 檔`);
  }
  // 檔名裡的版本要跟參數對得上：拿錯檔（上一版的 zip 配這一版的版號）在這裡就擋掉
  for (const p of [zipArg, manualArg]) {
    if (!path.basename(p).includes(version)) throw new Error(`${path.basename(p)} 的檔名裡沒有 ${version}，是不是拿錯檔？`);
  }
  const zip = fs.readFileSync(zipArg);
  const manual = fs.readFileSync(manualArg);
  if (zip.byteLength > 4 * 1024 * 1024) throw new Error("zip 超過 4MB，/team/file 那條路轉交不了（見 route.ts 檔頭）");
  if (zip[0] !== 0x50 || zip[1] !== 0x4b) throw new Error("這個 zip 檔的開頭不是 PK，檔案可能壞了");

  const { put } = await import("@vercel/blob");
  const prefix = `team/${slot}/v${version}`;
  const z = await put(`${prefix}/ext.zip`, zip, { access: "public", contentType: "application/zip", addRandomSuffix: true });
  const m = await put(`${prefix}/manual.html`, manual, { access: "public", contentType: "text/html; charset=utf-8", addRandomSuffix: true });

  const files = parseFiles(await readRaw());
  files[slot] = { version, zipUrl: z.url, zipName: path.basename(zipArg), manualUrl: m.url, at: new Date().toISOString() };
  const v = JSON.stringify(files);
  await db.$executeRaw`
    INSERT INTO appointment_config (k, v) VALUES (${K_FILES}, ${v})
    ON DUPLICATE KEY UPDATE v = ${v}, updated_at = NOW()
  `;
  // 寫完讀回來對一次：存檔成功不是證據
  const back = parseFiles(await readRaw())[slot];
  if (!back || back.zipUrl !== z.url) throw new Error("寫進去了但讀回來對不上，入口上不會出現，請檢查 appointment_config");
  console.log(`✓ ${slot} v${version} 已放上入口（zip ${zip.byteLength} bytes、手冊 ${manual.byteLength} bytes）`);
}

try {
  if (slot === "list" || !slot) await list();
  else await publish();
} catch (e) {
  console.error(`✗ ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
