"use server";
/**
 * 同事工具入口（/team）的動作：用個人連結（或貼上個人連結）進來 → 認得出是誰就種 cookie。
 * 不用登入；金鑰無效或同事已停用就進不來。
 *
 * ⚠️ 這個檔是 "use server"：不要從這裡 export 型別（執行期會炸，tsc 抓不到）。
 */
import { OWNER } from "@/config/owner";
import { signInWithKey } from "@/lib/team-hub";
import { personalKeyFrom } from "@/lib/team-hub-core";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function teamSignInAction(input: string): Promise<{ ok: boolean; error?: string }> {
  const key = personalKeyFrom(input);
  if (!key) return { ok: false, error: `看不懂這條連結。請貼${OWNER.alias}傳給你的那一條個人連結（網址裡有 key= 的）` };
  try {
    if (await signInWithKey(key)) return { ok: true };
  } catch (e) {
    console.error("[team] 認個人連結失敗:", e);
    return { ok: false, error: "系統暫時連不上，請稍後再試一次" };
  }
  // 無效就慢一點回，不讓人拿程式猜
  await sleep(700);
  return { ok: false, error: `這條連結無效或已經停用，請跟${OWNER.alias}確認` };
}
