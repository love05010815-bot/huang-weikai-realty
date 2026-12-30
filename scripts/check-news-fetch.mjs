/**
 * 房產新聞抓取的煙霧測試（src/lib/news-fetch.ts）—— 只抓、不進資料庫。
 * 用法：node --experimental-strip-types scripts/check-news-fetch.mjs
 *      加 --live 會真的連網抓一次，看各來源與地區分布。
 * 改到分區規則、房產相關詞、RSS 解析前後都跑一次。
 */
import { register } from "node:module";
register("./alias-hooks.mjs", import.meta.url);
const NF = await import("../src/lib/news-fetch.ts");

let pass = true;
const ok = (cond, label, got, want) => {
  if (!cond) pass = false;
  console.log(`${cond ? "  ✅" : "  ❌"} ${String(label).padEnd(34)} ${String(got).padEnd(20)}${cond ? "" : "應為 " + want}`);
};

console.log("=== A 日期 ===");
ok(NF.parseDateToTaipei("Mon,14 Sep 2026 18:13:00 +0800") === "2026-09-14 18:13:00", "ETtoday 少空格也能解", NF.parseDateToTaipei("Mon,14 Sep 2026 18:13:00 +0800"), "2026-09-14 18:13:00");
ok(NF.parseDateToTaipei("Tue, 15 Sep 2026 01:33:00 GMT") === "2026-09-15 09:33:00", "GMT 換成台北", NF.parseDateToTaipei("Tue, 15 Sep 2026 01:33:00 GMT"), "2026-09-15 09:33:00");
ok(NF.parseDateToTaipei("garbage") === null, "壞日期回 null", NF.parseDateToTaipei("garbage"), "null");

console.log("=== B 標題正規化（中文要留著）===");
ok(NF.normalizeTitle("台中海線是「最後窪地」？專家：首購優先！") === "台中海線是最後窪地專家首購優先", "去標點留中文", NF.normalizeTitle("台中海線是「最後窪地」？專家：首購優先！"), "台中海線是最後窪地專家首購優先");

console.log("=== C 分區 ===");
const cls = (title, summary = "", content = null) => NF.classifyRegion({ title, summary, content });
ok(cls("富宇台中龍井新建工程「富宇綻」停工") === "coast", "龍井 → 海線", cls("富宇台中龍井新建工程「富宇綻」停工"), "coast");
ok(cls("大安區均價113萬 北市十大熱銷社區") === "national", "台北大安 → 全台（沒提台中）", cls("大安區均價113萬 北市十大熱銷社區"), "national");
ok(cls("台中清水區新案開賣") === "coast", "清水＋台中 → 海線", cls("台中清水區新案開賣"), "coast");
ok(cls("同在13期價差27萬！區域品牌大戰", "台中") === "central", "台中 → 中部", cls("同在13期價差27萬！區域品牌大戰", "台中"), "central");
ok(cls("房市預售解約潮", "", "…台中沙鹿的建案也出現解約，沙鹿一帶去化放緩…") === "coast", "內文提兩次沙鹿 → 海線", cls("房市預售解約潮", "", "…台中沙鹿的建案也出現解約，沙鹿一帶去化放緩…"), "coast");
ok(cls("房市預售解約潮", "", "…相較之下台中只提一次…") === "national", "內文只提一次台中 → 全台", cls("房市預售解約潮", "", "…相較之下台中只提一次…"), "national");

console.log("=== D 房產相關性／排除 ===");
ok(NF.isHousingNews("【中台灣女力】「海線媳婦」何欣純拚逆轉勝", "") === false, "海線政治新聞 → 不收", NF.isHousingNews("【中台灣女力】「海線媳婦」何欣純拚逆轉勝", ""), "false");
ok(NF.isHousingNews("臺中體育嘉年華920清水登場", "") === false, "清水運動新聞 → 不收", NF.isHousingNews("臺中體育嘉年華920清水登場", ""), "false");
ok(NF.isHousingNews("超級央行週將登場！美日升息機率飆", "") === false, "美日央行週 → 不收", NF.isHousingNews("超級央行週將登場！美日升息機率飆", ""), "false");
ok(NF.isHousingNews("央行理監事會周四登場 6成民眾支持信用管制鬆綁", "") === true, "信用管制 → 收", NF.isHousingNews("央行理監事會周四登場 6成民眾支持信用管制鬆綁", ""), "true");
ok(NF.isHousingNews("中山站赤峰街租金漲5倍 知名店家扛不住出走", "") === true, "租金 → 收", NF.isHousingNews("中山站赤峰街租金漲5倍 知名店家扛不住出走", ""), "true");

// 2026-09-18 他指定「規範要包含房屋貸款、央行、房屋買賣、房市、建案、租金」。
// 央行／升息／利率／貸款是「要有伴」的詞：同篇要提到房地產的字才收，不然股匯市新聞整批灌進來。
const H = (t) => NF.isHousingNews(t, "");
ok(H("房屋貸款利率明年恐再降") === true, "房屋貸款 → 收", H("房屋貸款利率明年恐再降"), "true");
ok(H("房屋買賣移轉棟數創新低") === true, "房屋買賣 → 收", H("房屋買賣移轉棟數創新低"), "true");
ok(H("央行：不動產放款集中度仍偏高") === true, "央行＋不動產 → 收", H("央行：不動產放款集中度仍偏高"), "true");
ok(H("央行今日召開理監事會議 市場關注房貸水位") === true, "央行＋房貸 → 收", H("央行今日召開理監事會議 市場關注房貸水位"), "true");
// ⚠️ 這一條 2026-09-18 下午改了預期值：他第二次指定要收央行之後，
// 「台灣央行但不是房市」的新聞（經濟成長率、黃金代幣）變成刻意收進來，一天約 2 到 4 則。
// 要再收緊就把 `evenIf`／`unless` 拿掉，回到「一定要提到房才收」。
ok(H("央行下修今年經濟成長率至3.05%") === true, "台灣央行但非房市 → 現在收（他指定的）", H("央行下修今年經濟成長率至3.05%"), "true");
ok(H("美國聯準會降息一碼 台股開高走高") === false, "降息＋台股 → 不收", H("美國聯準會降息一碼 台股開高走高"), "false");
ok(H("升息循環結束 首購族購屋信心回升") === true, "升息＋購屋 → 收", H("升息循環結束 首購族購屋信心回升"), "true");
ok(H("利率走揚 租屋族面臨轉嫁壓力") === true, "利率＋租 → 收", H("利率走揚 租屋族面臨轉嫁壓力"), "true");
ok(H("學生貸款申請人數創高") === false, "貸款但跟房無關 → 不收", H("學生貸款申請人數創高"), "false");

// 2026-09-29 他說「新聞過濾掉裝修設計」。這 10 則是查資料庫真的撈到的候選標題
// （`isExcludedNews` 不看 requireTopic，直接擋，不用比對 housingTerms）。
const X = (t) => NF.isExcludedNews(t, "");
ok(X("40坪1房現代風｜客廳（圖3）｜沙鹿D宅・界境室內設計") === true, "作品集網站案例展示 → 擋", X("40坪1房現代風｜客廳（圖3）｜沙鹿D宅・界境室內設計"), "true");
ok(X("台中19坪3房現代風｜玄關（圖4）｜圓舞曲・澄逸室內裝修") === true, "室內裝修案例 → 擋", X("台中19坪3房現代風｜玄關（圖4）｜圓舞曲・澄逸室內裝修"), "true");
ok(X("四叉貓：李四川「豪宅裝潢疑曝光」！專家推估約500萬") === true, "政治八卦提裝潢 → 擋", X("四叉貓：李四川「豪宅裝潢疑曝光」！專家推估約500萬"), "true");
ok(X("預售屋客變要找設計師嗎？客變前60天做這些事，幫你省下不必要的裝潢費！") === true, "裝潢廣告性質 → 擋", X("預售屋客變要找設計師嗎？客變前60天做這些事，幫你省下不必要的裝潢費！"), "true");
ok(X("雙老炸鍋！479萬長者碰上近6成老宅 繼承房第一件事不是裝潢") === true, "提裝潢的繼承新聞 → 擋", X("雙老炸鍋！479萬長者碰上近6成老宅 繼承房第一件事不是裝潢"), "true");
ok(X("討論牆 | 川普童年故居翻修後房價翻倍 5800萬賣掉了") === true, "國外故居翻修 → 擋", X("討論牆 | 川普童年故居翻修後房價翻倍 5800萬賣掉了"), "true");
// 這一支不看 requireTopic，房產專區 RSS 混進來的裝潢案例也要擋，跟 isHousingNews 分開驗
ok(H("40坪1房現代風｜客廳（圖3）｜沙鹿D宅・界境室內設計") === true, "光看房產相關性會誤收（要靠 isExcludedNews 擋）", H("40坪1房現代風｜客廳（圖3）｜沙鹿D宅・界境室內設計"), "true");
// 真的房市新聞，字面上沒有裝修設計那四個詞，不該被誤擋
ok(X("台中海線房價年漲一成 首購族觀望") === false, "正常房市新聞 → 不擋", X("台中海線房價年漲一成 首購族觀望"), "false");
ok(X("危老重建補助加碼 老屋改建誘因增") === false, "危老改建（不是裝修）→ 不擋", X("危老重建補助加碼 老屋改建誘因增"), "false");

// 2026-09-18 第二輪：他再次指定要收央行。台灣央行的照收（那種標題常常一個房字都沒有），
// 外國央行的擋掉 —— 實測無條件收一天多 74 則，幾乎全是日銀與 Fed。
ok(H("台灣央行走自己的路 利率連10凍") === true, "台灣央行利率連10凍 → 收", H("台灣央行走自己的路 利率連10凍"), "true");
ok(H("楊金龍走自己的路 央行宣布政策利率連十凍") === true, "楊金龍＋央行 → 收", H("楊金龍走自己的路 央行宣布政策利率連十凍"), "true");
ok(H("央行理監事會議下週登場") === true, "理監事會 → 收", H("央行理監事會議下週登場"), "true");
ok(H("日本央行宣布升息1碼 利率創31年來新高") === false, "日本央行 → 不收", H("日本央行宣布升息1碼 利率創31年來新高"), "false");
ok(H("美升息1碼…我央行利率連10凍") === true, "拿美國對照但主角是我央行 → 收", H("美升息1碼…我央行利率連10凍"), "true");
ok(H("Fed升息利空出盡？新台幣早盤升破31.8元") === false, "Fed → 不收", H("Fed升息利空出盡？新台幣早盤升破31.8元"), "false");
ok(H("黃金走勢：日央行加息25基點、金價反彈") === false, "日央行（簡寫）→ 不收", H("黃金走勢：日央行加息25基點、金價反彈"), "false");
ok(H("穩懋轉型效益顯現，毛利率攀30%常態化") === false, "毛利率不是利率 → 不收", H("穩懋轉型效益顯現，毛利率攀30%常態化"), "false");

console.log("=== E RSS 解析 ===");
const xml = `<rss><channel><item><title><![CDATA[標題 A &amp; B - 富聯網]]></title><link>https://example.com/a</link><pubDate>Mon,14 Sep 2026 18:13:00 +0800</pubDate><description><![CDATA[<p>摘要<b>粗</b></p>]]></description><source url="https://x">富聯網</source></item><item><title>只有 guid</title><guid isPermaLink="true">https://example.com/b</guid></item></channel></rss>`;
const parsed = NF.parseRssItems(xml);
ok(parsed.length === 2, "拆出 2 筆", parsed.length, 2);
ok(parsed[0].title === "標題 A & B - 富聯網", "CDATA＋entity 還原", parsed[0].title, "標題 A & B - 富聯網");
ok(parsed[0].link === "https://example.com/a", "link", parsed[0].link, "https://example.com/a");
ok(parsed[0].source === "富聯網", "source 含屬性", parsed[0].source, "富聯網");
ok(parsed[1].link === "https://example.com/b", "沒 link 用 guid", parsed[1].link, "https://example.com/b");

console.log("=== F 全文擷取 ===");
const html = `<html><head><style>p{}</style><script>x()</script></head><body><nav><p>選單選單選單選單選單選單選單</p></nav><article><p>第一段內文，超過十五個字的一段文字，用來測試。</p><p>短</p><p>第二段內文，同樣超過十五個字，應該被留下來。</p></article></body></html>`;
const text = NF.extractMainText(html);
ok(text.includes("第一段內文") && text.includes("第二段內文") && !text.includes("選單"), "只留 article 的長段落", JSON.stringify(text.slice(0, 30)), "含第一段與第二段、不含選單");

console.log("=== G 貼連結：從 HTML 挖標題／來源／時間 ===");
const page = `<html><head>
<meta property="og:title" content="青埔都市發展關鍵拼圖 亞矽創研中心啟動實質招商 | 房市話題 | 房市 | 經濟日報">
<meta content="2026-09-17T17:12:00+08:00" property="article:published_time">
<meta property="og:site_name" content="經濟日報">
<title>不該用到的 title</title></head><body><p>內文</p></body></html>`;
ok(NF.extractTitle(page) === "青埔都市發展關鍵拼圖 亞矽創研中心啟動實質招商", "og:title 優先＋剝掉分類與站名", NF.extractTitle(page), "青埔都市發展關鍵拼圖 亞矽創研中心啟動實質招商");
ok(NF.extractSource(page, "https://money.udn.com/a") === "經濟日報", "og:site_name 當來源", NF.extractSource(page, "https://money.udn.com/a"), "經濟日報");
ok(NF.extractPublishedAt(page) === "2026-09-17 17:12:00", "屬性順序反過來也讀得到時間", NF.extractPublishedAt(page), "2026-09-17 17:12:00");
ok(NF.extractSource("<html></html>", "https://www.watchmedia01.com/x") === "watchmedia01.com", "沒 og 就用網域", NF.extractSource("<html></html>", "https://www.watchmedia01.com/x"), "watchmedia01.com");

// 2026-09-29 查一篇 2018 年的 SETN 舊聞才發現：完全沒有 article:published_time／<time>，
// 日期只放在 JSON-LD 裡，之前這裡完全沒看，抓出來的 publishedAt 是 null（會被誤判成剛抓到的新聞）。
const ldPage = `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@type":"NewsArticle","headline":"測試標題","datePublished":"2018-10-29 13:37 +00:00","dateModified":"2018-10-29 13:37 +00:00"}</script></head><body></body></html>`;
ok(NF.extractPublishedAt(ldPage) === "2018-10-29 21:37:00", "沒有 meta／<time>，JSON-LD 的 datePublished 也要挖得到（UTC 轉台北 +8）", NF.extractPublishedAt(ldPage), "2018-10-29 21:37:00");
const ldGraphPage = `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite"},{"@type":"NewsArticle","datePublished":"2026-01-05T08:00:00+08:00"}]}</script></head></html>`;
ok(NF.extractPublishedAt(ldGraphPage) === "2026-01-05 08:00:00", "@graph 包住的 JSON-LD 也要挖得到", NF.extractPublishedAt(ldGraphPage), "2026-01-05 08:00:00");
ok(NF.extractPublishedAt(`<html><head><script type="application/ld+json">not json</script></head></html>`) === null, "JSON-LD 壞掉不能讓整支炸掉", NF.extractPublishedAt(`<html><head><script type="application/ld+json">not json</script></head></html>`), "null");

console.log("=== G2 整站排除（網域） ===");
// 2026-09-29 他回報一條 100.com.tw 的作品集連結：標題是「台中23坪3房現代風｜臥室｜
// 台中清水 | 遠雄之星・里紳系統家具」，沒有「裝潢／裝修／室內設計／翻修」這幾個字，
// excludeTerms 抓不到；查資料庫發現候選清單已經堆了 98 則這個網站的案例展示。
// 整站都是作品集，直接擋網域，不追關鍵字。
ok(NF.isExcludedHost("https://www.100.com.tw/works/25089?id=603572") === true, "100.com.tw 作品集網站 → 擋", NF.isExcludedHost("https://www.100.com.tw/works/25089?id=603572"), "true");
ok(NF.isExcludedHost("https://100.com.tw/x") === true, "沒有 www. 也擋得到", NF.isExcludedHost("https://100.com.tw/x"), "true");
ok(NF.isExcludedHost("https://www.setn.com/news/448841") === false, "setn.com 是正常新聞來源 → 不擋", NF.isExcludedHost("https://www.setn.com/news/448841"), "false");
ok(NF.isExcludedHost("https://house.ettoday.net/news/123") === false, "ETtoday房產雲 → 不擋", NF.isExcludedHost("https://house.ettoday.net/news/123"), "false");
ok(NF.isExcludedHost("不是網址") === false, "壞網址不能讓整支炸掉", NF.isExcludedHost("不是網址"), "false");
ok(NF.extractTitle("<html><head><title>台中10大中古屋熱區 - 觀傳媒</title></head></html>") === "台中10大中古屋熱區", "退回 <title> 也剝站名", NF.extractTitle("<html><head><title>台中10大中古屋熱區 - 觀傳媒</title></head></html>"), "台中10大中古屋熱區");
ok(NF.extractTitle("<html><head><title>房市 | 房價</title></head></html>") === "房市 | 房價", "太短就不剝（免得吃掉真標題）", NF.extractTitle("<html><head><title>房市 | 房價</title></head></html>"), "房市 | 房價");
ok(NF.extractPublishedAt("<html><body><time datetime='2026-09-18T07:54:36+08:00'>今天</time></body></html>") === "2026-09-18 07:54:36", "沒 meta 就看 <time>", NF.extractPublishedAt("<html><body><time datetime='2026-09-18T07:54:36+08:00'>今天</time></body></html>"), "2026-09-18 07:54:36");

console.log("=== H 貼連結：擋下來的情況 ===");
const grabFails = async (url, why) => {
  try {
    await NF.fetchArticleByUrl(url);
    return `沒有擋下來（${why}）`;
  } catch (e) {
    return e;
  }
};
const g1 = await grabFails("https://www.591.com.tw/home/livesearch/rent", "591");
ok(g1 instanceof NF.BlockedHostError, "591 的連結直接擋掉（服務條款禁止自動抓取）", g1?.message?.slice(0, 40), "BlockedHostError");
const g2 = await grabFails("看到一則新聞", "不是網址");
ok(g2 instanceof Error && !(g2 instanceof NF.BlockedHostError) && g2.message.includes("完整的網址"), "不是網址 → 講人話", g2?.message?.slice(0, 20), "請貼完整的網址…");
const g3 = await grabFails("ftp://example.com/a", "協定不對");
ok(g3 instanceof Error && g3.message.includes("完整的網址"), "非 http(s) → 擋掉", g3?.message?.slice(0, 20), "請貼完整的網址…");

// 2026-10-28 他抓到一則三立 2023-08 的舊聞、後台顯示 10/27：Google 新聞把舊文重推，RSS 的 pubDate 是
// 「重推的時間」。拿到頁面之後日期要以頁面為準，而且校正完要再過一次時間窗。
console.log("=== I 舊文被 Google 重推：日期校正＋再過一次時間窗 ===");
const rss = "2026-10-27 17:49:16";
ok(NF.correctedPublishedAt(rss, "2023-08-17 19:20:00") === "2023-08-17 19:20:00", "頁面早超過一天 → 以頁面為準", NF.correctedPublishedAt(rss, "2023-08-17 19:20:00"), "2023-08-17 19:20:00");
ok(NF.correctedPublishedAt(rss, "2026-10-27 09:00:00") === rss, "同一天差幾小時 → 不動（時區雜訊）", NF.correctedPublishedAt(rss, "2026-10-27 09:00:00"), rss);
ok(NF.correctedPublishedAt(rss, "2026-10-26 18:30:00") === rss, "早 23 小時多 → 不動（門檻是 24 小時）", NF.correctedPublishedAt(rss, "2026-10-26 18:30:00"), rss);
ok(NF.correctedPublishedAt(rss, "2026-10-26 17:40:00") === "2026-10-26 17:40:00", "早 24 小時 9 分 → 修", NF.correctedPublishedAt(rss, "2026-10-26 17:40:00"), "2026-10-26 17:40:00");
// 2026-10-28 live 實測：Google 當天的 feed 裡混了三則三立 2020 年的、一則 591 六月的，全被這一關擋下
ok(NF.isBlockedHost("https://news.591.com.tw/news/12345") === true, "591 新聞頁也算 591（抓全文那條路要跳過）", NF.isBlockedHost("https://news.591.com.tw/news/12345"), "true");
ok(NF.isBlockedHost("https://www.setn.com/news/1339805") === false, "三立不是 591", NF.isBlockedHost("https://www.setn.com/news/1339805"), "false");
ok(NF.isBlockedHost("https://591.com.tw.evil.example/x") === false, "591.com.tw 當子字串不算", NF.isBlockedHost("https://591.com.tw.evil.example/x"), "false");
ok(NF.correctedPublishedAt(rss, "2026-10-29 00:00:00") === rss, "頁面比較新 → 不往後推", NF.correctedPublishedAt(rss, "2026-10-29 00:00:00"), rss);
ok(NF.correctedPublishedAt(null, "2023-08-17 19:20:00") === "2023-08-17 19:20:00", "RSS 沒日期 → 用頁面的", NF.correctedPublishedAt(null, "2023-08-17 19:20:00"), "2023-08-17 19:20:00");
ok(NF.correctedPublishedAt(rss, null) === rss, "頁面沒日期 → 維持 RSS", NF.correctedPublishedAt(rss, null), rss);
ok(NF.correctedPublishedAt(rss, "garbage") === rss, "頁面日期壞掉 → 維持 RSS", NF.correctedPublishedAt(rss, "garbage"), rss);

const NOW = Date.parse("2026-10-28T09:12:00+08:00");
const mk = (region, publishedAt, title) => ({ title, url: "https://example.com/" + title, source: "測試", summary: "", content: null, publishedAt, region });
const stale = NF.dropStaleItems(
  [
    mk("national", "2023-08-17 19:20:00", "三立舊聞"),
    mk("national", "2026-10-27 13:30:00", "全台昨天"),
    mk("national", "2026-10-26 20:00:00", "全台前天"),
    mk("coast", "2026-10-23 08:00:00", "海線五天前"),
    mk("coast", "2026-10-19 08:00:00", "海線九天前"),
    mk("central", null, "沒日期"),
  ],
  NOW,
);
// 海線的窗 2026-11-04 從 3 天放寬到 7 天（NEWS_CONFIG.regionDays.coast），五天前要留、九天前要丟
ok(stale.dropped.map((d) => d.title).join(",") === "三立舊聞,全台前天,海線九天前", "過了各地區時間窗的被丟掉", stale.dropped.map((d) => d.title).join(","), "三立舊聞,全台前天,海線九天前");
ok(stale.kept.map((d) => d.title).join(",") === "全台昨天,海線五天前,沒日期", "窗內的＋沒日期的留著（海線看 7 天）", stale.kept.map((d) => d.title).join(","), "全台昨天,海線五天前,沒日期");
ok(stale.kept.length + stale.dropped.length === 6, "一則不少", stale.kept.length + stale.dropped.length, 6);

// 2026-11-04 他說海線要涵蓋梧棲、清水、大甲、龍井、大肚。地名早就都在，問題是模糊地名沒伴就判全台、
// 然後排在抓全文佇列最後面永遠拿不到內文。提示詞擴到鄰近鄉鎮與海線地標，抓全文的順序也改了。
console.log("=== J 海線：模糊地名的伴、地標、抓全文的優先序 ===");
const clsJ = (title, summary = "", content = null) => NF.classifyRegion({ title, summary, content });
ok(clsJ("八里、清水有「窮人高速公路」為何房市弱爆？", "台61 西濱快速道路沿線") === "coast", "清水＋台61 → 海線（不用寫台中）", clsJ("八里、清水有「窮人高速公路」為何房市弱爆？", "台61 西濱快速道路沿線"), "coast");
ok(clsJ("清水模建築的房價") === "national", "清水沒伴 → 還是不算海線", clsJ("清水模建築的房價"), "national");
ok(clsJ("離岸風電產業鏈擴張 台中港加碼建設 三區房市迎剛性買盤") === "coast", "台中港 → 海線", clsJ("離岸風電產業鏈擴張 台中港加碼建設 三區房市迎剛性買盤"), "coast");
ok(clsJ("大肚王市議員退選 驚爆建商議價內幕", "", "台中市大肚區的林家建商…大肚區…") === "coast", "大肚＋內文有台中 → 海線", clsJ("大肚王市議員退選 驚爆建商議價內幕", "", "台中市大肚區的林家建商…大肚區…"), "coast");
ok(clsJ("大肚山以西的土地") === "national", "只有大肚、沒伴 → 全台", clsJ("大肚山以西的土地"), "national");
ok(clsJ("梧棲港區倉儲用地標售") === "coast", "梧棲港 → 海線", clsJ("梧棲港區倉儲用地標售"), "coast");
ok(clsJ("台北大安區房價") === "central" || clsJ("台北大安區房價") === "national", "大安不在海線名單（台北大安）", clsJ("台北大安區房價"), "不是 coast");
ok(NF.mentionsCoastPlace({ title: "八里、清水有窮人高速公路", summary: "" }) === true, "mentionsCoastPlace：清水沒伴也算「提到」", NF.mentionsCoastPlace({ title: "八里、清水有窮人高速公路", summary: "" }), "true");
ok(NF.mentionsCoastPlace({ title: "青埔房市急凍", summary: "" }) === false, "mentionsCoastPlace：沒提到", NF.mentionsCoastPlace({ title: "青埔房市急凍", summary: "" }), "false");
const pri = (region, title) => NF.enrichPriority({ region, title, summary: "" });
ok(pri("coast", "沙鹿房價") === 0 && pri("national", "清水房市弱爆") === 1 && pri("central", "台中七期") === 2 && pri("national", "青埔房市") === 3, "抓全文順序：海線 → 提到海線地名 → 中部 → 全台", `${pri("coast", "沙鹿房價")},${pri("national", "清水房市弱爆")},${pri("central", "台中七期")},${pri("national", "青埔房市")}`, "0,1,2,3");

// 2026-11-26 他說「只要是海線新聞，不論房市、交通、建設等都抓進來」。收不收看 classifyRegion：
// 標題判得出是海線就收（collectNews 的 add 對海線不過房產相關性那一關）。
console.log("=== K 海線不限主題 ===");
const clsK = (t) => NF.classifyRegion({ title: t, summary: "", content: null });
ok(clsK("梧棲國小129歲生日迎新校舍") === "coast", "梧棲的學校新聞 → 海線（會收）", clsK("梧棲國小129歲生日迎新校舍"), "coast");
ok(clsK("台中捷運藍線延伸海線 綜合規劃送審") === "coast", "台中＋海線的交通新聞 → 海線", clsK("台中捷運藍線延伸海線 綜合規劃送審"), "coast");
ok(clsK("嘉義海線醫療再升級 義竹基督教醫院動土") !== "coast", "別縣市的海線 → 不算", clsK("嘉義海線醫療再升級 義竹基督教醫院動土"), "不是 coast");
ok(clsK("苗栗綠營陳品安山、海線車掃衝刺") !== "coast", "苗栗海線 → 不算", clsK("苗栗綠營陳品安山、海線車掃衝刺"), "不是 coast");
ok(clsK("安藤忠雄童書之森落腳台中！橢圓清水模建築") !== "coast", "清水模是建材不是清水區", clsK("安藤忠雄童書之森落腳台中！橢圓清水模建築"), "不是 coast");
ok(clsK("臺中體育嘉年華920清水登場") === "coast", "台中清水的活動 → 海線（現在會收）", clsK("臺中體育嘉年華920清水登場"), "coast");
// 2026-11-26 同一天他看了第一批說「排除選舉跟車禍」。只擋不是房產新聞的。
const N = (t) => NF.isCoastNoise(t, "");
ok(N("江啟臣力拚海線 偕顏寬恒沙鹿車掃 下午轉往清水") === true, "選舉車掃 → 擋", N("江啟臣力拚海線 偕顏寬恒沙鹿車掃 下午轉往清水"), "true");
ok(N("國3外埔段2車碰撞！58歲男受困變形車體") === true, "車禍 → 擋", N("國3外埔段2車碰撞！58歲男受困變形車體"), "true");
for (const t of [
  "台中龍井工寮竄火！老翁行動不便 逃生不及喪命",
  "台中清水老街名店遭砸爛！老闆「還在備料」3醉男暴走 警噴辣椒水伺候",
  "台中市大甲區1中央廚房傳一氧化中毒 16就醫8住院",
  "久違逛夜市逛到腿軟又忘了回家路 梧棲女警攙扶婦人平安返家",
  "台中「海線女戰神」議員4連霸！飆破3萬票",
]) ok(N(t) === true, `社會案件／選後 → 擋：${t.slice(0, 14)}`, N(t), "true");
for (const t of [
  "龍井建案施工2年路塌2次！鄰居慘變「傾斜屋」…12支鋼柱硬撐慘況曝",
  "警示股：上週五(27日)店頭市場遭警示股票有大甲(2221)等12檔",
  "獅子會捐贈消防警備車 充實外埔救災能力",
  "台中梧棲親子館開幕 海線家庭就近享育兒資源",
  "沙鹿預售屋詐騙頻傳 買方簽約前先查實價登錄",
]) ok(N(t) === false, `不是社會案件／有房產用語 → 收：${t.slice(0, 14)}`, N(t), "false");
// 車禍：三個區都擋、有房產用語也擋（12/27）
const A = (t) => NF.isAccidentNews(t, "");
for (const t of [
  "小黃被統聯客運公車撞擊打轉！ 台中七期重劃區內車禍肇因待鑑定",
  "拚買預售屋明年交屋！ 貨車司機遭撞慘死 妻悲赴殯儀館認屍",
  "國道3號龍井交流道 半聯結車側翻波及2轎車",
  "煞車不慎自摔！ 台中龍井機車騎士頭部右腳擦挫傷",
]) ok(A(t) === true, `車禍（含有房產用語的）→ 擋：${t.slice(0, 14)}`, A(t), "true");
for (const t of [
  "高利率讓美國房市降價也賣不動！台灣升息撞上交屋潮 2027年這些區恐跌5％",
  "人生勝利組一夜翻車！ 55歲男回家無話可說 面臨千萬房貸與中年危機",
  "路口交通事故頻傳！ 議員施志昌爭取大甲、大安兩路口增設號誌",
]) ok(A(t) === false, `不是車禍 → 不擋：${t.slice(0, 14)}`, A(t), "false");
// 火警與傷亡搶救（12/30）：住家、工廠擋；都更／建案工地照收；借用字眼的房市新聞照收
for (const t of [
  "台中大肚透天厝火警 母女2樓獲救恢復呼吸心跳仍未脫險",
  "台中大肚區透天住宅起火(圖)",
  "台中大甲工廠油鍋起火 濃煙沖天畫面曝",
]) ok(A(t) === true, `火警／傷亡 → 擋：${t.slice(0, 14)}`, A(t), "true");
for (const t of [
  "北市都更工地火警！建管處將開罰9萬要求停工",
  "發哥談好宅》預售屋工地失火，完工後住得安心嗎？",
  "七期商辦戰火燒向高規格 聯聚中衡端101級抗震設計",
  "住宅火災險怎麼保？房貸族必看",
]) ok(A(t) === false, `工地火警／借用字眼 → 不擋：${t.slice(0, 14)}`, A(t), "false");
ok(N("快訊／國3龍井段大貨車鷗翼門沒關好 整車醬油噴落匝道") === true, "貨物掉落匝道 → 擋", N("快訊／國3龍井段大貨車鷗翼門沒關好 整車醬油噴落匝道"), "true");
ok(N("大冠鷲飛進台中清水高中 疑撞玻璃掉落地") === false, "大冠鷲 → 不擋", N("大冠鷲飛進台中清水高中 疑撞玻璃掉落地"), "false");
ok(N("沙鹿臺灣大道深夜酒駕追撞") === true,"酒駕追撞 → 擋", N("沙鹿臺灣大道深夜酒駕追撞"), "true");
ok(N("梧棲國小129歲生日迎新校舍") === false, "學校新聞 → 不擋", N("梧棲國小129歲生日迎新校舍"), "false");
ok(N("選後海線房市怎麼走？沙鹿建案買氣觀察") === false, "有房產用語的選舉相關 → 不擋", N("選後海線房市怎麼走？沙鹿建案買氣觀察"), "false");

if (process.argv.includes("--live")) {
  console.log("=== G 真的抓一次（不進資料庫）===");
  const { items, counts } = await NF.collectNews((l) => console.log("   ", l));
  ok(items.length > 20, "抓到超過 20 則", items.length, ">20");
  console.log(`   海線 ${counts.coast}、中部 ${counts.central}、全台 ${counts.national}`);
  for (const it of items.filter((i) => i.region === "coast").slice(0, 8)) console.log("    海線 -", it.source, "|", it.title.slice(0, 50));

  // 接著走跟正式排程一樣的「解碼＋全文＋日期校正＋再過時間窗」，看今天的 Google 有沒有混進舊文（只印、不存）
  console.log("=== I-live 解碼＋全文＋日期校正（只印、不存）===");
  const sample = [...items];
  const coastBefore = sample.filter((i) => i.region === "coast").length;
  const r = await NF.enrichNews(sample, Date.now() + 45_000, (l) => console.log("   ", l));
  // 跟正式排程一樣的順序：抓全文 → 重新分區 → 過時間窗（見 news.ts runDailyNewsFetch）
  NF.reclassifyWithContent(sample, (l) => console.log("   ", l));
  const { kept, dropped } = NF.dropStaleItems(sample);
  console.log(`   日期往回修 ${r.backdated} 則；校正後過了時間窗被丟掉 ${dropped.length} 則，留下 ${kept.length} 則`);
  for (const d of dropped.slice(0, 10)) console.log(`    丟掉 - ${d.source} | ${(d.publishedAt || "").slice(0, 10)} | ${d.title.slice(0, 46)}`);
  const coastAfter = kept.filter((i) => i.region === "coast");
  console.log(`   海線：依標題 ${coastBefore} 則 → 抓完全文重新分區後 ${coastAfter.length} 則`);
  for (const c of coastAfter) console.log(`    海線✓ - ${c.source} | ${(c.publishedAt || "").slice(0, 10)} | ${c.title.slice(0, 46)}`);
}

console.log(pass ? "\n全部通過" : "\n有失敗的項目");
process.exit(pass ? 0 : 1);
