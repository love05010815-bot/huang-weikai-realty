/**
 * npm run check:team-hub —— 同事工具入口（/team）的規則：授權碼怎麼比、cookie、檔案清單、工具清單。
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  codeProblem,
  codesMatch,
  generateCode,
  isBlobUrl,
  isFileSlot,
  newSalt,
  normalizeCode,
  parseFiles,
  parseSecret,
  personalKeyFrom,
  tokenFor,
  tokenMatches,
} from "../src/lib/team-hub-core.ts";
import { TEAM_GROUPS, TEAM_PUBLIC_LINKS } from "../src/config/team-tools.ts";

let n = 0;
const t = (name, fn) => {
  fn();
  n += 1;
  console.log(`  ✓ ${name}`);
};

t("授權碼：大小寫、空白、全形都不該讓同事進不來", () => {
  assert.equal(normalizeCode("  team-ab2c-d3ef "), "TEAM-AB2C-D3EF");
  assert.equal(normalizeCode("ｔｅａｍ １２３４"), "TEAM1234");
  assert.ok(codesMatch("team-ab2c-d3ef", "TEAM-AB2C-D3EF"));
  assert.ok(codesMatch(" TEAM-AB2C- D3EF", "TEAM-AB2C-D3EF"));
});

t("授權碼：錯的、太短的、空的、不是字串的、還沒設定的一律不過", () => {
  assert.equal(codesMatch("TEAM-AB2C-D3EG", "TEAM-AB2C-D3EF"), false);
  assert.equal(codesMatch("TEAM-AB2C-D3E", "TEAM-AB2C-D3EF"), false);
  assert.equal(codesMatch("", ""), false);
  assert.equal(codesMatch("abc", "abc"), false);
  assert.equal(codesMatch(undefined, "TEAM-AB2C-D3EF"), false);
  assert.equal(codesMatch("TEAM-AB2C-D3EF", null), false);
  assert.equal(codesMatch({ toString: () => "TEAM-AB2C-D3EF" }, "TEAM-AB2C-D3EF"), false);
});

t("自動產生的碼：格式固定、沒有容易看錯的字、每次不同、過得了自己的檢查", () => {
  const seen = new Set();
  for (let i = 0; i < 200; i += 1) {
    const c = generateCode();
    assert.match(c, /^TEAM-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    assert.equal(codeProblem(c), null);
    seen.add(c);
  }
  assert.ok(seen.size > 195);
});

t("自己訂的碼：太短、整組同一個字、會弄壞連結的符號都擋", () => {
  assert.ok(codeProblem("abc"));
  assert.ok(codeProblem("111111"));
  assert.ok(codeProblem("abc&def"));
  assert.ok(codeProblem("abc/def1"));
  assert.ok(codeProblem("x".repeat(40)));
  assert.equal(codeProblem("梧棲2026店"), null);
  assert.equal(codeProblem("wuqi-8865"), null);
});

t("cookie：放的是 HMAC 不是授權碼；換碼或換 salt 舊 cookie 就失效", () => {
  const salt = newSalt();
  const tok = tokenFor("TEAM-AB2C-D3EF", salt);
  assert.match(tok, /^[0-9a-f]{64}$/);
  assert.ok(!tok.includes("TEAM"));
  assert.ok(tokenMatches(tok, "TEAM-AB2C-D3EF", salt));
  assert.ok(tokenMatches(tok, "team-ab2c-d3ef", salt));
  assert.equal(tokenMatches(tok, "TEAM-ZZZZ-ZZZZ", salt), false);
  assert.equal(tokenMatches(tok, "TEAM-AB2C-D3EF", newSalt()), false);
  assert.equal(tokenMatches("", "TEAM-AB2C-D3EF", salt), false);
  assert.equal(tokenMatches(undefined, "TEAM-AB2C-D3EF", salt), false);
  assert.equal(tokenMatches(tok, null, salt), false);
  assert.equal(tokenMatches(tok, "TEAM-AB2C-D3EF", null), false);
});

t("設定讀不懂就當沒設定（不會變成「誰都進得來」）", () => {
  assert.equal(parseSecret(null), null);
  assert.equal(parseSecret("not json"), null);
  assert.equal(parseSecret(JSON.stringify({ code: "abc", salt: "x".repeat(48) })), null);
  assert.equal(parseSecret(JSON.stringify({ code: "TEAM-AB2C-D3EF", salt: "short" })), null);
  assert.equal(parseSecret(JSON.stringify({ code: "TEAM-AB2C-D3EF" })), null);
  assert.deepEqual(parseSecret(JSON.stringify({ code: "TEAM-AB2C-D3EF", salt: "x".repeat(48), updatedAt: "2026-12-28T00:00:00Z" })), {
    code: "TEAM-AB2C-D3EF",
    salt: "x".repeat(48),
    updatedAt: "2026-12-28T00:00:00Z",
  });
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

const KEY = "Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4z"; // 假的，格式同 intake 金鑰（32 個 base64url 字元）
t("同事貼自己的連結：整條網址、只有金鑰、後面還有別的參數都拿得出金鑰", () => {
  assert.equal(personalKeyFrom(`https://weikaihouse.com/intake?key=${KEY}`), KEY);
  assert.equal(personalKeyFrom(`  https://weikaihouse.com/fsbo?key=${KEY}&v=viewings `), KEY);
  assert.equal(personalKeyFrom(`https://weikaihouse.com/intake?openExternalBrowser=1&key=${KEY}`), KEY);
  assert.equal(personalKeyFrom(KEY), KEY);
  assert.equal(personalKeyFrom("https://weikaihouse.com/team"), "");
  assert.equal(personalKeyFrom("https://weikaihouse.com/intake?key=short"), "");
  assert.equal(personalKeyFrom("我的連結"), "");
  assert.equal(personalKeyFrom(null), "");
});

t("工具清單：id 不重複、沒有後台網址、沒有電話或金鑰、連過去的頁面真的存在", () => {
  const tools = TEAM_GROUPS.flatMap((g) => g.tools);
  assert.ok(tools.length >= 5);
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
  for (const f of ["src/app/team/TeamHub.tsx", "src/app/team/TeamGate.tsx", "src/app/team/team-personal.ts", "src/app/admin/team/TeamAdmin.tsx"]) {
    const src = fs.readFileSync(f, "utf8");
    assert.equal(/from "@\/lib\/team-hub"/.test(src), false, `${f} 不能 import lib/team-hub（有資料庫）`);
    assert.equal(/import \{[^}]*\} from "@\/lib\/team-hub-core"/.test(src), false, `${f} 只能 import type（team-hub-core 用 node:crypto）`);
  }
  const actions = fs.readFileSync("src/lib/actions/team-hub.ts", "utf8");
  assert.equal(/export type|export \{/.test(actions), false, "use server 檔不能轉出型別");
});

console.log(`\ncheck:team-hub 全過（${n} 項）`);
