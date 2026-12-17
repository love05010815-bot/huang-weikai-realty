/**
 * npm run check:fsbo —— 屋主自售開發的貼上解析（src/lib/fsbo-text.ts）。
 *
 * ⚠️ 這裡的 HTML 是照「卡片＝圖片連結＋標題連結＋幾行文字」自己組的，**不是 591 真實剪貼簿**
 *    （591 禁止程式抓取，拿不到真樣本）。他第一次真的貼過之後，把那份存下來補進來。
 */
import assert from "node:assert/strict";
import {
  extractPhone,
  findPing,
  findPriceWan,
  parse591Link,
  parseFsboHtml,
  parseFsboPaste,
  parseFsboPlain,
  tabOf,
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
});

const card = (id, title, lines) => `
  <div class="item">
    <a href="https://sale.591.com.tw/home/house/detail/2/${id}.html"><img src="x.jpg" alt="${title}"></a>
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

t("分頁：open → 還沒人聯繫、contacting → 有人在聯繫、其餘 → 已結束", () => {
  assert.equal(tabOf("open"), "open");
  assert.equal(tabOf("contacting"), "contacting");
  for (const s of ["signed", "refused", "agent", "gone"]) assert.equal(tabOf(s), "done");
});

console.log(`\ncheck:fsbo 全過（${n} 項）`);
