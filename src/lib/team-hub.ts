/**
 * 同事工具入口（/team）碰資料庫與 cookie 的那一半。規則在 team-hub-core.ts。
 *
 * 身分＝個人金鑰（跟買方建檔 /intake 同一把，lib/match/intake-key.ts）。第一次用個人連結 /team?key=… 進來，
 * 金鑰記進 httpOnly cookie，之後開 /team、/rental-sheet、下載外掛都認這個 cookie。
 * **每一次都重新查金鑰**：他在後台停用同事（金鑰同時被換掉），那個人所有裝置下一次開就進不來。
 *
 * 外掛的下載檔記在 appointment_config 的 team_hub_files（npm run team:publish 寫進來）。
 * （第一版的共用授權碼存在 team_hub 那一筆，已經沒有程式在讀。）
 *
 * ⚠️ 客戶端元件不要 import 這個檔（有資料庫）。
 */
import { cookies } from "next/headers";
import { OWNER, SITE_URL } from "@/config/owner";
import { getConfig } from "@/lib/google-calendar";
import { resolveIntakeActor } from "@/lib/match/intake-key";
import { TEAM_COOKIE, TEAM_COOKIE_MAX_AGE, looksLikeKey, parseFiles, type HubFiles } from "./team-hub-core";

const K_FILES = "team_hub_files";

/** 入口認出來的人。key 只在伺服器與他自己的瀏覽器之間走。 */
export type TeamMember = {
  key: string;
  name: string;
  owner: boolean;
  /** 同事在 match_colleague 的 id；他本人是 null。存資料要記「這筆是誰的」時用這個，不要用金鑰（金鑰會換）。 */
  colleagueId: string | null;
};

async function memberOf(key: unknown): Promise<TeamMember | null> {
  if (!looksLikeKey(key)) return null;
  const actor = await resolveIntakeActor(key);
  if (!actor) return null;
  return actor.kind === "owner" ? { key, name: OWNER.alias, owner: true, colleagueId: null }
    : { key, name: actor.colleague.name, owner: false, colleagueId: actor.colleague.id };
}

/** 這個瀏覽器是誰（沒進來過、金鑰被停用 → null） */
export async function currentTeamMember(): Promise<TeamMember | null> {
  const jar = await cookies();
  return memberOf(jar.get(TEAM_COOKIE)?.value);
}

/** 金鑰有效就種 cookie。只能在 server action／route handler 裡呼叫。 */
export async function signInWithKey(key: unknown): Promise<TeamMember | null> {
  const member = await memberOf(key);
  if (!member) return null;
  const jar = await cookies();
  jar.set(TEAM_COOKIE, member.key, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: TEAM_COOKIE_MAX_AGE,
  });
  return member;
}

export async function readFiles(): Promise<HubFiles> {
  return parseFiles(await getConfig(K_FILES));
}

/** 某個人的入口連結 */
export const teamUrlFor = (key: string): string => `${SITE_URL}/team?key=${encodeURIComponent(key)}`;
