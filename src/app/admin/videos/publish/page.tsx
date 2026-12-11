/**
 * /admin/videos/publish —— 影片上架
 *
 * 2026-12-04 系統擁有者：「我想要一個工具可以自動幫我上架影片，將做好的知識影片上傳到
 * YT、FB、抖音、IG、我的官網」。
 *
 * 第一階段（12/04）：YouTube ＋官網影音。YouTube 現有的授權就能上傳。
 * 第二階段（12/10，他說「我要開通」）：Facebook 粉專、Instagram（Reels）、TikTok（草稿匣）。
 *   三家都要他先到各家開發者後台加發文權限並重新綁定 —— 這一頁每次打開直接問平台
 *   「這把授權有沒有發文權限」，有就能勾，沒有就灰著寫明還差哪一步。
 *
 * 影片檔怎麼走（Vercel 函式 4.5MB 上限，檔案一律不經過本站的函式）：
 *   ・YouTube、TikTok：瀏覽器直接傳給平台。
 *   ・Facebook、IG：它們不收瀏覽器直傳，只能給公開網址讓它們自己抓 →
 *     瀏覽器先直傳到 Blob 的 tmp-publish/，發完就刪（Blob 跟精選好案照片共用額度）。
 */
import { redirect } from "next/navigation";
import Link from "next/link";
import { getAdminCheckArgs, isCurrentUserAdmin } from "@/lib/admin-check";
import { adminEmails } from "@/auth";
import { CIS } from "@/app/admin/_components/cis";
import { Icon } from "@/app/admin/_ui/icons";
import AdminGateNotice from "@/app/admin/appointments/AdminGateNotice";
import { getBoundChannel } from "@/lib/youtube";
import { getMetaPublishStatus } from "@/lib/meta";
import { getTiktokPublishStatus } from "@/lib/tiktok";
import type { PublishTarget, PublishTargets } from "@/lib/video-publish-plan";
import { outputFileName } from "@/lib/video-maker-plan";
import { getMakerProject } from "@/lib/video-maker-store";
import PublishForm from "./PublishForm";
import styles from "@/app/admin/listings/listings-admin.module.css";

export const dynamic = "force-dynamic";
// 交網址給 FB／IG 那一步，對方會當場來抓檔，預設的 10 秒不夠
export const maxDuration = 60;

const META_AUTH = { href: "/api/admin/meta/auth", label: "重新綁定 Facebook／Instagram →" };
const TIKTOK_AUTH = { href: "/api/admin/tiktok/auth", label: "重新綁定 TikTok →" };

/** 讀不到狀態不要 500 —— 當成還不能勾，把原因印在那一列 */
async function loadTargets(): Promise<PublishTargets> {
  const unknown = (name: string, e: unknown): PublishTarget => ({
    ready: false,
    note: `讀不到 ${name} 的綁定狀態：${e instanceof Error ? e.message : String(e)}`,
  });
  let facebook: PublishTarget;
  let instagram: PublishTarget;
  try {
    const m = await getMetaPublishStatus();
    if (!m.bound) {
      facebook = instagram = { ready: false, note: "還沒綁定。到「留言收件匣」綁定 Facebook／Instagram 後，這裡就能勾。" };
    } else if (m.error) {
      facebook = instagram = { ready: false, note: `問不到這把授權有哪些權限：${m.error}`, action: META_AUTH };
    } else {
      facebook = m.canPostPage
        ? { ready: true, note: `粉專：${m.pageName}。直式、90 秒內的影片發成 Reels，其餘發成粉專的一般影片。` }
        : {
            ready: false,
            note: "還差一步：到 Meta 開發者後台把「pages_manage_posts」權限加進去（使用案例＋登入設定兩個地方），再按這裡重新綁定。",
            action: META_AUTH,
          };
      instagram = m.canPostIg
        ? { ready: true, note: `帳號：${m.igUsername ? "@" + m.igUsername : "已綁定"}。發成 Reels，同時出現在個人檔案的貼文牆。` }
        : !m.hasIg
          ? { ready: false, note: "這個粉專抓不到連結的 Instagram 專業帳號。", action: META_AUTH }
          : {
              ready: false,
              note: "還差一步：到 Meta 開發者後台把「instagram_content_publish」權限加進去（使用案例＋登入設定兩個地方），再按這裡重新綁定。",
              action: META_AUTH,
            };
    }
  } catch (e) {
    console.error("[video-publish] 讀 Meta 狀態失敗:", e);
    facebook = instagram = unknown("Facebook／Instagram", e);
  }

  let tiktok: PublishTarget;
  try {
    const t = await getTiktokPublishStatus();
    const draft = "是傳進你 TikTok App 的草稿匣：App 會跳通知，你點進去補說明、按發佈。";
    tiktok = !t.configured
      ? { ready: false, note: "網站上還沒有 TikTok App 的金鑰。" }
      : !t.bound
        ? { ready: false, note: "還沒綁定 TikTok。", action: { href: TIKTOK_AUTH.href, label: "綁定 TikTok →" } }
        : t.canUpload
          ? { ready: true, note: `帳號：${t.accountName || "已綁定"}。${draft}（24 小時內最多 5 支待發）` }
          : {
              ready: false,
              note: `還差一步：到 TikTok 開發者後台加「Content Posting API」產品與 video.upload 權限，再按這裡重新綁定。接上後${draft}`,
              action: TIKTOK_AUTH,
            };
  } catch (e) {
    console.error("[video-publish] 讀 TikTok 狀態失敗:", e);
    tiktok = unknown("TikTok", e);
  }
  return { facebook, instagram, tiktok };
}

/**
 * 從「短影音製作」帶成品過來（?vm=<專案編號>&v=<版號>）。網址只從我們自己的資料庫拿，不收外面傳進來的網址。
 * 找不到就當沒帶，表單照常讓他自己選檔。
 */
async function loadPreset(vm: unknown, v: unknown): Promise<{ url: string; fileName: string; title: string } | null> {
  if (typeof vm !== "string" || typeof v !== "string") return null;
  try {
    const project = await getMakerProject(vm);
    const version = project?.versions.find((x) => String(x.no) === v);
    if (!project || !version) return null;
    return { url: version.videoUrl, fileName: outputFileName(project, version, "video", version.videoUrl), title: project.name };
  } catch (e) {
    console.error("[video-publish] 讀短影音製作的成品失敗:", e);
    return null;
  }
}

export default async function VideoPublishPage({ searchParams }: { searchParams: Promise<{ vm?: string; v?: string }> }) {
  if (!process.env.AUTH_GOOGLE_ID || !process.env.AUTH_GOOGLE_SECRET) {
    return <AdminGateNotice kind="no_provider" />;
  }
  if (adminEmails().length === 0) return <AdminGateNotice kind="no_whitelist" />;
  const { email } = await getAdminCheckArgs();
  if (!email) redirect(`/api/auth/signin?callbackUrl=${encodeURIComponent("/admin/videos/publish")}`);
  if (!(await isCurrentUserAdmin())) return <AdminGateNotice kind="not_allowed" email={email} />;

  // 讀不到綁定狀態不要 500 —— 當成沒綁定，表單會灰掉並講下一步
  let channel: string | null = null;
  const targetsPromise = loadTargets();
  try {
    channel = (await getBoundChannel())?.title ?? null;
  } catch (e) {
    console.error("[video-publish] 讀 YouTube 綁定失敗:", e);
  }
  const targets = await targetsPromise;
  const { vm, v } = await searchParams;
  const preset = await loadPreset(vm, v);

  return (
    <main className={styles.page} style={{ background: CIS.bg, color: CIS.text, fontFamily: CIS.font }}>
      <div className={styles.shell}>
        <div className={styles.titleRow}>
          <div>
            <h1 className={styles.title}>
              <Icon name="video" size={25} />
              影片上架
            </h1>
            <p className={styles.subtitle} style={{ color: CIS.textMute }}>
              選一支剪好的影片、標題說明打一次，發到勾好的平台。每個平台的結果會印在它自己那一列。
            </p>
          </div>
          <Link className={styles.btn} style={{ borderColor: CIS.cardBorder, color: CIS.textSub }} href="/admin/videos">
            回影音後台
          </Link>
        </div>

        <PublishForm youtubeChannel={channel} targets={targets} preset={preset} />
      </div>
    </main>
  );
}
