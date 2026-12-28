"use server";
/**
 * 同事工具入口（/team）的動作。
 *
 * 同事那一半（不用登入）：
 *   teamUnlockAction       打對共用授權碼 → 種 cookie
 *   teamPersonalKeyAction  貼自己的買方建檔連結 → 確認是有效的、回名字（入口記在同事自己的瀏覽器）
 * 後台那一半（Google 白名單）：
 *   teamChangeCodeAction   換授權碼（自己訂或自動產生）
 *
 * ⚠️ 這個檔是 "use server"：不要從這裡 export 型別（執行期會炸，tsc 抓不到）。
 */
import { revalidatePath } from "next/cache";
import { isCurrentUserAdmin } from "@/lib/admin-check";
import { resolveIntakeActor } from "@/lib/match/intake-key";
import { OWNER } from "@/config/owner";
import { changeCode, isTeamUnlocked, unlockWith } from "@/lib/team-hub";
import { codeProblem, personalKeyFrom } from "@/lib/team-hub-core";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function teamUnlockAction(code: string): Promise<{ ok: boolean; error?: string }> {
  try {
    if (await unlockWith(code)) return { ok: true };
  } catch (e) {
    console.error("[team] 解鎖失敗:", e);
    return { ok: false, error: "系統暫時連不上，請稍後再試一次" };
  }
  // 打錯就慢一點回：一組碼全店共用，不能讓人拿程式一秒試幾百組
  await sleep(700);
  return { ok: false, error: `授權碼不對。請跟${OWNER.alias}確認最新的授權碼` };
}

export async function teamPersonalKeyAction(input: string): Promise<{ ok: boolean; key?: string; name?: string; error?: string }> {
  try {
    if (!(await isTeamUnlocked())) return { ok: false, error: "請先重新整理這一頁、輸入授權碼" };
    const key = personalKeyFrom(input);
    if (!key) return { ok: false, error: "看不懂這條連結。請貼你自己的「買方建檔」連結（網址裡有 key= 的那一條）" };
    const actor = await resolveIntakeActor(key);
    if (!actor) {
      await sleep(700);
      return { ok: false, error: `這條連結無效或已經停用，請跟${OWNER.alias}拿你自己的那一條` };
    }
    return { ok: true, key, name: actor.kind === "owner" ? OWNER.alias : actor.colleague.name };
  } catch (e) {
    console.error("[team] 認個人連結失敗:", e);
    return { ok: false, error: "系統暫時連不上，請稍後再試一次" };
  }
}

export async function teamChangeCodeAction(custom: string): Promise<{ ok: boolean; code?: string; error?: string }> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  const wanted = custom.trim();
  if (wanted) {
    const problem = codeProblem(wanted);
    if (problem) return { ok: false, error: problem };
  }
  try {
    const secret = await changeCode(wanted || undefined);
    revalidatePath("/admin/team");
    return { ok: true, code: secret.code };
  } catch (e) {
    console.error("[team] 換授權碼失敗:", e);
    return { ok: false, error: "存不進去，請再試一次" };
  }
}
