"use server";
/**
 * 同事版開發物件追蹤（/leads）的動作。跟 actions/dev-leads.ts 是同一組、同樣的參數，差在：
 *   - 認的是**同事的個人入口**（currentTeamMember，每次都重新查；停用的同事做不了任何事）
 *   - scope＝那位同事的 id，所以只碰得到自己的物件（lib/dev-leads.ts 每個寫入都會先確認歸屬）
 *
 * 🔴 scope 一律從伺服器認出來的人算，**絕對不要從瀏覽器送進來的參數拿**。
 * ⚠️ "use server" 檔不能轉出型別（執行期會掛，tsc 抓不到）。
 */
import { revalidatePath } from "next/cache";
import {
  addContact,
  createLead,
  deleteContact,
  deleteLead,
  setLeadOwnerFound,
  updateLead,
  validateContactInput,
  validateLeadInput,
  type ContactInput,
  type LeadInput,
  type LeadScope,
} from "@/lib/dev-leads";
import { currentTeamMember } from "@/lib/team-hub";

type Result = { ok: boolean; error?: string };

const DENIED = "請重新從你的店內小工具入口進來一次";

/** 認人。回 { scope }；認不出來回 null。他本人從入口進來 → scope null（他自己的物件）。 */
async function who(): Promise<{ scope: LeadScope } | null> {
  try {
    const m = await currentTeamMember();
    return m ? { scope: m.colleagueId } : null;
  } catch {
    return null;
  }
}

const describeError = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function teamSaveLeadAction(id: string | null, input: LeadInput): Promise<Result & { id?: string }> {
  const me = await who();
  if (!me) return { ok: false, error: DENIED };
  const checked = validateLeadInput(input);
  if (!checked.ok) return { ok: false, error: checked.error };
  try {
    if (id) {
      await updateLead(id, checked.value, me.scope);
    } else {
      const newId = await createLead(checked.value, me.scope);
      revalidatePath("/leads");
      return { ok: true, id: newId };
    }
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
  revalidatePath("/leads");
  return { ok: true, id };
}

export async function teamSetOwnerFoundAction(id: string, found: boolean): Promise<Result> {
  const me = await who();
  if (!me) return { ok: false, error: DENIED };
  if (!id?.trim()) return { ok: false, error: "缺少物件 id" };
  try {
    await setLeadOwnerFound(id.trim(), Boolean(found), me.scope);
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
  revalidatePath("/leads");
  return { ok: true };
}

export async function teamDeleteLeadAction(id: string): Promise<Result> {
  const me = await who();
  if (!me) return { ok: false, error: DENIED };
  try {
    await deleteLead(id, me.scope);
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
  revalidatePath("/leads");
  return { ok: true };
}

export async function teamAddContactAction(input: ContactInput): Promise<Result> {
  const me = await who();
  if (!me) return { ok: false, error: DENIED };
  const checked = validateContactInput(input);
  if (!checked.ok) return { ok: false, error: checked.error };
  try {
    await addContact(checked.value, me.scope);
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
  revalidatePath("/leads");
  return { ok: true };
}

export async function teamDeleteContactAction(id: string): Promise<Result> {
  const me = await who();
  if (!me) return { ok: false, error: DENIED };
  try {
    await deleteContact(id, me.scope);
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
  revalidatePath("/leads");
  return { ok: true };
}
