"use server";
/**
 * 同事版「自售屋主認領」（/fsbo?key=…）的動作。
 *
 * 不走 Google 登入：**連結上的金鑰就是身分**，跟買方建檔 /intake 是同一把（lib/match/intake-key.ts）。
 * 每一個動作都重新認一次人 —— server action 可以被直接 POST，不能信畫面傳來的「我是誰」。
 *
 * 同事能做的只有：認領還沒人打的、標「其實是仲介／已下架」、以及**自己認領的那幾件**的
 * 結果／電話／備註／放回。別人認領的一律動不了（條件寫在 lib/fsbo.ts 的 SQL 裡）。
 * 匯入（貼 591 列表）只有後台做，這裡沒有。
 */
import { revalidatePath } from "next/cache";
import { OWNER } from "@/config/owner";
import {
  FSBO_OWNER,
  claimFsbo,
  dismissFsbo,
  fsboColleagueId,
  isFsboClaimedBy,
  releaseFsbo,
  setFsboNote,
  setFsboPhone,
  setFsboResult,
} from "@/lib/fsbo";
import { FSBO_STATUS, type FsboStatus } from "@/lib/fsbo-text";
import { resolveIntakeActor } from "@/lib/match/intake-key";

type Result = { ok: boolean; error?: string };
type Me = { who: string; name: string };

const BAD_LINK: Result = { ok: false, error: "這個連結已經失效，請跟瑋凱拿新的連結" };
const NOT_YOURS: Result = { ok: false, error: "這一件不是你認領的" };

async function whoIs(key: unknown): Promise<Me | null> {
  const actor = await resolveIntakeActor(key);
  if (!actor) return null;
  return actor.kind === "owner"
    ? { who: FSBO_OWNER, name: OWNER.alias }
    : { who: fsboColleagueId(actor.colleague.id), name: actor.colleague.name };
}

function okId(id: unknown): id is string {
  return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
}

function describeError(e: unknown): string {
  console.error("[fsbo-team]", e);
  return "系統暫時忙不過來，請再按一次";
}

function done(): void {
  revalidatePath("/fsbo");
  revalidatePath("/admin/fsbo");
}

export async function teamClaimAction(key: string, id: string): Promise<Result> {
  try {
    const me = await whoIs(key);
    if (!me) return BAD_LINK;
    if (!okId(id)) return { ok: false, error: "找不到這一件" };
    const got = await claimFsbo(id, me.who, me.name);
    done();
    return got ? { ok: true } : { ok: false, error: "慢了一步，這一件已經有人接了" };
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
}

export async function teamDismissAction(key: string, id: string, status: string): Promise<Result> {
  try {
    const me = await whoIs(key);
    if (!me) return BAD_LINK;
    if (!okId(id)) return { ok: false, error: "找不到這一件" };
    if (status !== "agent" && status !== "gone") return { ok: false, error: "不認得的狀態" };
    const got = await dismissFsbo(id, status, me.who, me.name);
    done();
    return got ? { ok: true } : { ok: false, error: "這一件已經有人處理了" };
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
}

export async function teamReleaseAction(key: string, id: string): Promise<Result> {
  try {
    const me = await whoIs(key);
    if (!me) return BAD_LINK;
    if (!okId(id)) return { ok: false, error: "找不到這一件" };
    const got = await releaseFsbo(id, me.who);
    done();
    return got ? { ok: true } : NOT_YOURS;
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
}

export async function teamResultAction(key: string, id: string, status: string): Promise<Result> {
  try {
    const me = await whoIs(key);
    if (!me) return BAD_LINK;
    if (!okId(id)) return { ok: false, error: "找不到這一件" };
    if (!(FSBO_STATUS as readonly string[]).includes(status) || status === "open") return { ok: false, error: "不認得的狀態" };
    const got = await setFsboResult(id, status as FsboStatus, me.who);
    done();
    return got ? { ok: true } : NOT_YOURS;
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
}

export async function teamPhoneAction(key: string, id: string, raw: string): Promise<Result> {
  try {
    const me = await whoIs(key);
    if (!me) return BAD_LINK;
    if (!okId(id)) return { ok: false, error: "找不到這一件" };
    if (!(await isFsboClaimedBy(id, me.who))) return NOT_YOURS;
    const phone = await setFsboPhone(id, String(raw ?? "").slice(0, 400));
    if (phone === null) return { ok: false, error: "沒讀到電話號碼，請再貼一次" };
    done();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
}

export async function teamNoteAction(key: string, id: string, note: string): Promise<Result> {
  try {
    const me = await whoIs(key);
    if (!me) return BAD_LINK;
    if (!okId(id)) return { ok: false, error: "找不到這一件" };
    if (!(await isFsboClaimedBy(id, me.who))) return NOT_YOURS;
    await setFsboNote(id, String(note ?? ""));
    done();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
}
