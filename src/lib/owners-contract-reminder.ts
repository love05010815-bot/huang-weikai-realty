/**
 * 📄 委託合約到期提醒 —— 每月 3 號把「當月到期的合約」彙整成一則推 LINE 給專員
 * （2026-12-03 他要的；取代原本到期前 10 天逐件推）。
 *
 * 誰收：跟「新預約通知」同一份名單（`getAgentLineIds()`）。官方帳號每月只有 200 則，所以合成一則。
 * 內容：合約編號、起迄日、地址、開價。**不放屋主姓名、電話、連結**（他指定的）。
 * 算哪些：狀態「委託中」、合約迄日落在這個月 1 號～月底。
 *
 * 什麼時候推：這個月的 CONTRACT_DIGEST_DAY 號（含）以後，而且那一件的 `contract_reminded_for`
 * 還不是這個月的標記（"M2026-12"）。所以 3 號推一次；3 號之後才建檔或才改迄日、而且當月到期的，
 * 隔天早上會補一則（只列新的那幾件）——不然月中才簽進來又月底到期的會整個漏掉。
 * 推成功（至少一支收到）才標記。迄日被改掉 updateProperty 會把標記清掉。
 *
 * 觸發：vercel.json 的 cron（每天 01:30 UTC ＝ 台北 09:30）打 /api/owners/contract-reminder。
 * 端點公開但冪等。
 */
import { CONTRACT_DIGEST_DAY } from "@/config/owners";
import { getAgentLineIds } from "@/lib/match/agents";
import { pushMessage } from "@/lib/line-bot/client";
import { listContractsDue, markContractReminded } from "@/lib/owners";
import { buildContractReminderText, monthRange } from "@/lib/owners-text";
import { taipeiDay } from "@/lib/site-visits";

export type ContractReminderResult = {
  today: string;
  until: string;
  /** 落在視窗內的全部（含已提醒過的） */
  due: number;
  /** 這次真的要推的 */
  pending: number;
  recipients: number;
  delivered: number;
  marked: number;
  dryRun: boolean;
  /** 給 dry-run 看的訊息內容 */
  preview: string | null;
  reason?: string;
};

export async function runContractReminders(opts: { dryRun?: boolean; today?: string } = {}): Promise<ContractReminderResult> {
  const today = opts.today ?? taipeiDay();
  const { from, to: until, marker } = monthRange(today);
  const dryRun = Boolean(opts.dryRun);

  const all = await listContractsDue(from, until);
  const pending = all.filter((r) => r.contractRemindedFor !== marker);

  const base: ContractReminderResult = {
    today,
    until,
    due: all.length,
    pending: pending.length,
    recipients: 0,
    delivered: 0,
    marked: 0,
    dryRun,
    preview: null,
  };
  if (Number(today.slice(8, 10)) < CONTRACT_DIGEST_DAY) return { ...base, reason: "before_digest_day" };
  if (pending.length === 0) return { ...base, reason: "nothing_due" };

  const text = buildContractReminderText(today, pending);
  base.preview = text;

  const ids = await getAgentLineIds();
  base.recipients = ids.length;
  if (dryRun) return base;
  if (ids.length === 0) return { ...base, reason: "no_recipients" };

  let delivered = 0;
  for (const id of ids) {
    // 循序推，連線池只有 3 條、名單也只有兩三支
    if (await pushMessage(id, text)) delivered++;
  }
  base.delivered = delivered;
  if (delivered === 0) return { ...base, reason: "push_failed" };

  await markContractReminded(pending.map((r) => r.propertyId), marker);
  base.marked = pending.length;
  return base;
}
