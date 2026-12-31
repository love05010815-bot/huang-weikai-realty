/**
 * 開發物件追蹤：把資料庫的東西整理成畫面要的樣子（後台 /admin/leads 與同事版 /leads 共用）。
 *
 * scope：null＝他本人的物件；同事＝他的 match_colleague.id。**這裡不認人**，呼叫的頁面要先認好再傳進來。
 */
import { FOLLOW_UP_SOON_DAYS } from "@/config/dev-leads";
import { listLeadsWithContacts, type LeadScope } from "@/lib/dev-leads";
import { taipeiDay } from "@/lib/site-visits";
import type { AdminLead } from "./LeadsManager";

/** "YYYY-MM-DD" 往後推 n 天，一樣用字串算，不繞去 DATE／時區 */
function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export type LeadsView = {
  leads: AdminLead[];
  /** 讀不到資料庫時的訊息；有值時 leads 是空的 */
  loadError: string | null;
  today: string;
  dueSoonBy: string;
  stats: { total: number; untouched: number; dueSoon: number; ownerFound: number; signedUs: number };
};

export async function loadLeadsView(scope: LeadScope): Promise<LeadsView> {
  const today = taipeiDay();
  const dueSoonBy = addDays(today, FOLLOW_UP_SOON_DAYS);

  let leads: AdminLead[] = [];
  let loadError: string | null = null;
  try {
    const rows = await listLeadsWithContacts(scope);
    leads = rows.map((l) => ({
      id: l.id,
      address: l.address,
      area: l.area,
      ownerFound: l.ownerFound,
      source: l.source,
      sourceUrl: l.sourceUrl,
      ownerName: l.ownerName,
      ownerPhone: l.ownerPhone,
      note: l.note,
      createdAt: iso(l.createdAt),
      // 「丟進來的日期」用台北時間的日曆日，跟 contacted_at 同一種字串，畫面上才能並排比
      createdDay: l.createdAt ? taipeiDay(l.createdAt) : null,
      status: l.status,
      firstContactAt: l.firstContactAt,
      lastContactAt: l.lastContactAt,
      nextFollowUpAt: l.nextFollowUpAt,
      contacts: l.contacts.map((c) => ({
        id: c.id,
        contactedAt: c.contactedAt,
        contactedTime: c.contactedTime,
        method: c.method,
        feedback: c.feedback,
        resultStatus: c.resultStatus,
        nextFollowUpAt: c.nextFollowUpAt,
      })),
    }));
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
  }

  return {
    leads,
    loadError,
    today,
    dueSoonBy,
    stats: {
      total: leads.length,
      untouched: leads.filter((l) => l.status === "new").length,
      dueSoon: leads.filter((l) => l.nextFollowUpAt && l.nextFollowUpAt <= dueSoonBy).length,
      ownerFound: leads.filter((l) => l.ownerFound).length,
      signedUs: leads.filter((l) => l.status === "signed_us").length,
    },
  };
}
