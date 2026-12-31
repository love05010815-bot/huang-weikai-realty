/**
 * npm run check:team-hub —— 同事工具入口（/team）的規則：個人連結怎麼認、檔案清單、工具清單。
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { isBlobUrl, isFileSlot, looksLikeKey, parseFiles, personalKeyFrom } from "../src/lib/team-hub-core.ts";
import { TEAM_GROUPS, TEAM_PUBLIC_LINKS } from "../src/config/team-tools.ts";

let n = 0;
const t = (name, fn) => {
  fn();
  n += 1;
  console.log(`  ✓ ${name}`);
};

const KEY = "Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4z"; // 假的，格式同個人金鑰（32 個 base64url 字元）

t("個人連結：整條網址（入口的、舊的買方建檔的）、只有金鑰、後面還有別的參數都拿得出金鑰", () => {
  assert.equal(personalKeyFrom(`https://weikaihouse.com/team?key=${KEY}`), KEY);
  assert.equal(personalKeyFrom(`https://weikaihouse.com/intake?key=${KEY}`), KEY);
  assert.equal(personalKeyFrom(`  https://weikaihouse.com/fsbo?key=${KEY}&v=viewings `), KEY);
  assert.equal(personalKeyFrom(`https://weikaihouse.com/team?openExternalBrowser=1&key=${KEY}`), KEY);
  assert.equal(personalKeyFrom(KEY), KEY);
});

t("看不懂的一律拿不到金鑰（不會把亂七八糟的字串拿去查資料庫）", () => {
  assert.equal(personalKeyFrom("https://weikaihouse.com/team"), "");
  assert.equal(personalKeyFrom("https://weikaihouse.com/team?key=short"), "");
  assert.equal(personalKeyFrom("我的連結"), "");
  assert.equal(personalKeyFrom(`${KEY}' OR 1=1`), "");
  assert.equal(personalKeyFrom(null), "");
  assert.ok(looksLikeKey(KEY));
  assert.equal(looksLikeKey("short"), false);
  assert.equal(looksLikeKey(`${KEY} `), false);
  assert.equal(looksLikeKey("x".repeat(81)), false);
  assert.equal(looksLikeKey(undefined), false);
  assert.equal(looksLikeKey({ toString: () => KEY }), false);
});

t("沒有共用授權碼這條路了：入口與底下的工具只認個人金鑰，而且每次都重新查", () => {
  const hub = fs.readFileSync("src/lib/team-hub.ts", "utf8");
  assert.ok(hub.includes("resolveIntakeActor(key)"),"要用買方建檔同一套認人（停用的同事不算）");
  assert.equal(/codesMatch|tokenFor|generateCode/.test(hub), false, "共用授權碼的程式不該留著");
  for (const f of ["src/app/team/page.tsx", "src/app/team/file/[slot]/route.ts", "src/app/rental-sheet/page.tsx", "src/app/pricing/page.tsx", "src/app/api/team/pricing/route.ts", "src/app/deposit-receipt/page.tsx", "src/app/poa/page.tsx", "src/app/compare/page.tsx"]) {
    assert.ok(fs.readFileSync(f, "utf8").includes("currentTeamMember"), `${f} 沒有認人，離職的同事還開得了`);
  }
});

const BLOB = "https://abc123xyz.public.blob.vercel-storage.com/team/post591/v1.6.16/ext-AbCd.zip";
t("檔案清單：只收 Blob 網址、只收認得的那兩格、缺欄位整格不要", () => {
  assert.ok(isBlobUrl(BLOB));
  assert.equal(isBlobUrl("https://evil.example.com/x.zip"), false);
  assert.equal(isBlobUrl("https://abc.public.blob.vercel-storage.com.evil.com/x.zip"), false);
  assert.equal(isBlobUrl("http://abc.public.blob.vercel-storage.com/x.zip"), false);
  assert.ok(isFileSlot("post591") && isFileSlot("fb"));
  assert.equal(isFileSlot("../etc"), false);
  assert.equal(isFileSlot("constructor"), false);
  const good = { version: "1.6.16", zipUrl: BLOB, zipName: "591刊登助手_v1.6.16.zip", manualUrl: BLOB.replace("ext", "manual"), at: "2026-12-28T01:02:03Z" };
  const out = parseFiles(JSON.stringify({ post591: good, fb: { ...good, zipUrl: "https://evil.example.com/x.zip" }, other: good }));
  assert.deepEqual(Object.keys(out), ["post591"]);
  assert.equal(out.post591.version, "1.6.16");
  assert.deepEqual(parseFiles("壞掉的"), {});
  assert.deepEqual(parseFiles(null), {});
  assert.deepEqual(parseFiles("[]"), {});
});

t("工具清單：id 不重複、沒有後台網址、沒有電話或金鑰、連過去的頁面真的存在", () => {
  const tools = TEAM_GROUPS.flatMap((g) => g.tools);
  assert.ok(tools.length >= 3);
  // 2026-12-28 他說「自售屋主認領先不要放給同事用，我還沒確認好」—— 等他點頭才能拿掉這一行
  assert.equal(tools.some((x) => x.kind === "personal" && x.path === "/fsbo"), false, "自售屋主認領還不能放進同事入口");
  // 2026-12-31 他說「移除開發追蹤工具」—— 同事版開發物件追蹤已拿掉，他沒說要之前不要放回來
  assert.equal(tools.some((x) => x.id === "leads" || (x.kind === "open" && x.href === "/leads")), false, "開發物件追蹤已從同事入口移除");
  assert.equal(fs.existsSync("src/app/leads/page.tsx"), false, "同事版 /leads 頁已移除");
  assert.equal(new Set(tools.map((x) => x.id)).size, tools.length);
  const hrefs = [...tools.flatMap((x) => (x.kind === "open" ? [x.href] : x.kind === "personal" ? [x.path] : [])), ...TEAM_PUBLIC_LINKS.map((l) => l.href)];
  for (const h of hrefs) {
    assert.ok(h.startsWith("/") && !h.startsWith("/admin"), `${h} 同事開不了`);
    assert.ok(!h.includes("key="), `${h} 不能把金鑰寫進清單`);
    assert.ok(fs.existsSync(`src/app${h}/page.tsx`), `${h} 沒有這一頁`);
  }
  for (const x of tools) if (x.kind === "extension") assert.ok(isFileSlot(x.slot));
  const text = fs.readFileSync("src/config/team-tools.ts", "utf8");
  assert.equal(/09\d{2}[-\s]?\d{3}[-\s]?\d{3}/.test(text), false, "清單裡不該有電話");
});

t("客戶端元件沒有把資料庫那一半拉進瀏覽器", () => {
  for (const f of ["src/app/team/TeamHub.tsx", "src/app/team/TeamGate.tsx", "src/app/admin/team/TeamAdmin.tsx"]) {
    const src = fs.readFileSync(f, "utf8");
    assert.equal(/from "@\/lib\/team-hub"/.test(src), false, `${f} 不能 import lib/team-hub（有資料庫）`);
    assert.equal(/import \{[^}]*\} from "@\/lib\/team-hub-core"/.test(src), false, `${f} 只 import type 就好`);
  }
  const actions = fs.readFileSync("src/lib/actions/team-hub.ts", "utf8");
  assert.equal(/export type|export \{/.test(actions), false, "use server 檔不能轉出型別");
});

console.log(`\ncheck:team-hub 全過（${n} 項）`);
