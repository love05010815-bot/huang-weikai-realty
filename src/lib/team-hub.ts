/**
 * 同事工具入口（/team）碰資料庫與 cookie 的那一半。規則在 team-hub-core.ts。
 *
 * 存在 appointment_config：
 *   team_hub        {"code","salt","updatedAt"}   共用授權碼（第一次打開後台 /admin/team 時自動產生）
 *   team_hub_files  {"post591":{…},"fb":{…}}      外掛的下載檔（npm run team:publish 寫進來）
 *
 * ⚠️ 客戶端元件不要 import 這個檔（有資料庫）。
 */
import { cookies } from "next/headers";
import { SITE_URL } from "@/config/owner";
import { getConfig, setConfig } from "@/lib/google-calendar";
import {
  TEAM_COOKIE,
  TEAM_COOKIE_MAX_AGE,
  codesMatch,
  generateCode,
  newSalt,
  normalizeCode,
  parseFiles,
  parseSecret,
  tokenFor,
  tokenMatches,
  type HubFiles,
  type HubSecret,
} from "./team-hub-core";

const K_SECRET = "team_hub";
const K_FILES = "team_hub_files";

/** 讀設定；還沒設定過回 null（驗證不該順手把授權碼生出來） */
export async function readSecret(): Promise<HubSecret | null> {
  return parseSecret(await getConfig(K_SECRET));
}

async function writeSecret(code: string): Promise<HubSecret> {
  // salt 每次一起換：就算他把碼改回以前用過的，舊 cookie 也不會復活
  const secret: HubSecret = { code: normalizeCode(code), salt: newSalt(), updatedAt: new Date().toISOString() };
  await setConfig(K_SECRET, JSON.stringify(secret));
  return secret;
}

/** 後台用：沒有就產生一組 */
export async function ensureSecret(): Promise<HubSecret> {
  return (await readSecret()) ?? (await writeSecret(generateCode()));
}

/** 後台用：換碼（傳空的＝自動產生）。舊碼與所有人的解鎖狀態立刻失效。 */
export async function changeCode(code?: string): Promise<HubSecret> {
  return writeSecret(code ? code : generateCode());
}

/** 這個瀏覽器解鎖過沒有 */
export async function isTeamUnlocked(): Promise<boolean> {
  const jar = await cookies();
  const given = jar.get(TEAM_COOKIE)?.value;
  if (!given) return false;
  const secret = await readSecret();
  return tokenMatches(given, secret?.code, secret?.salt);
}

/** 碼對了就種 cookie。只能在 server action／route handler 裡呼叫。 */
export async function unlockWith(code: unknown): Promise<boolean> {
  const secret = await readSecret();
  if (!secret || !codesMatch(code, secret.code)) return false;
  const jar = await cookies();
  jar.set(TEAM_COOKIE, tokenFor(secret.code, secret.salt), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: TEAM_COOKIE_MAX_AGE,
  });
  return true;
}

export async function readFiles(): Promise<HubFiles> {
  return parseFiles(await getConfig(K_FILES));
}

export const teamUrl = (): string => `${SITE_URL}/team`;
/** 一按就進去的連結（碼在網址上）。丟到店群組用這條。 */
export const teamUrlWithCode = (code: string): string => `${SITE_URL}/team?code=${encodeURIComponent(code)}`;
