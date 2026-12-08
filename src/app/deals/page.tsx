/**
 * /deals —— 成交實績（我成交過哪些社區＋逐筆明細）
 *
 * 2026-12-02 系統擁有者：比對全台房仲個人站的第三項。屋主在乎的是「你賣過我那個社區沒有」，
 * 後台 /admin/deals 每成交一件記一筆，這頁把它去識別化後放出來。
 *
 * 🔴 這頁是公開的：能出現的只有年月、行政區、社區名、遮到百萬位的總價（2026-12-08 起「我的角色」也不顯示）。
 *    規則在 lib/public-deals-text.ts（`toPublicDeal` 是唯一入口），資料層只讀那五欄。
 *    **不要在這頁另外查 deal_record。**
 *
 * 109～114 年只有每月件數、沒有明細，所以社區與明細都只從有逐筆建檔的年份算，頁面上要講明。
 * 版面沿用首頁那套（home.module.css 的 .page 定義配色變數）＋自己的 deals.module.css。
 */
import Link from "next/link";
import type { Metadata } from "next";
import { OG_IMAGE, OWNER, SITE_URL, SOCIAL } from "@/config/owner";
import BreadcrumbJsonLd from "@/app/_ui/BreadcrumbJsonLd";
import SiteNav from "@/app/_ui/SiteNav";
import SocialLinks from "@/app/_ui/SocialLinks";
import SiteFooter from "@/app/_ui/SiteFooter";
import { Icon, StatCards } from "@/app/_ui/TrackRecord";
import { getCommunityPhotos } from "@/lib/community-photos";
import { normalizeName } from "@/lib/project-match";
import { getPublicDeals } from "@/lib/public-deals";
import { communityStats, dealPlaceText, districtCounts, groupByMonth } from "@/lib/public-deals-text";
import { listPublishedReports } from "@/lib/project-reports";
import { getTrackRecord } from "@/lib/track-record";
import { trackPeriodText, type TrackTile } from "@/lib/track-record-text";
import home from "../home.module.css";
import css from "./deals.module.css";

const TITLE = `成交實績｜台中海線房仲${OWNER.name}｜梧棲・清水・沙鹿成交社區`;
const DESCRIPTION = `${OWNER.name}在台中海線梧棲、清水、沙鹿、龍井成交過的社區與逐筆成交紀錄。每一筆都是本人經手，不列門牌與客戶資料。想知道您的社區我賣過沒有，這裡查得到。`;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: TITLE,
  description: DESCRIPTION,
  keywords: ["梧棲房仲成交", "清水房仲成交", "沙鹿房仲成交", "台中海線房仲推薦", "成交實績", OWNER.name],
  robots: { index: true, follow: true },
  alternates: { canonical: "/deals" },
  openGraph: {
    type: "website",
    url: `${SITE_URL}/deals`,
    title: TITLE,
    description: DESCRIPTION,
    siteName: `${OWNER.name}｜台中海線房仲`,
    images: [OG_IMAGE],
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [OG_IMAGE.url] },
};

/** 後台補登成交後最慢一小時跟上 */
export const revalidate = 3600;

export default async function DealsPage() {
  // 連線池只有 3 條：循序查
  const deals = await getPublicDeals();
  const record = await getTrackRecord();
  // 社區大樓外觀照（他在後台 /admin/deals「社區外觀照」分頁傳的；沒傳的社區維持圖示）
  const photos = await getCommunityPhotos();
  const reportIds = new Set((await listPublishedReports()).map((r) => r.projectId));

  const communities = communityStats(deals);
  const months = groupByMonth(deals);
  const districts = districtCounts(deals);
  // 有逐筆明細的年份（民國），舊到新
  const detailYears = [...new Set(deals.map((d) => d.roc))].sort((a, b) => a - b);
  const sinceYear = detailYears[0];
  const legacyOnly = record ? record.total - deals.length : 0;

  const tiles: TrackTile[] = [];
  if (record) tiles.push({ key: "total", value: record.total, unit: "件", label: "累計成交", note: trackPeriodText(record) });
  if (communities.length) {
    tiles.push({ key: "community", value: communities.length, unit: "個", label: "成交過的社區", note: `民國 ${sinceYear} 年起逐筆記錄` });
  }
  if (deals.length) tiles.push({ key: "detail", value: deals.length, unit: "件", label: "逐筆明細", note: "在這一頁往下看" });

  return (
    <div className={home.page}>
      <BreadcrumbJsonLd items={[{ name: "成交實績", href: "/deals" }]} />
      <header className={home.header}>
        <div className={home.navWrap}>
          <Link href="/" className={home.brand}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className={home.brandLogo} src="/kaixing-mark.png" alt="凱心成家" width={40} height={40} />
            <span>
              凱心成家
              <small className={home.brandSub}>{OWNER.company} 台中海線房仲</small>
            </span>
          </Link>
          <SiteNav variant="sub" />
          <div className={home.navCta}>
            <Link className={`${home.btn} ${home.btnPrimary} ${home.btnSm}`} href="/card/booking">
              線上預約
            </Link>
          </div>
        </div>
        <div className={home.headerSocial}>
          <SocialLinks variant="bar" align="start" compact className={home.headerSocialBar} />
        </div>
      </header>

      {/* 一定要放在 <header> 外面（header 的 backdrop-filter 會把 fixed 子元素關在裡面） */}
      <SocialLinks variant="float" />

      <main>
        <section className={home.section}>
          <div className={`${home.container} ${home.center} ${home.stickyTitleWrap}`}>
            <span className={home.eyebrow}>CLOSED DEALS</span>
            <h1 className={home.sectionTitle}>成交實績</h1>
          </div>
          <div className={`${home.container} ${home.center}`}>
            <p className={home.sectionDesc}>
              您的社區我賣過沒有？這裡列的每一筆都是我本人經手成交的案件。
              為了保護買賣雙方，不列門牌、樓層與客戶資料，總價只講到百萬位。
            </p>
          </div>

          {tiles.length > 0 && (
            <div className={home.container}>
              <StatCards tiles={tiles} headline="賣過的社區，我最清楚它的行情" label="成交實績數字" />
              {districts.length > 0 && (
                <ul className={css.districts} aria-label={`民國 ${sinceYear} 年起各行政區成交件數`}>
                  {districts.map((d) => (
                    <li key={d.district} className={css.districtChip}>
                      <span aria-hidden="true">📍</span>
                      {d.district}
                      <strong>{d.count}</strong>件
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* ── 成交過的社區 ── */}
          {communities.length > 0 && (
            <>
              <div className={`${home.container} ${home.center} ${home.aboutBlock}`}>
                <h2 className={home.aboutSubTitle}>我成交過的社區</h2>
                <p className={home.sectionDesc}>
                  民國 {sinceYear} 年起逐筆記錄的成交，共 {communities.length} 個社區。件數多的排前面。
                </p>
              </div>
              <div className={home.container}>
                <ul className={css.commGrid}>
                  {communities.map((c) => {
                    const photo = photos[normalizeName(c.name)];
                    return (
                    <li key={c.name} className={`${css.commCard} ${c.count >= 3 ? css.commCardHot : ""} ${photo ? css.commCardPhoto : ""}`}>
                      {photo ? (
                        <div className={css.commPhoto}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={photo} alt={`${c.name} 社區外觀`} loading="lazy" decoding="async" />
                        </div>
                      ) : (
                        <span className={css.commIcon}>
                          <Icon name="community" />
                        </span>
                      )}
                      <span className={css.commCount}>
                        <b>{c.count}</b>戶
                      </span>
                      <h3 className={css.commName}>{c.name}</h3>
                      <p className={css.commMeta}>
                        {c.district ? `${c.district}・` : ""}最近一次 {c.lastRoc} 年 {c.lastMonth} 月
                      </p>
                      {/* 2026-12-08 他指定：「屋主委託我賣的」這行與明細的角色標籤都不要顯示（角色不對外講） */}
                      {c.projectId ? (
                        <div className={css.commLinks}>
                          <Link href={`/map?project=${encodeURIComponent(c.projectId)}`}>在建案地圖看 →</Link>
                          {reportIds.has(c.projectId) ? <Link href={`/map/report/${encodeURIComponent(c.projectId)}`}>社區報告書 →</Link> : null}
                        </div>
                      ) : null}
                    </li>
                    );
                  })}
                </ul>
              </div>
            </>
          )}

          {/* ── 逐筆明細 ── */}
          {months.length > 0 && (
            <>
              <div className={`${home.container} ${home.center} ${home.aboutBlock}`}>
                <h2 className={home.aboutSubTitle}>逐筆成交明細</h2>
                <p className={home.sectionDesc}>民國 {sinceYear} 年起，新的在上面。</p>
              </div>
              <div className={home.container}>
                <ol className={css.timeline}>
                  {months.map((g) => (
                    <li key={`${g.roc}-${g.month}`} className={css.month}>
                      <div className={css.monthHead}>
                        <span className={css.monthDot} aria-hidden="true" />
                        <h3 className={css.monthTitle}>
                          {g.roc} 年 {g.month} 月
                        </h3>
                        <span className={css.monthCount}>{g.deals.length} 件</span>
                      </div>
                      <ul className={css.dealList}>
                        {g.deals.map((d, i) => (
                          <li key={i} className={css.deal}>
                            <span className={css.dealPlace}>
                              <strong className={d.community ? "" : css.dealPlaceMuted}>{dealPlaceText(d)}</strong>
                              {d.district ? <small>{d.district}</small> : null}
                            </span>
                            <span className={css.dealPrice}>{d.priceText || "—"}</span>
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ol>
                <p className={css.note}>
                  {legacyOnly > 0 && record
                    ? `民國 ${record.since.roc}～${sinceYear - 1} 年另有 ${legacyOnly} 件成交，當時只留每月件數、沒有逐筆明細，所以沒有列在上面。`
                    : null}
                  總價只標到百萬位（例：12XX 萬＝一千兩百多萬）；沒有社區名稱的透天、土地等物件只標行政區。
                </p>
              </div>
            </>
          )}

          {deals.length === 0 && (
            <div className={`${home.container} ${home.center} ${home.aboutBlock}`}>
              <p className={home.sectionDesc}>成交明細暫時讀不到，請稍後再試，或直接來電 {OWNER.phone}。</p>
            </div>
          )}

          {/* ── 下一步 ── */}
          <div className={home.container}>
            <div className={css.cta}>
              <h2 className={css.ctaTitle}>沒看到您的社區？一樣可以問我</h2>
              <p className={css.ctaDesc}>
                上面只是有逐筆紀錄的那幾年。十五年來海線四區的社區我大多帶看或賣過，
                先算一下行情，再請我本人看一次，不用先簽委託、也不收費。
              </p>
              <div className={css.ctaBtns}>
                <Link className={`${home.btn} ${home.btnPrimary}`} href="/estimate">
                  先算我的房子行情
                </Link>
                <a className={`${home.btn} ${home.btnLine}`} href={SOCIAL.line} target="_blank" rel="noopener noreferrer">
                  加LINE：@a8865
                </a>
                <Link className={`${home.btn} ${css.ctaGhost}`} href="/card/booking">
                  線上預約諮詢
                </Link>
              </div>
            </div>
            <div className={home.center}>
              <Link href="/about" className={home.aboutBackLink}>
                ← 關於我
              </Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
