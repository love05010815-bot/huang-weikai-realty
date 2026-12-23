/**
 * npm run check:fsbo —— 屋主自售開發的貼上解析（src/lib/fsbo-text.ts）。
 *
 * ⚠️ 這裡的 HTML 是照「卡片＝圖片連結＋標題連結＋幾行文字」自己組的，**不是 591 真實剪貼簿**
 *    （591 禁止程式抓取，拿不到真樣本）。他第一次真的貼過之後，把那份存下來補進來。
 */
import assert from "node:assert/strict";
import { parseMany } from "../src/lib/rival-parser.ts";
import {
  detailIdOf,
  detailToFsbo,
  extractPhone,
  stripPhones,
  telHref,
  findPing,
  findPriceWan,
  parse591Image,
  parse591Link,
  pickDetailImage,
  parseFsboHtml,
  parseFsboPaste,
  parseFsboPlain,
  tabOf,
  captureToDetail,
  cleanPageTitle,
  linkShapes,
  parseListingImage,
  parseListingLink,
  siteLabelOfUrl,
  siteOfUrl,
  agentListingReason,
} from "../src/lib/fsbo-text.ts";

let n = 0;
const t = (name, fn) => {
  fn();
  n += 1;
  console.log(`  ✓ ${name}`);
};

t("物件頁連結認得出編號；列表／篩選／別站不算", () => {
  assert.deepEqual(parse591Link("https://sale.591.com.tw/home/house/detail/2/19284756.html?from=list#a"), {
    id: "19284756",
    url: "https://sale.591.com.tw/home/house/detail/2/19284756.html",
  });
  assert.equal(parse591Link("/home/house/detail/2/19284756.html")?.id, "19284756");
  assert.equal(parse591Link("//m.591.com.tw/v2/sale/19284756")?.id, "19284756");
  assert.equal(parse591Link("https://sale.591.com.tw/?regionid=8&price=10000000"), null);
  assert.equal(parse591Link("https://sale.591.com.tw/home/house/list"), null);
  assert.equal(parse591Link("https://evil.example.com/591.com.tw/19284756.html"), null);
  assert.equal(parse591Link("https://not591.com.tw/19284756.html"), null);
  assert.equal(parse591Link("javascript:void(0)"), null);
  // 2026-12-17 真實貼上踩到的：社區頁、建案頁的網址結尾也是數字，不是物件
  assert.equal(parse591Link("https://market.591.com.tw/1000001"), null);
  assert.equal(parse591Link("https://newhouse.591.com.tw/123456"), null);
});

const card = (id, title, lines) => `
  <div class="item">
    <a href="https://sale.591.com.tw/home/house/detail/2/${id}.html"><img src="data:image/gif;base64,R0lGOD" data-src="https://img1.591.com.tw/house/2026/12/${id}_765x517.water3.jpg" alt="${title}"></a>
    <div class="info">
      <a href="https://sale.591.com.tw/home/house/detail/2/${id}.html?x=1">${title}</a>
      ${lines.map((l) => `<p>${l}</p>`).join("")}
    </div>
  </div>`;

const page = `
  <div><a href="https://sale.591.com.tw/?regionid=8">台中市</a><span>共 3 筆</span></div>
  ${card("19284756", "清水近車站 屋主自售 三房平車", ["清水區-中山路", "3房2廳2衛 &nbsp; 38.5坪 &nbsp; 5F/12F", "屋主 王先生", "<b>1,288</b>萬", "33.4萬/坪"])}
  ${card("19300001", "梧棲透天 🏠 免仲介費", ["梧棲區-文化路", "透天厝 45坪", "屋主 陳小姐", "1680 萬"])}
  ${card("19300002", "沙鹿套房", ["沙鹿區", "12.3坪", "398萬"])}
  <script>var a = "<a href='https://sale.591.com.tw/home/house/detail/2/11111111.html'>x</a>"</script>
`;

t("一頁三張卡 → 三筆，圖片連結與標題連結併成同一筆", () => {
  const rows = parseFsboHtml(page);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.key), ["591:19284756", "591:19300001", "591:19300002"]);
  assert.equal(rows[0].url, "https://sale.591.com.tw/home/house/detail/2/19284756.html");
  assert.equal(rows[0].title, "清水近車站 屋主自售 三房平車");
});

t("照片：延遲載入的 data-src 優先、只收 591 網域的圖、每筆只拿自己連結裡的那張", () => {
  const rows = parseFsboHtml(page);
  assert.equal(rows[0].image, "https://img1.591.com.tw/house/2026/12/19284756_765x517.water3.jpg");
  assert.equal(rows[1].image, "https://img1.591.com.tw/house/2026/12/19300001_765x517.water3.jpg");
  assert.equal(parse591Image("https://tracker.example.com/a.jpg"), "");
  assert.equal(parse591Image("data:image/gif;base64,R0lGOD"), "");
  assert.equal(parse591Image("https://img2.591.com.tw/house/a.png!fit.300x300.jpg"), "https://img2.591.com.tw/house/a.png!fit.300x300.jpg");
  assert.equal(parse591Image("https://www.591.com.tw/logo.svg"), "");
  // 連結外面的圖（頁首 banner、卡片之間的廣告）不會被算成某一筆的照片
  const html =
    '<a href="/home/house/detail/2/20000011.html">甲</a><img src="https://img1.591.com.tw/ad/banner.jpg">' +
    '<a href="/home/house/detail/2/20000012.html"><img src="https://img1.591.com.tw/house/b.jpg">乙</a>';
  const [a, b] = parseFsboHtml(html);
  assert.equal(a.image, "");
  assert.equal(b.image, "https://img1.591.com.tw/house/b.jpg");
  assert.ok(!a.summary.includes("591.com.tw") && !b.title.includes("http"));
});

t("開價抓總價不抓單價、千分位照算；坪數抓得到", () => {
  const [a, b, c] = parseFsboHtml(page);
  assert.equal(a.priceWan, 1288);
  assert.equal(a.ping, 38.5);
  assert.equal(b.priceWan, 1680);
  assert.equal(b.ping, 45);
  assert.equal(c.priceWan, 398);
  assert.equal(findPriceWan("33.4萬/坪 1,288萬"), 1288);
  assert.equal(findPriceWan("單價 33.4 萬 / 坪"), null);
  assert.equal(findPing("沒有寫"), null);
});

t("摘要留著卡片文字、每筆只含自己的（不會吃到下一張卡）", () => {
  const [a, b] = parseFsboHtml(page);
  assert.ok(a.summary.includes("屋主 王先生"));
  assert.ok(a.summary.includes("清水區"));
  assert.ok(!a.summary.includes("梧棲"));
  assert.ok(b.summary.includes("屋主 陳小姐"));
  assert.ok(!b.summary.includes("沙鹿"));
});

t("頁首的字與 <script> 裡的連結不會變成物件", () => {
  const rows = parseFsboHtml(page);
  assert.ok(!rows.some((r) => r.key === "591:11111111"));
  assert.ok(!rows[0].summary.includes("共 3 筆"));
});

t("整張卡包在一個 <a> 裡也切得出來，標題取第一行", () => {
  const html = `
    <a href="/home/house/detail/2/20000001.html"><div><h3>大甲電梯兩房</h3><p>大甲區 25坪</p><p>880萬</p></div></a>
    <a href="/home/house/detail/2/20000002.html"><div><h3>龍井三房</h3><p>龍井區 32坪</p><p>1,050萬</p></div></a>`;
  const rows = parseFsboHtml(html);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].title, "大甲電梯兩房");
  assert.equal(rows[0].priceWan, 880);
  assert.equal(rows[1].title, "龍井三房");
  assert.equal(rows[1].priceWan, 1050);
});

t("表情符號在長度上限邊界不會被切成半個", () => {
  const long = "🏠".repeat(300);
  const [r] = parseFsboHtml(`<a href="/home/house/detail/2/20000003.html">${long}</a>`);
  assert.ok(!/[\uD800-\uDBFF]$/.test(r.title));
  assert.ok(!/[\uD800-\uDBFF]$/.test(r.summary));
});

t("沒有 html：一行一條連結也收，重複的只算一筆；純文字沒連結 → 0 筆", () => {
  const rows = parseFsboPlain(
    "清水三房 1288萬 https://sale.591.com.tw/home/house/detail/2/19284756.html\nhttps://sale.591.com.tw/home/house/detail/2/19284756.html\nhttps://sale.591.com.tw/home/house/detail/2/19300001.html",
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].title, "清水三房 1288萬");
  assert.equal(rows[0].priceWan, 1288);
  assert.equal(parseFsboPaste("", "清水三房 屋主自售 1288萬").length, 0);
  assert.equal(parseFsboPaste("<p>沒有連結</p>", "https://sale.591.com.tw/home/house/detail/2/19300001.html").length, 1);
});

t("電話：手機統一成 09xx-xxx-xxx，帶姓名空白橫線全形都撈得到", () => {
  assert.equal(extractPhone("王先生 0912 345 678"), "0912-345-678");
  assert.equal(extractPhone("0912-345-678"), "0912-345-678");
  assert.equal(extractPhone("電話：０９１２３４５６７８"), "0912-345-678");
  assert.equal(extractPhone("(04)2622-1234"), "04-2622-1234");
  assert.equal(extractPhone("04 2622 1234"), "04-2622-1234");
  assert.equal(extractPhone("編號 19284756，開價 1288 萬"), "");
  assert.equal(extractPhone(""), "");
});

t("轉接號碼的分機要留著；tel 連結用逗號接分機", () => {
  assert.equal(extractPhone("屋主甲 0900-000-123轉7654321 房聊"), "0900-000-123轉7654321");
  assert.equal(extractPhone("0900000123 轉 7654321"), "0900-000-123轉7654321");
  assert.equal(telHref("0900-000-123轉7654321"), "tel:0900000123,7654321");
  assert.equal(telHref("0912-345-678"), "tel:0912345678");
  assert.equal(telHref("04-2622-1234"), "tel:0426221234");
});

t("標題與摘要不留電話（還沒認領的人也看得到這兩欄）", () => {
  assert.equal(stripPhones("屋主甲 ｜ 0900-000-123轉7654321 ｜ 房聊"), "屋主甲 ｜ 房聊");
  assert.equal(stripPhones("屋主 0912 345 678"), "屋主");
  assert.equal(stripPhones("1,288萬 38.5坪 5F/12F"), "1,288萬 38.5坪 5F/12F");
  const [r] = parseFsboHtml('<a href="/home/house/detail/2/20000021.html">自售三房 0912-345-678</a><p>屋主 王先生 0900-000-123轉7654321</p><p>1,288萬</p>');
  assert.ok(!/09\d\d/.test(r.title + r.summary), r.title + " / " + r.summary);
  assert.equal(r.priceWan, 1288);
});

t("物件頁整頁文字：認得出編號、組得出網址、電話拿帶分機那支、不拿客服市話", () => {
  const text = [
    "591房屋交易 客服 02-5572-2000",
    "梧棲 近市場 公寓三樓 屋主自售",
    "538 萬",
    "22.1 萬/坪",
    "3房2廳1衛 格局",
    "35年 屋齡",
    "24.4坪 權狀坪數",
    "3F/5F 樓層",
    "屋主甲 （屋主聲明：仲介勿擾）",
    "0900-000-123轉7654321",
    "當前房屋（20000031）",
    "型態：公寓",
    "屋況特色",
    "推薦物件 0911-111-111 999萬",
  ].join("\n");
  assert.equal(detailIdOf(text), "20000031");
  assert.equal(detailIdOf("清水三房 屋主自售 1288萬"), null);
  const row = parseMany(text)[0] ?? null;
  const d = detailToFsbo("20000031", row, text);
  assert.equal(d.key, "591:20000031");
  assert.equal(d.url, "https://sale.591.com.tw/home/house/detail/2/20000031.html");
  assert.equal(parse591Link(d.url)?.id, "20000031");
  assert.equal(d.phone, "0900-000-123轉7654321");
  assert.ok(!/09\d\d/.test(d.title + d.summary));
  // 照片：從他貼的 html 拿第一張 /house/ 底下的圖，logo 與別站的不拿
  const html =
    '<img src="https://www.591.com.tw/images/logo.png"><img src="https://cdn.example.com/house/x.jpg">' +
    '<img src="data:image/gif;base64,R0" data-src="https://img1.591.com.tw/house/2026/12/17/a_765x517.water3.jpg">' +
    '<img src="https://img2.591.com.tw/house/2026/12/17/b.jpg">';
  assert.equal(pickDetailImage(html), "https://img1.591.com.tw/house/2026/12/17/a_765x517.water3.jpg");
  assert.equal(pickDetailImage('<img src="https://www.591.com.tw/images/logo.png">'), "");
  assert.equal(pickDetailImage(""), "");
  // 解析不到任何欄位也不會炸，至少編號、網址、電話在
  const bare = detailToFsbo("20000032", null, "當前房屋（20000032） 0912345678 客服 02-5572-2000");
  assert.equal(bare.title, "");
  assert.equal(bare.phone, "0912-345-678");
  assert.equal(detailToFsbo("1234567", null, "客服 02-5572-2000").phone, "");
});

t("分頁：open → 還沒人聯繫、contacting → 有人在聯繫、其餘 → 已結束", () => {
  assert.equal(tabOf("open"), "open");
  assert.equal(tabOf("contacting"), "contacting");
  for (const s of ["signed", "refused", "agent", "gone"]) assert.equal(tabOf(s), "done");
});

// ---------------------------------------------------------------- 三個來源站＋外掛送來的頁面（2026-12-21）
// ⚠️ 樂屋網、好房網的網址與頁面都是照已知長相組的假資料，不是真實頁面。

t("連結：樂屋網 sell_item/info?ehid=、好房網 /house/<數字> 收；出租、店家頁、別站不收", () => {
  const r = parseListingLink("https://www.rakuya.com.tw/sell_item/info?ehid=0A1b2c3d4e5f&from=list");
  assert.deepEqual(r, { site: "rakuya", id: "0a1b2c3d4e5f", url: "https://www.rakuya.com.tw/sell_item/info?ehid=0a1b2c3d4e5f", key: "rakuya:0a1b2c3d4e5f" });
  assert.equal(parseListingLink("/sell_item/info?ehid=0a1b2c3d4e5f", "https://www.rakuya.com.tw/sell/result?zipcode=433")?.key, "rakuya:0a1b2c3d4e5f");
  assert.equal(parseListingLink("https://www.rakuya.com.tw/rent_item/info?ehid=0a1b2c3d4e5f"), null);
  assert.equal(parseListingLink("https://www.rakuya.com.tw/store/my/400000"), null);
  assert.equal(parseListingLink("https://www.rakuya.com.tw/sell/result?zipcode=433"), null);
  const h = parseListingLink("https://buy.housefun.com.tw/buy/house/7654321?utm=x");
  assert.deepEqual(h, { site: "housefun", id: "7654321", url: "https://buy.housefun.com.tw/buy/house/7654321", key: "housefun:7654321" });
  assert.equal(parseListingLink("https://buy.housefun.com.tw/region/%E5%8F%B0%E4%B8%AD%E5%B8%82"), null);
  assert.equal(parseListingLink("https://news.housefun.com.tw/news/article/1234567"), null);
  assert.equal(parseListingLink("https://sale.591.com.tw/home/house/detail/2/20000041.html")?.key, "591:20000041");
  assert.equal(parseListingLink("https://market.591.com.tw/1234567"), null);
  assert.equal(parseListingLink("https://www.sinyi.com.tw/buy/house/7654321"), null);
  assert.equal(parseListingLink("javascript:void(0)"), null);
});

t("站別：網址 → 591／樂屋網／好房網；照片只收三個站自己網域的圖", () => {
  assert.equal(siteOfUrl("https://sale.591.com.tw/"), "591");
  assert.equal(siteOfUrl("https://www.rakuya.com.tw/sell/result"), "rakuya");
  assert.equal(siteOfUrl("https://buy.housefun.com.tw/"), "housefun");
  assert.equal(siteOfUrl("http://www.rakuya.com.tw/"), null);
  assert.equal(siteOfUrl("https://rakuya.com.tw.evil.example/"), null);
  assert.equal(siteLabelOfUrl("https://www.rakuya.com.tw/sell_item/info?ehid=0a1b2c3d4e5f"), "樂屋網");
  assert.equal(siteLabelOfUrl("not a url"), "591");
  assert.equal(parseListingImage("https://img.rakuya.com.tw/r1/n100/a/b.jpg"), "https://img.rakuya.com.tw/r1/n100/a/b.jpg");
  assert.equal(parseListingImage("/photo/a.webp", "https://buy.housefun.com.tw/buy/house/7654321"), "https://buy.housefun.com.tw/photo/a.webp");
  assert.equal(parseListingImage("https://cdn.example.com/a.jpg"), "");
  assert.equal(parse591Image("https://img.rakuya.com.tw/r1/a.jpg"), "");
});

t("外掛送來的列表頁：相對連結照那一頁的網址補齊，樂屋的卡片一張一筆、照片跟著", () => {
  const page = "https://www.rakuya.com.tw/sell/result?zipcode=433";
  const html =
    '<div><a href="/sell_item/info?ehid=aaaa11112222"><img data-src="//img.rakuya.com.tw/r1/a.jpg"></a>' +
    '<a href="/sell_item/info?ehid=aaaa11112222">屋主自售 測試路透天</a><p>1,280 萬</p><p>42.5坪</p></div>' +
    '<div><a href="/sell_item/info?ehid=bbbb33334444">測試街電梯三房</a><p>980萬 31坪 來電 0900-000-456</p></div>' +
    '<a href="/store/my/400000">某某房屋</a>';
  const list = parseFsboHtml(html, page);
  assert.equal(list.length, 2);
  assert.equal(list[0].key, "rakuya:aaaa11112222");
  assert.equal(list[0].title, "屋主自售 測試路透天");
  assert.equal(list[0].priceWan, 1280);
  assert.equal(list[0].ping, 42.5);
  assert.equal(list[0].image, "https://img.rakuya.com.tw/r1/a.jpg");
  assert.equal(list[1].priceWan, 980);
  assert.ok(!/0900/.test(list[1].summary), "摘要不准留電話");
});

t("外掛送來的物件頁：編號從網址來；開價坪數先看 og、再看有「總價」字樣的；不拿內文第一個「萬」", () => {
  const link = parseListingLink("https://buy.housefun.com.tw/buy/house/7654321");
  const cap = {
    url: "https://buy.housefun.com.tw/buy/house/7654321",
    title: "測試路邊間透天 - 好房網買屋",
    text: "推薦物件 588 萬\n測試路邊間透天\n總價 1,680 萬\n建坪 45.2 坪\n聯絡屋主 0900-000-789\n客服 02-5572-2000",
    html: '<img src="https://buy.housefun.com.tw/logo.png">',
    ogTitle: "",
    ogDesc: "沙鹿區 透天 四房",
    ogImage: "https://pic.housefun.com.tw/photo/7654321/a.jpg",
  };
  const d = captureToDetail(link, cap, null);
  assert.equal(d.key, "housefun:7654321");
  assert.equal(d.title, "測試路邊間透天");
  assert.equal(d.priceWan, 1680);
  assert.equal(d.ping, 45.2);
  assert.equal(d.summary, "沙鹿區 透天 四房");
  assert.equal(d.image, "https://pic.housefun.com.tw/photo/7654321/a.jpg");
  assert.equal(d.phone, "0900-000-789");
  // og 裡有價錢就用 og 的
  assert.equal(captureToDetail(link, { ...cap, ogTitle: "測試路透天 1,700萬 | 好房網" }, null).priceWan, 1700);
  // 什麼都沒有：不亂猜
  const bare = captureToDetail(link, { ...cap, text: "推薦物件 588 萬", ogDesc: "", ogImage: "https://cdn.example.com/a.jpg" }, null);
  assert.equal(bare.priceWan, null);
  assert.equal(bare.image, "");
  assert.equal(cleanPageTitle("海線三房｜沙鹿區｜591房屋交易網"), "海線三房｜沙鹿區");
  assert.equal(cleanPageTitle("單純的標題"), "單純的標題");
});

t("一筆都沒認到：印出那一頁同站連結的長相，給人看了能改規則", () => {
  const html =
    '<a href="/object/detail/12345678">a</a><a href="/object/detail/87654321">b</a>' +
    '<a href="https://www.rakuya.com.tw/sell/result?zipcode=433&page=2">下一頁</a><a href="https://example.com/x/99999">別站</a>';
  const shapes = linkShapes(html, "https://www.rakuya.com.tw/sell/result?zipcode=433");
  assert.equal(shapes[0], "www.rakuya.com.tw/object/detail/N ×2");
  assert.equal(shapes.length, 2);
  assert.deepEqual(linkShapes(html, "https://example.com/"), []);
});

t("列表上的仲介刊登認得出來、屋主的不誤殺（2026-12-23：全部物件的列表按下去，仲介全進來）", () => {
  const A = (title, summary) => agentListingReason({ title, summary: summary ?? title });
  // 好房網的仲介卡：有「經紀人員」欄
  assert.ok(A("測試社區高樓層三房平車", "測試社區高樓層三房平車 ｜ 黃金曝光 ｜ 台中市清水區測試路 ｜ 看地圖 ｜ 54.39 坪 ｜ 3房(室)2廳2衛 ｜ 9/14 樓 ｜ 18小時前刷新 ｜ 永慶不動產 ｜ 經紀人員 ｜ 值班人員 ｜ 單價 ｜ 17.25萬/坪 ｜ 938 萬"));
  // 好房網另一種卡：只有「坪 / 房 / 品牌」
  assert.ok(A("AI導覽", "AI導覽 ｜ 沙鹿區 ｜ 測試里全新4房車庫別墅 ｜ 41.68坪 / 4房 / 測試不動產 ｜ 1498 萬"));
  // 樂屋網的店鋪卡
  assert.ok(A("測試路大地坪角間別墅", "測試路大地坪角間別墅 ｜ 沙鹿區 ｜ 別墅 ｜ 4房3廳4衛 ｜ 總建 52.96坪 ｜ 2,115 萬 ｜ 優質 ｜ 進入店鋪 ｜ 多衛浴 ｜ 比較 ｜ 立即預約"));
  // 標題自己就寫了
  assert.ok(A("專簽-梧棲低總價大透天"));
  assert.ok(A("市場唯一專任授權-重劃區農地"));
  assert.ok(A("【房仲小明】輕屋齡2房平車"));
  // 屋主的：沒記號、或寫了仲介勿擾
  assert.equal(A("屋主自售 透天 4 房", "屋主自售 透天 4 房 ｜ 沙鹿區 ｜ 屋主 王先生 ｜ 1,288 萬"), null);
  assert.equal(A("自售三房 仲介勿擾", "自售三房 仲介勿擾 ｜ 屋主 陳小姐 ｜ 980 萬"), null);
  assert.equal(A("誠售 房仲勿擾謝謝"), null);
  assert.equal(A("誠售 仲介勿電 謝絕仲介"), null);
  // 摘要黏到下一張卡的店鋪記號：不能算在這一筆頭上
  assert.equal(
    A("測試街三房別墅", "測試街三房別墅 ｜ 沙鹿區 ｜ 透天厝 ｜ 3房2廳3衛 ｜ 1,780 萬 ｜ 多衛浴 ｜ 21小時前更新 ｜ 比較 ｜ 立即預約 ｜ 【房仲小明】另一間 ｜ 優質 ｜ 進入店鋪"),
    null,
  );
});

console.log(`\ncheck:fsbo 全過（${n} 項）`);
