/**
 * / — 黃瑋凱個人官網首頁
 * 預約區塊直接導到本站的線上預約系統 /card/booking，不再只丟 LINE。
 */
import type { Metadata } from "next";
import Link from "next/link";
import { OWNER, SOCIAL, SITE_URL } from "@/config/owner";
import { AREAS } from "@/config/profile";
import { HOME_FEATURED_COUNT } from "@/config/listings";
import { ROLE_LIST } from "@/config/roles";
// 免費小工具的七顆連結（首頁只放入口，完整卡片在 /tools；清單跟那頁共用這一份）
import { TOOLS } from "@/config/tools";
import ToolDock from "@/app/_ui/ToolDock";
import { getPublicListings, sortByPrice } from "@/lib/listings";
import { getPublicVideos, CATEGORY_META } from "@/lib/videos";
import { getDistrictStats, latestSuccessfulSync } from "@/lib/lvr";
import { getTrackRecord } from "@/lib/track-record";
import { periodTextForDisplay } from "@/lib/lvr-parse";
// 影片卡片的播放鈕與分類標籤跟 /videos 共用同一份樣式
import vid from "./videos/videos.module.css";
// 常見問題的手風琴，跟 /faq 頁同一份（題目在 src/config/faq.ts）
import FaqList from "@/app/_ui/FaqList";
import styles from "./home.module.css";
import SiteNav from "@/app/_ui/SiteNav";
import RoleButtons from "@/app/_ui/RoleButtons";
import WordRotator from "@/app/_ui/WordRotator";
import ServiceCarousel from "@/app/_ui/ServiceCarousel";
import SocialLinks from "@/app/_ui/SocialLinks";
import SectionWave from "@/app/_ui/SectionWave";
import HomePopups from "@/app/_ui/HomePopups";
import { TrackRecordStrip } from "@/app/_ui/TrackRecord";
// 卡片樣式與卡片本體跟 /listings 共用同一份，改一處兩邊都會變
import lst from "./listings/listings.module.css";
import FeaturedTitle from "./listings/FeaturedTitle";
import ListingCard from "./listings/ListingCard";
import VisitCounter from "./_visits/VisitCounter";

// 標題只放三項最有搜尋量的 —— <title> 太長會被 Google 截掉，五項塞不下。
// 完整五項寫在下面的 description 裡。
const TITLE = `台中海線房仲${OWNER.name}｜買賣租賃・稅費諮詢・市場分析｜沙鹿梧棲清水龍井`;
const DESCRIPTION = `${OWNER.name}，${OWNER.company}梧棲新市鎮旗艦店副店長，112、113、114年連續三年榮獲年度千萬經紀人。深耕台中海線沙鹿、梧棲、清水、龍井，提供買賣租賃、資金配置規劃、稅費諮詢、市場分析、裝潢資源媒合一站式服務，歡迎線上預約或加LINE諮詢。`;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "台中海線房仲",
    "沙鹿房仲",
    "沙鹿買房",
    "梧棲房仲",
    "清水房仲",
    "龍井房仲",
    OWNER.name,
    OWNER.company,
    "海線房價行情",
    "房產稅費諮詢",
    "千萬經紀人",
  ],
  authors: [{ name: OWNER.name }],
  robots: { index: true, follow: true },
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "zh_TW",
    title: `台中海線房仲${OWNER.name}｜買賣租賃・稅費諮詢・市場分析`,
    description:
      "112、113、114年連續三年年度千萬經紀人。深耕台中海線沙鹿、梧棲、清水、龍井，提供買賣租賃、資金配置規劃、稅費諮詢、市場分析、裝潢資源媒合一站式服務。",
    url: "/",
    siteName: `${OWNER.name}｜台中海線房仲`,
    /* 分享預覽圖（LINE／FB／Threads 的連結卡）。2026-09-09 系統擁有者貼 Threads 的截圖：直式形象照被平台
       橫裁成 1.91:1，頭整個不見。改成專門做的 1200×630：整個人置中、頭完整露出、兩側用同一張圖模糊補滿
       （_photos_original 的原檔做的，不進 repo）。⚠️ 換圖一定要新檔名，平台會照網址快取好幾天。 */
    images: [{ url: "/og-home-2026-09.jpg", width: 1200, height: 630, alt: `${OWNER.name}形象照（台中海線房仲）` }],
  },
  twitter: {
    card: "summary_large_image",
    title: `台中海線房仲${OWNER.name}｜買賣租賃・稅費諮詢・市場分析`,
    description: "112、113、114年連續三年年度千萬經紀人。深耕台中海線沙鹿、梧棲、清水、龍井。",
    images: ["/og-home-2026-09.jpg"],
  },
};



/**
 * 服務項目。2026-08-23 系統擁有者拍板：從三項擴成五項。
 *
 * ⚠️ 文案避開「保證」「一定」「增值」這類字眼 —— 不動產廣告不能給報酬承諾。
 *    原本「資產配置」寫的是「兼顧長期資產增值」，改名成「資金配置規劃」時
 *    一併改成談「買得起的價格帶」，不談增值。
 *
 * ⚠️ 卡片數量改變時記得看一眼版面：.serviceGrid 是「最後一排置中」的排法，
 *    3 或 6 張會剛好填滿，4、5 張最後一排會置中，不會靠左留一個洞。
 */
/** 服務卡。`links` 是卡片底下的藥丸（可選）—— 2026-10-20 起沒有任何一張卡在用，型別留著讓渲染那段過得了 tsc */
type Service = {
  icon: string;
  title: string;
  desc: string;
  tag: string;
  links?: { label: string; href: string }[];
};

const SERVICES: Service[] = [
  {
    icon: "🏘️",
    title: "買賣／租賃",
    desc: "買、賣、出租、找租屋都能處理。從帶看議價到過戶點交，每一步先說清楚。",
    tag: "Sales & Leasing",
    /**
     * 🚫 2026-10-20 系統擁有者：「這個區域不要再顯示紅框內三個內容，請移除」——
     * 卡上原本的三顆藥丸（買方流程／賣方流程／常見問題，2026-09-29 與 10-20 加的）全部拿掉。
     * /buy、/sell、/faq 的首頁入口改成下面「常見問題」區塊（#faq，影音專區下方）：兩題答案底下就是連過去的藥丸。
     * `links` 欄位的渲染機制留著（下面 service.links 那段），哪天要放回來只要在這裡加陣列。
     */
  },
  {
    icon: "💰",
    title: "資金配置規劃",
    desc: "把自備款、貸款成數與每月負擔一起算出來，抓出真正買得起的價格帶。",
    tag: "Financial Planning",
  },
  {
    icon: "🧾",
    title: "稅費諮詢",
    desc: "房地合一稅、契稅、代書費先算清楚，不多繳不該繳的稅。站上就能自己試算。",
    tag: "Tax Consulting",
  },
  {
    icon: "📊",
    title: "市場分析",
    desc: "用實價登錄與海線在地成交行情，告訴您這個價格合不合理，出價訂價都有依據。",
    tag: "Market Analysis",
  },
  {
    icon: "🛠️",
    title: "裝潢資源媒合",
    desc: "簡易裝潢建議與資源媒合，用最合適的預算讓房子呈現最好的樣貌。",
    tag: "Renovation",
  },
];

/* 品牌 banner 手機版的四項服務 —— 字照 public/banner-wide.jpg 右半畫的那四個圖示寫（手機把圖的右半切掉，改用這排真的字）。
   path 是 24×24 的線條圖示。換圖時這裡要跟著對。 */
const BANNER_SERVICES = [
  { title: "買賣房屋", sub: "實現成家夢想", path: "M3 11.5 12 4l9 7.5M5.5 10v9.5h13V10M10 19.5v-5h4v5" },
  { title: "租屋服務", sub: "安心找到好屋", path: "M8 18.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM10.6 12.4 19.5 3.5M16 7l2.5 2.5M13.5 9.5l2 2" },
  { title: "稅費諮詢", sub: "專業規劃節稅", path: "M7 3.5h7l4 4V20.5H7zM14 3.5v4h4M10 12h5M10 15.5h5" },
  { title: "全程陪伴", sub: "協助完成需求", path: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3.5 19.5c0-3 2.5-5 5.5-5s5.5 2 5.5 5M16 11a2.5 2.5 0 1 0 0-5M17 14.7c2 .5 3.5 2.2 3.5 4.8" },
] as const;

/* 免費小工具的清單（TOOLS）跟房屋地產資訊網（INFO_SITES）2026-11-11 搬到 config/tools.ts ——
   首頁只放入口，完整的卡片、免責、政府網站都在 /tools 分頁。新增工具去那個檔改，這裡會跟著變。 */

/* hero 三顆按鈕底下的「我是屋主／我是買方」兩顆分流按鈕：字、圖示、目的地都在 config/roles.ts（ROLE_LIST），
   連進去的 /owner、/buyer 頁面也讀同一份。2026-10-26 系統擁有者：「在紅框處做兩個按鈕，我是屋主 / 我是買方」，
   同日指定兩頁各放兩顆工具按鈕（見 roles.ts 檔頭）。 */

/**
 * 首頁大標「房產找瑋凱 ○○○○○」後面輪播的詞（2026-12-07）。
 * 第一個一定是「安心不踩雷」—— 那是他的招牌標語，伺服器渲染、搜尋引擎與讀屏讀到的都是這一個。
 * 後面三個是做動態時補的（他只指定了效果、沒給詞），他還沒逐一點頭，要換直接改這裡。
 * ⚠️ 都是五個字：遮罩寬度照最長的詞，長短不一會讓短的那個右邊空一塊。
 * ⚠️ 不動產廣告用語：不寫「保證」「一定」「最」「第一」。
 */
const HERO_WORDS = ["安心不踩雷", "買賣都放心", "行情講明白", "稅費算清楚"] as const;

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "RealEstateAgent",
  name: OWNER.name,
  image: `${SITE_URL}/profile-2026-09.jpg`,
  url: SITE_URL,
  telephone: "+886-909-787-865",
  areaServed: AREAS.map((area) => ({ "@type": "Place", name: `台中市${area.name}` })),
  address: {
    "@type": "PostalAddress",
    addressLocality: "台中市",
    addressRegion: "台中市",
    addressCountry: "TW",
  },
  award: "112、113、114年連續三年年度千萬經紀人",
  makesOffer: SERVICES.map((service) => ({
    "@type": "Offer",
    itemOffered: { "@type": "Service", name: service.title },
  })),
  /**
   * sameAs ＝ 「這些帳號跟這個網站是同一個人」。Google 靠它把社群累積的信任
   * 併回官網，也是知識面板抓社群連結的來源。
   *
   * ⚠️ `filter(Boolean)` 不能拿掉 —— `SOCIAL` 沒填的欄位是空字串，
   *    空字串進到 sameAs 會變成無效的結構化資料，Search Console 會報錯。
   */
  sameAs: [SOCIAL.line, SOCIAL.fb, SOCIAL.ig, SOCIAL.threads, SOCIAL.yt, SOCIAL.tiktok].filter(Boolean),
};

/**
 * 物件在資料庫裡，但首頁仍然是「靜態產生 ＋ 定時重生」——首頁不能為了讀物件變慢。
 * 後台存檔時會 revalidatePath("/")，所以改完立刻生效；下面的秒數只是保險。
 */
export const revalidate = 300;

/** 中秋祝福影片彈窗（_ui/MidAutumnVideoPopup.tsx）要不要出現：2026-09-24 系統擁有者改口
 *  「現在開始」（原訂 9/25 00:00），所以沒有下限，只看有沒有超過 09-27 23:59（台北時間，
 *  固定 +8，同 taipeiStamp() 邏輯）。首頁 revalidate=300 秒，所以結束最晚會晚 5 分鐘生效，
 *  不用回來手動關。算好的結果當 prop 傳給客戶端元件，不在瀏覽器裡重算（訪客的時鐘不可信）。 */
function isMidAutumnWindow(now: Date = new Date()): boolean {
  const taipei = new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 19).replace("T", " ");
  return taipei <= "2026-09-27 23:59:59";
}

export default async function HomePage() {
  const [rawListings, videos, lvrSync] = await Promise.all([getPublicListings(), getPublicVideos(), latestSuccessfulSync()]);
  // 首頁「海線最新實價登錄」那一區的數字。同步還沒跑過（null）或讀不到（回空統計）就只畫標題與按鈕。
  const lvrStats = lvrSync ? await getDistrictStats(lvrSync.batch) : null;
  const lvrFresh = lvrStats ? lvrStats.districts.reduce((s, d) => s + d.fresh, 0) : 0;
  // 實績數字（hero 最底下那一排）。讀不到回 null，那一排少兩格件數、不畫 0。循序查：連線池只有 3 條。
  const trackRecord = await getTrackRecord();
  /**
   * 2026-09-25 系統擁有者拍板：首頁精選好案前 HOME_FEATURED_COUNT 筆改成價格由低到高，
   * 推翻 9/18「首頁維持後台手動排序、不被最便宜的牽著走」那條——他確認要真的推翻，
   * 首頁前三筆現在就是目前在賣裡最便宜的三筆。跟 /listings 同一套 sortByPrice()，
   * 不動 getPublicListings() 本身（LINE 機器人與地圖建案比對還吃它的原始順序）。
   */
  const listings = sortByPrice(rawListings, (item) => item.price);
  /* 首頁只放三支最新的（2026-09-07 系統擁有者指定）。「最新」看 publishedAt（YYYY-MM-DD 字串，
     直接比大小），跟 /videos 側欄「最新影片」同一個定義；一支都沒有就整個區塊不出現。 */
  const latestVideos = [...videos].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, 3);
  return (
    <div className={styles.page}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <header className={styles.header}>
        <div className={styles.navWrap}>
          <a href="#top" className={styles.brand}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className={styles.brandLogo}
              src="/kaixing-mark.png"
              alt="凱心成家"
              width={40}
              height={40}
            />
            <span>
              凱心成家
              <small className={styles.brandSub}>
                {OWNER.company} 台中海線房仲
              </small>
            </span>
          </a>
          {/* ⚠️ 項目與順序是 2026-08-26 系統擁有者親自指定的，不要「順手」重排。
              清單本身在 `_ui/SiteNav.tsx` 的 ITEMS —— 桌機那一條與手機的漢堡選單
              都從那一份長出來，六個公開頁共用。**改字或加項目只改那一個地方。**
              （2026-08-27 之前這裡是一條寫死的 <ul>，子頁沒有導覽列就是因為它只在首頁。） */}
          <SiteNav variant="home" />
          <div className={styles.navCta}>
            <a className={`${styles.btn} ${styles.btnOutline} ${styles.btnSm} ${styles.navCtaPhone}`} href={`tel:${OWNER.phoneRaw}`}>
              📞 {OWNER.phone}
            </a>
            <Link className={`${styles.btn} ${styles.btnPrimary} ${styles.btnSm}`} href="/card/booking">
              線上預約
            </Link>
          </div>
        </div>
      </header>

      {/* 🚫 首頁不放右側固定的社群直排（子頁有）。2026-09-03 系統擁有者看過線上後指定：
          「首頁的側邊條不出現，出現在子頁就好」—— 首頁 banner 右上已經有藥丸，
          右緣再一條直排跟形象照擠在同一側。要放回來就 <SocialLinks variant="float" />，
          放在 <header> 外面（header 的 backdrop-filter 會把 fixed 子元素關在 header 裡）。 */}
      {/* 📇 彈跳名片＋🎑 中秋祝福影片彈窗：2026-09-24 系統擁有者指定順序「先跳出影片再跳出名片」，
          影片關閉後名片才掛載，排序邏輯在 _ui/HomePopups.tsx（細節見該檔頭）；名片本體沒改，
          細節見 _ui/CardPopup.tsx。只放首頁。要放在 <header> 外面（header 的 backdrop-filter
          會把 fixed 子元素關在 header 裡）。isMidAutumnWindow() 在伺服器端算好結果才傳進去，
          客戶端不重算時間。 */}
      <HomePopups midAutumnActive={isMidAutumnWindow()} />
      <main id="top">
        {/* ---------------- 品牌 banner（2026-09-08 系統擁有者指定放在自我介紹的上方） ----------------
            他要的是「強調我是服務台中海線的房產規劃專家」。同日改到第四版（每版都是他看過線上後指定）：
            v1 左字右直式圖 → v2 藍綠色塊＋寬圖滿版貼底 → v3 拿掉色塊、收進 1080 框、底 #FFFAF4
            → v4（現在，他在截圖上畫的）：「打 X 的地方移除（📍標籤、線上預約諮詢按鈕），
              4 平台資訊往下移，左邊文字改為置中呈現，圖片透明度再調低一點」。
            → 只剩標題＋一句，置中；社群藥丸移到圖的正上方、靠右（他畫的位置），下緣疊在圖已經
              融進底色的天空上；圖整張 opacity .85（把「透明度再調低」當成「再淡一點」；
              他若要的是相反，改 .bannerArtImg 的 opacity 就好）。
            預約入口：banner 沒有了，header 右上的「線上預約」跟下面 hero 的按鈕都還在。
            圖檔 public/banner-wide.jpg（他給的寬版，2061×503，已切掉原圖上下白邊；圖上的字、
            四個圖示、黃按鈕都是畫上去的、不能點）。要換圖直接換檔：桌機在 1080 框裡等比，
            手機是 200px 高的 cover、對準左邊 22%。
            ⚠️ 這裡的標題刻意用 <p> 不用 <h1>／<h2>：頁面唯一的 h1 是下面 hero 的「房產找瑋凱」，
               banner 在它前面放 h2 會讓大綱順序倒過來。 */}
        <section className={styles.banner} aria-label="台中海線房產規劃專家">
          <div className={styles.bannerFrame}>
            <div className={styles.bannerInner}>
              <p className={styles.bannerTitle}>
                台中海線的
                <br />
                房產規劃專家
              </p>
              <p className={styles.bannerLead}>
                沙鹿・梧棲・清水・龍井｜買房、賣房、資金配置、稅費，一次幫你規劃到位。
              </p>
              {/* 手機專用的四項服務（860px 以下才出現）。2026-12-08 系統擁有者：「手機呈現會卡到兩邊的圖片，
                  重新設計適合手機觀看的樣子」—— 寬圖在手機只留左半（一家人＋那句話，剛好切在圖示前面），
                  圖上右半畫的四個圖示改成這一排真的字，手機上才看得清楚。字照圖上的寫。
                  圖上那顆黃按鈕本來就不能點，手機不重做（下面 hero 就有預約與分流按鈕）。 */}
              <ul className={styles.bannerServices} aria-label="服務項目">
                {BANNER_SERVICES.map((sv) => (
                  <li key={sv.title}>
                    <span className={styles.bannerServiceIcon} aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                        <path d={sv.path} />
                      </svg>
                    </span>
                    <strong>{sv.title}</strong>
                    <small>{sv.sub}</small>
                  </li>
                ))}
              </ul>
              {/* 社群藥丸（FB／IG／YT／TikTok）。文案在 SocialLinks.tsx、網址在 owner.ts，這裡只管位置。
                  所有寬度都在第一屏：桌機在圖的正上方靠右，860px 以下置中。 */}
              <div className={styles.bannerSocial}>
                <SocialLinks variant="bar" align="center" />
              </div>
            </div>
            {/* 寬圖。上緣＋左右的漸層在 .bannerArt::before（同底色蓋過去，不是 mask）。
                下面 hero 頂端的白弧會蓋掉它最底下 56px（那裡只是樹叢，圖裡的黃按鈕在弧上面）。 */}
            <div className={styles.bannerArt}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className={styles.bannerArtImg}
                src="/banner-wide.jpg"
                alt="一家人望著台中的天際線——不只是交易，而是人生的下一個家；專業・誠信・用心・陪你成家"
                width={2061}
                height={503}
                loading="eager"
                fetchPriority="high"
              />
            </div>
          </div>
        </section>

        {/* ---------------- HERO ---------------- */}
        <section className={`${styles.hero} ${styles.band} ${styles.bandWhite}`} aria-label={`${OWNER.name}個人形象介紹`}>
          {/* hero 頂端的白弧蓋在上面 banner 寬圖的最底下 56px */}
          <SectionWave flip />
          {/* 社群藥丸 2026-09-08 搬到上面的 banner 了（系統擁有者：「把四大平台移到 banner 處」）。
              它當初放在 hero 最上面的理由（手機第一屏一定要看得到）banner 一樣符合。
              同日拿掉這裡的「台中海線資產配置專家」標籤 —— banner 已經在講同一件事，第二段再出現是重複。 */}
          <div className={styles.heroInner}>
            <div>
              <h1 className={styles.heroTitle}>
                {/* 2026-12-07 後面那個詞改成遮罩換詞（_ui/WordRotator.tsx），詞在上面的 HERO_WORDS */}
                <span>房產找瑋凱</span> <WordRotator words={HERO_WORDS} className={styles.accent} />
              </h1>
              <p className={styles.heroRole}>
                {/* 太平洋房屋 logo。owner.ts 的 companyLogo 沒填就整個不出現，不會破圖 */}
                {OWNER.companyLogo && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    className={styles.heroRoleLogo}
                    src={OWNER.companyLogo}
                    alt={OWNER.company}
                    /* 寫死原圖尺寸讓瀏覽器先把位置留好，圖載進來時整行不會跳。
                       實際顯示尺寸由 CSS 的 height:1.35em 決定，這兩個值只是比例來源。 */
                    width={287}
                    height={286}
                  />
                )}
                {OWNER.title}
              </p>
              {/* 自我介紹三段。2026-09-07 系統擁有者親自改寫（取代原本的一句 tagline＋六句 icon 清單），
                  文案照他給的原文一字不改；只有「連續三年獲得千萬經紀人的肯定」他指定加粗、變黑。
                  ⚠️ 文案是他寫的，要改內容先問他。 */}
              <div className={styles.heroStory}>
                <p>
                  我從二十歲踏入房仲業，這是我人生中的第一份工作，也是至今唯一的一份。十五年來，我專注在不動產這一件事上，
                  <strong>連續三年獲得千萬經紀人的肯定</strong>，更重要的是，我親眼見證了一組又一組家庭在這裡圓夢的故事。
                </p>
                <p>
                  {/* 「買房、賣房、資產配置」他指定 #4a86e8＋底線。藍字加底線就是連結的長相，
                      不給目標客戶會點了沒反應，所以接到本頁的「服務項目」區塊。 */}
                  <a href="#services" className={styles.heroStoryLink}>買房、賣房、資產配置</a>
                  ，每一個決定都牽動一個家的未來。我相信自己能陪您把每一步都走對——不只是成交，更要讓您成交得安心。
                </p>
                {/* 第三段他指定整句 #ff0000 */}
                <p className={styles.heroStoryRed}>說到做到，是我對客戶的承諾；負責到底，是我為您的夢想把關的態度。</p>
              </div>
              <div className={styles.heroBadges}>
                <span className={styles.heroBadge}>🏆 112・113・114年連續三年千萬經紀人</span>
                <span className={styles.heroBadge}>📍 服務區域：沙鹿・梧棲・清水・龍井</span>
              </div>
              <div className={styles.heroCta}>
                <Link className={`${styles.btn} ${styles.btnPrimary}`} href="/card/booking">
                  立即線上預約
                </Link>
                <a className={`${styles.btn} ${styles.btnLine}`} href={SOCIAL.line} target="_blank" rel="noopener noreferrer">
                  加LINE：@a8865
                </a>
                <a className={`${styles.btn} ${styles.btnOutline}`} href={`tel:${OWNER.phoneRaw}`}>
                  📞 {OWNER.phone}
                </a>
              </div>
              {/* 我是屋主／我是買方 → /owner、/buyer（內容見 config/roles.ts） */}
              <RoleButtons items={ROLE_LIST.map((r) => ({ path: r.path, label: r.label, icon: r.icon }))} />
            </div>
            <div className={styles.heroPhotoWrap}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className={styles.heroPhoto}
                src="/profile-2026-09.jpg"
                alt={`${OWNER.name}－${OWNER.company}梧棲新市鎮旗艦店副店長形象照`}
                width={320}
                height={400}
              />
              <span className={styles.heroPhotoTag}>千萬經紀人・{OWNER.name}</span>
            </div>
          </div>
          {/* 實績數字：年資／累計成交／千萬經紀人／單年最高。2026-12-01 系統擁有者：比對全台房仲個人站後的第一項
              ——全站原本只有「連續三年千萬經紀人」一句。件數從後台成交紀錄算，每格都印起訖年月（_ui/TrackRecord.tsx）。 */}
          <TrackRecordStrip record={trackRecord} />
        </section>

        {/* ---------------- 海線最新實價登錄（獨立區塊） ----------------
            2026-09-30 系統擁有者：「把這個單獨列出在首頁」，同日再指定「改放首頁配房上面」——
            從服務項目／免費小工具之間移到這裡，變成 hero 之後、「自動配對找房」之前的第一個下滑區塊。
            直接帶內政部最新一期的真實數字（四區近 6 個月單價中位數＋本期新增），不用點進去就先看到行情。
            白底、不放弧：接在 hero（白）後面當它的延續，首頁色序照 9/07 拍板不動（見下面 .matchBand 那段註解）。
            ⚠️ 文案只能寫「內政部最新一期」—— 內政部每月 1、11、21 日才發布，不是每日（見 lib/lvr-parse.ts 檔頭）。
            資料讀不到（同步還沒跑、資料庫抽風）就只畫標題與按鈕，不畫一排 0。 */}
        <section id="lvr" className={styles.lvrBand} aria-label="海線最新實價登錄">
          <div className={styles.lvrCard}>
            <div className={styles.lvrHead}>
              <div>
                <span className={styles.matchTag}>📈 海線成交行情</span>
                <h2 className={styles.matchTitle}>梧棲・清水・沙鹿・龍井 最新實價登錄</h2>
                <p className={styles.matchDesc}>
                  {lvrSync ? (
                    <>
                      內政部最新一期：{periodTextForDisplay(lvrSync.periodText) || lvrSync.batch}。
                      {lvrFresh ? `本期四區新增 ${lvrFresh} 筆成交。` : ""}
                      點行政區看那一區每一筆的成交日、門牌、坪數、總價與每坪單價。
                    </>
                  ) : (
                    "每天自動同步內政部最新一期的成交：成交日、門牌、坪數、總價與每坪單價一次看，先知道周圍行情，再談價格才有依據。"
                  )}
                </p>
              </div>
              <Link className={`${styles.btn} ${styles.btnPrimary} ${styles.matchBtn}`} href="/lvr">
                看全部成交明細
              </Link>
            </div>

            {lvrStats && lvrStats.totalDeals > 0 ? (
              <div className={styles.lvrGrid}>
                {lvrStats.districts.map((d) => (
                  <Link key={d.district} href={`/lvr?area=${encodeURIComponent(d.district)}`} className={styles.lvrTile}>
                    <div className={styles.lvrTileHead}>
                      <strong>{d.district}</strong>
                      {d.fresh ? <span className={styles.lvrFresh}>本期 +{d.fresh}</span> : null}
                    </div>
                    <div className={styles.lvrTileCount}>近 {lvrStats.months} 個月 {d.count} 筆成交</div>
                    <dl className={styles.lvrRows}>
                      <div>
                        <dt>大樓／華廈</dt>
                        <dd>{d.aptMedian !== null ? `${d.aptMedian} 萬/坪` : <small>樣本不足</small>}</dd>
                      </div>
                      <div>
                        <dt>透天</dt>
                        <dd>{d.houseMedian !== null ? `${d.houseMedian} 萬/坪` : <small>樣本不足</small>}</dd>
                      </div>
                      <div>
                        <dt>預售屋</dt>
                        <dd>{d.presaleMedian !== null ? `${d.presaleMedian} 萬/坪` : <small>樣本不足</small>}</dd>
                      </div>
                    </dl>
                  </Link>
                ))}
              </div>
            ) : null}

            <p className={styles.lvrNote}>
              中位數只算有單價、備註沒有親友／法拍等特殊註記的成交；透天的每坪單價含土地，跟大樓不能直接比。
              資料來源：內政部不動產交易實價查詢服務網開放資料，每月 1、11、21 日發布新一期，僅供參考。
            </p>
          </div>
        </section>

        {/* ---------------- 自動配對找房（入口）----------------
            2026-09-16 系統擁有者指定位置：hero 的三顆按鈕與「精選好案」之間。
            這一區白底、不放弧，所以看起來是 hero 那片白的延續、只多一張卡 ——
            首頁的色序（hero 白 → 精選好案 淡藍 → 服務 白 → 試算 蜜桃 → 預約 深藍綠）
            是他 9/07 拍板的，中間插一塊新顏色會把整頁的節奏打亂。詳見 home.module.css 的 .matchBand。 */}
        {/* id="match"：導覽列「物件快搜」的錨點（2026-10-20 他說「首頁好案配對的地方也加入到上方書籤列」） */}
        <section id="match" className={styles.matchBand} aria-label="自動配對找房">
          <div className={styles.matchCard}>
            <div className={styles.matchCardBody}>
              <span className={styles.matchTag}>🏠 自動配對找房</span>
              <h2 className={styles.matchTitle}>不知道從哪一間看起？讓系統幫您配</h2>
              <p className={styles.matchDesc}>
                填一次購屋條件，系統會從目前所有在售物件裡挑出最符合的幾間，並告訴您為什麼合適。
                看中意可以直接預約看屋；之後有新物件進來，也會第一時間在官方 LINE 通知您。
              </p>
              <ul className={styles.matchSteps}>
                <li>① 填條件</li>
                <li>② 看配對結果</li>
                <li>③ 預約看屋</li>
              </ul>
            </div>
            <Link className={`${styles.btn} ${styles.btnPrimary} ${styles.matchBtn}`} href="/match">
              開始配對找房
            </Link>
          </div>
        </section>

        {/* ---------------- 關於我（導引；完整內容在 /about）----------------
            原本自我介紹＋服務區域＋戰績整包都在首頁，光這段就佔首頁 26%
            的長度（手機 2426px）。搬到 /about 之後這裡只留自我介紹當鉤子，
            剩下的靠按鈕帶過去 —— 跟精選好案同一個模式。
            戰績與服務區域不放這裡也沒關係，hero 的兩個徽章已經寫著
            「連續三年千萬經紀人」與「服務區域：沙鹿・梧棲・清水・龍井」。 */}
        {/* 🚫 2026-09-07 系統擁有者拍板：首頁不再有「關於我」區塊。
            原本這裡是一塊淡粉色帶＋六句自我介紹的卡片，現在那六句併進上面 hero 形象照旁邊
            （.heroStory，他親自寫的三段自述），完整版仍在 /about（導覽列「關於我」已改成連到 /about）。
            主題色帶現在是：hero 淡藍漸層 → 精選好案 淡藍 #CFE2F3 → 服務 白 → 試算 蜜桃奶油 → 預約 深藍綠。 */}
        {/* ---------------- 精選好案 ---------------- */}
        <section id="listings" className={`${styles.section} ${styles.band} ${styles.bandBlue}`}>
          <SectionWave flip />
          {/* 2026-10-22 系統擁有者：「每一頁的標題列不跟著頁面滑動」——稱呼＋標題黏住，長描述
              不黏，拆成兩個 <div>；這個區塊底色是 --blue，多掛 stickyTitleWrapBlue 蓋掉白底，
              見 listings.module.css 的 .stickyTitleWrap 完整說明。 */}
          <div className={`${styles.container} ${styles.center} ${lst.stickyTitleWrap} ${lst.stickyTitleWrapBlue}`}>
            <span className={styles.eyebrow}>FEATURED PROPERTIES</span>
            {/* 標題與 /listings 共用同一個元件，兩邊講的話保證一致。
                導覽列那項維持短的「精選好案」—— 那是選單，塞不下整句 */}
            <FeaturedTitle as="h2" className={styles.sectionTitle} />
          </div>
          <div className={`${styles.container} ${styles.center}`}>
            <p className={styles.sectionDesc}>
              台中海線目前主打的物件。看中意的直接約時間，我陪您一間一間看清楚再決定。
            </p>
          </div>
          <div className={styles.container}>
            {listings.length > 0 && (
              <div className={lst.grid}>
                {/* 卡片本體在 listings/ListingCard.tsx（跟 /listings 共用）：照片、區域、標題、售價，整張卡點了就進單戶頁。
                    🚫 2026-10-20 系統擁有者拍板：卡片不列 ✨ 賣點、不外連「物件資訊」。首頁這三張沒有動作按鈕。 */}
                {listings.slice(0, HOME_FEATURED_COUNT).map((item, i) => (
                  <ListingCard key={item.slug} item={item} eager={i === 0} variant="home" />
                ))}
              </div>
            )}
            <div className={`${styles.center} ${styles.listingsMore}`}>
              <Link className={`${styles.btn} ${styles.btnPrimary}`} href="/listings">
                看全部好案
              </Link>
            </div>
          </div>
        </section>

        {/* ---------------- 服務項目 ---------------- */}
        <section id="services" className={`${styles.section} ${styles.band} ${styles.bandWhite}`}>
          <SectionWave />
          <div className={`${styles.container} ${styles.center}`}>
            <span className={styles.eyebrow}>SERVICES</span>
            <h2 className={styles.sectionTitle}>服務項目</h2>
            <p className={styles.sectionDesc}>用專業守護每份託付・與您一起安心成家</p>
          </div>
          {/* 2026-12-07 改成焦點卡片輪播（_ui/ServiceCarousel.tsx）。刻意放在 .container 外面：兩側的卡片要一路淡到螢幕邊緣。
              只傳圖示／標題／說明／英文標籤 —— links 自 10-20 起沒有卡在用，輪播也沒畫它。 */}
          <ServiceCarousel
            items={SERVICES.map((sv) => ({ icon: sv.icon, title: sv.title, desc: sv.desc, tag: sv.tag }))}
          />
        </section>

        {/* ---------------- 免費小工具（入口） ----------------
            2026-11-11 系統擁有者：「把免費小工具另外單獨一個分頁」—— 七張卡＋免責＋五個政府網站
            整塊搬到 /tools，首頁只留標題、一句話、七顆工具連結（直接進各工具）跟「看全部」。
            id="tools" 留著：導覽列以外還有地方連 /#tools，點過來要有東西。
            色帶照舊蜜桃（首頁色序 hero 白 → 精選 淡藍 → 服務 白 → 工具 蜜桃 → 預約 深藍綠，不動）。
            （2026-09-24 前叫「稅費試算」，加了學區查詢後改名。） */}
        <section id="tools" className={`${styles.section} ${styles.band} ${styles.bandSoft}`}>
          <SectionWave flip />
          <div className={`${styles.container} ${styles.center}`}>
            <span className={styles.eyebrow}>TOOLS</span>
            <h2 className={styles.sectionTitle}>免費小工具</h2>
            <p className={styles.sectionDesc}>
              房地合一稅、房貸月付金、租金補貼、學區、坪數、行情，買賣房子會算到的都在站上；
              另外整理了五個政府查詢系統的連結。
            </p>
            {/* 2026-12-08 系統擁有者指定改成「Dock 放大選單」：原本是一排藥丸（.toolChips，樣式還留著沒人用）。
                手機沒有游標，那裡是 5 顆一列的格子。見 _ui/ToolDock.tsx。 */}
            <ToolDock items={TOOLS.map((t) => ({ href: t.href, icon: t.icon, title: t.title, short: t.short }))} />
            <Link className={`${styles.btn} ${styles.btnPrimary}`} href="/tools">
              看全部免費小工具 →
            </Link>
          </div>
        </section>


        {/* ---------------- 影音專區（首頁只放三支最新） ----------------
            2026-08-25 拍板「影音做成獨立分頁、不放首頁下滑區塊」；2026-09-07 系統擁有者再指定
            「影音也放上三個最新影片在首頁」—— 分頁照舊，首頁多一個三支最新的入口。
            卡片點下去走 /videos?v=<id>，由 VideoLibrary 自動打開那支。
            ⚠️ 一支上架中的影片都沒有時整個區塊不畫（連標題都不畫），免得留一塊空白。 */}
        {latestVideos.length > 0 ? (
          <section id="videos" className={`${styles.section} ${styles.band} ${styles.bandWhite}`}>
            <SectionWave />
            <div className={`${styles.container} ${styles.center}`}>
              <span className={styles.eyebrow}>VIDEOS</span>
              <h2 className={styles.sectionTitle}>影音專區</h2>
              <p className={styles.sectionDesc}>最新三支。房產知識、生活知識、房屋開箱，我自己拍、自己講。</p>
            </div>
            <div className={styles.container}>
              <ul className={styles.videoGrid}>
                {latestVideos.map((v) => (
                  <li key={v.id}>
                    <Link className={styles.videoCard} href={`/videos?v=${encodeURIComponent(v.id)}`}>
                      <span className={styles.videoThumb}>
                        {v.thumbnail ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img className={styles.videoThumbImg} src={v.thumbnail} alt="" loading="lazy" />
                        ) : (
                          <span className={styles.videoThumbEmpty} aria-hidden="true">🎬</span>
                        )}
                        <span className={vid.playBadge} aria-hidden="true" />
                      </span>
                      <span className={styles.videoBody}>
                        <span className={vid.tag}>{CATEGORY_META[v.category].label}</span>
                        <span className={styles.videoTitle}>{v.title}</span>
                        <span className={styles.videoMeta}>🕘 {v.publishedAt}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <div className={styles.listingsMore}>
                <Link className={`${styles.btn} ${styles.btnPrimary}`} href="/videos">
                  看全部影片
                </Link>
              </div>
            </div>
          </section>
        ) : null}

        {/* ---------------- 常見問題（2026-10-20） ----------------
            他先要 /faq 一頁（當天早上），同日改口：「買賣／租賃卡上的三顆藥丸移除，把常見問題放在首頁影音專區的下方單獨顯示」。
            題目與答案在 src/config/faq.ts，清單元件 _ui/FaqList 跟 /faq 頁同一份（/faq 留著當可單獨分享的版本）。
            /buy、/sell 在首頁的入口現在只剩這裡：兩題答案底下的藥丸。
            ⚠️ 上面影音那塊一支影片都沒有時整個不畫；這塊不吃任何資料、永遠在。
            底色用米色（bandSoft）：影音是白、預約那塊是深藍綠，夾在中間才分得出三塊。 */}
        <section id="faq" className={`${styles.section} ${styles.band} ${styles.bandSoft}`}>
          <SectionWave />
          <div className={`${styles.container} ${styles.center}`}>
            <span className={styles.eyebrow}>FAQ</span>
            <h2 className={styles.sectionTitle}>常見問題</h2>
            <p className={styles.sectionDesc}>
              買房、賣房最常被問的流程與費用，點開題目就看得到；每一題底下都有連結可以看完整的表格。
            </p>
          </div>
          <div className={styles.container}>
            <FaqList />
          </div>
        </section>

        {/* ---------------- 預約諮詢（2026-09-08 第二版：人像＋三步＋三顆按鈕） ----------------
            系統擁有者：「把首頁最下方的預約諮詢改的再淺顯易懂，不要太複雜，並加上我的這張示意圖，重新編排規劃」。
            之前是兩張卡（左：預約三步驟卡、右：電話／LINE／服務區域三列＋兩顆按鈕），字多又重複。
            現在：左邊他給的人像（圖上手寫「每一個家的故事都有開始／而我，陪你找到答案／房產找瑋凱 安心不踩雷」，
            那些字是畫在圖上的），右邊一句標題、一句說明、三步各一行、三顆按鈕（線上預約／加 LINE／打電話），
            最底下一行服務區域＋LINE ID。860px 以下人像在上置中、文字置中、按鈕滿寬直排。
            圖檔 public/booking-portrait-2026-10.jpg（900×1401，2026-10-19 從他給的 PNG 原檔
            「房產找瑋凱，安心不踩雷.png」1005×1565 壓的，原檔備份在 D:\Agent-os\_photos_original、不進 repo）。
            ⚠️ 換圖要**換新檔名**（瀏覽器與 LINE 會照網址快取好幾天，同名換檔客戶看到的還是舊的），直式都行。
            這張跟 2026-09-08 那版（booking-portrait.jpg，已刪）構圖、文字完全一樣，只是原檔解析度高、字比較清楚。
            三步的字要跟 /card/booking 的流程對得上：挑時間 → 留姓名電話 → 送出成立；不要寫「幾秒完成」這種承諾。 */}
        <section id="booking" className={`${styles.section} ${styles.contact} ${styles.band}`}>
          <SectionWave />
          <div className={`${styles.container} ${styles.bookingGrid}`}>
            <div className={styles.bookingPhoto}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className={styles.bookingPhotoImg}
                src="/booking-portrait-2026-10.jpg"
                alt={`${OWNER.name}——每一個家的故事都有開始，而我，陪你找到答案。房產找瑋凱，安心不踩雷`}
                width={900}
                height={1401}
                loading="lazy"
              />
            </div>
            <div className={styles.bookingCopy}>
              <span className={styles.eyebrow}>BOOKING</span>
              <h2 className={styles.sectionTitle}>有房子的問題？約個時間聊聊</h2>
              <p className={styles.bookingLead}>
                買房、賣房、稅費、資金規劃都可以問。線上挑好時間、送出就完成，不用來回敲時間。
              </p>
              <ol className={styles.bookingSteps}>
                <li className={styles.bookingStep}>
                  <span className={styles.bookingStepNum}>1</span>
                  挑一個你方便的時間
                </li>
                <li className={styles.bookingStep}>
                  <span className={styles.bookingStepNum}>2</span>
                  留下姓名和電話
                </li>
                <li className={styles.bookingStep}>
                  <span className={styles.bookingStepNum}>3</span>
                  送出就完成，時間到直接聊
                </li>
              </ol>
              <div className={styles.bookingActions}>
                <Link className={`${styles.btn} ${styles.bookingBtnMain}`} href="/card/booking">
                  📅 線上預約
                </Link>
                <a className={`${styles.btn} ${styles.btnLine}`} href={SOCIAL.line} target="_blank" rel="noopener noreferrer">
                  💬 加 LINE 聊聊
                </a>
                <a className={`${styles.btn} ${styles.bookingBtnGhost}`} href={`tel:${OWNER.phoneRaw}`}>
                  📞 {OWNER.phone}
                </a>
              </div>
              <p className={styles.bookingFine}>服務區域：台中海線 沙鹿・梧棲・清水・龍井｜LINE @a8865</p>
            </div>
            {/* 2026-09-03 這裡原本還有一排社群底磚，系統擁有者拍板拿掉 ——
                上面 banner 的藥丸已經夠了，同一頁第三排是雜訊。要放回來就 <SocialLinks variant="tiles" />。 */}
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <p>
          <strong>{OWNER.name}</strong>｜{OWNER.title}
        </p>
        <p>電話 {OWNER.phone}　LINE @a8865</p>
        <p>地址 {OWNER.addressStreet}</p>
        <p>&copy; {new Date().getFullYear()} Huang Wei-Kai Realty. All rights reserved.</p>
        <div className={styles.footerVisits}>
          <VisitCounter />
        </div>
        {/* 2026-09-08 系統擁有者指定放在頁面最底部：經紀業名稱與經紀人證號。
            三個值都在 owner.ts，換經紀人只改那一個檔；/map 頁尾也放同一行。
            2026-10-20 排法改成三行：公司單獨一行，業務員（他本人）在上、經紀人（加盟店法人代表）在下。 */}
        <p className={styles.footerLegal}>{OWNER.brokerage}</p>
        <p className={styles.footerLegal2}>
          不動產營業員 {OWNER.name}　{OWNER.salespersonLicense}
        </p>
        <p className={styles.footerLegal2}>
          不動產經紀人 {OWNER.brokerName}　{OWNER.brokerLicense}
        </p>
      </footer>

      <a
        className={styles.floatLine}
        href={SOCIAL.line}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="加LINE諮詢"
      >
        💬
      </a>
    </div>
  );
}
