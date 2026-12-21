/**
 * 「送進自售開發」按鈕 —— 在 591／樂屋網／好房網的出售頁面左下角（2026-12-21）。
 *
 * 他自己開著列表頁或物件頁時按一下，**這一頁現在畫面上的內容**就交給後台 /admin/fsbo，
 * 等同他手動 Ctrl+A、Ctrl+C、貼上。回來的結果（新增幾筆）顯示在按鈕旁邊，不用切分頁。
 *
 * 🔴 這支程式不准做的事（三個站的條款都禁止程式自動擷取）：
 *    - 不准自己發任何請求去拿資料（fetch／XHR／開分頁都不行）
 *    - 不准自己翻頁、捲動載入、逐間點開
 *    - 不准幫他點「顯示電話」
 *    - 不准定時或在載入時自動送 —— 只有他按按鈕的那一下才讀頁面
 *
 * 只有開過後台 /admin/fsbo 的那台 Chrome 才會出現按鈕（fsbo-bridge.js 會記一個旗標）；
 * 同事裝同一份外掛，沒開過那一頁就不會看到。
 */
(() => {
  "use strict";
  if (window.top !== window) return;
  const ENABLED_KEY = "fsbo:enabled";
  const MAX_HTML = 6000000;
  const MAX_TEXT = 800000;

  let mounted = false;
  function mount() {
    if (mounted) return;
    mounted = true;
    // 放在 shadow root 裡、掛在 <html> 底下：不吃對方網站的樣式，也不會混進 body 的文字被一起送出去
    const host = document.createElement("div");
    host.id = "fsbo-capture-host";
    host.style.cssText = "position:fixed;left:16px;bottom:16px;z-index:2147483647;";
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML =
      "<style>" +
      ".box{display:flex;flex-direction:column;align-items:flex-start;gap:6px;font:14px/1.5 system-ui,'Microsoft JhengHei',sans-serif}" +
      "button{all:unset;cursor:pointer;background:#1f6f5c;color:#fff;padding:10px 16px;border-radius:999px;font-weight:700;box-shadow:0 4px 14px rgba(0,0,0,.28)}" +
      "button:hover{background:#17574a}button[disabled]{opacity:.6;cursor:wait}" +
      ".msg{max-width:340px;background:#fff;color:#1c2b27;border-radius:10px;padding:8px 12px;box-shadow:0 4px 14px rgba(0,0,0,.22);border-left:4px solid #1f6f5c;word-break:break-all}" +
      ".msg.bad{border-left-color:#c0392b}.msg[hidden]{display:none}" +
      "</style>" +
      '<div class="box"><div class="msg" hidden></div><button type="button">送進自售開發</button></div>';
    const btn = root.querySelector("button");
    const msg = root.querySelector(".msg");
    const say = (text, bad) => {
      msg.textContent = text;
      msg.className = bad ? "msg bad" : "msg";
      msg.hidden = !text;
    };
    msg.addEventListener("click", () => say(""));

    btn.addEventListener("click", () => {
      btn.disabled = true;
      say("送出中…");
      let payload;
      try {
        payload = readPage();
      } catch (e) {
        btn.disabled = false;
        say("讀不到這一頁：" + String(e && e.message ? e.message : e), true);
        return;
      }
      try {
        chrome.runtime.sendMessage({ type: "fsbo:capture", payload }, (r) => {
          btn.disabled = false;
          const err = chrome.runtime.lastError;
          if (err) say("外掛剛更新過，請把這一頁重新整理再按一次。（" + err.message + "）", true);
          else if (!r) say("後台沒有回應，請再按一次。", true);
          else say(r.text || r.error || (r.ok ? "送進去了。" : "沒有成功，請再按一次。"), !r.ok);
        });
      } catch (e) {
        btn.disabled = false;
        say("外掛剛更新過，請把這一頁重新整理再按一次。", true);
      }
    });

    document.documentElement.appendChild(host);
  }

  const meta = (name) => {
    const el = document.querySelector('meta[property="' + name + '"], meta[name="' + name + '"]');
    return el && el.content ? String(el.content).slice(0, 1000) : "";
  };

  /** 只讀「現在畫面上已經有的」：body 的文字與 html（拿掉 script／style 這些用不到又很大的） */
  function readPage() {
    const clone = document.body.cloneNode(true);
    clone.querySelectorAll("script,style,noscript,svg,iframe,link,template,canvas,video").forEach((n) => n.remove());
    return {
      v: 1,
      url: location.href,
      title: document.title || "",
      text: (document.body.innerText || "").slice(0, MAX_TEXT),
      html: clone.innerHTML.slice(0, MAX_HTML),
      ogTitle: meta("og:title"),
      ogDesc: meta("og:description") || meta("description"),
      ogImage: meta("og:image"),
    };
  }

  try {
    chrome.storage.local.get(ENABLED_KEY, (o) => {
      if (!chrome.runtime.lastError && o && o[ENABLED_KEY]) mount();
    });
    // 他剛開過後台那一頁 → 已經開著的這些分頁不用重新整理就長出按鈕
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[ENABLED_KEY] && changes[ENABLED_KEY].newValue) mount();
    });
  } catch (e) {
    /* 外掛被停用或重新載入中：這一頁就不顯示按鈕 */
  }
})();
