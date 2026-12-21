/**
 * 後台 /admin/fsbo ↔ 外掛 的橋（2026-12-21）。
 *
 * 591／樂屋網／好房網頁面上的「送進自售開發」按鈕（fsbo-capture.js）→ 背景程式 → 這裡
 * → window.postMessage({ type: "fsbo:page", id, payload }) 交給後台頁面（解析與寫入都在頁面做，用的是他的後台登入）
 * → 頁面回 { type: "fsbo:page-result", id, ok, text } → 原路回到他正在看的那一頁。
 *
 * 後台頁面掛好監聽才會回 "fsbo:ready"；收到 ready 才跟背景程式報到 ——
 * 沒登入（被導去登入頁）或權限不足的時候頁面不會說 ready，背景程式就知道這個分頁不能收。
 */
(() => {
  "use strict";
  const origin = window.location.origin;
  const pending = new Map();
  let seq = 0;

  document.documentElement.setAttribute("data-fsbo-ext", chrome.runtime.getManifest().version);

  const hello = () => {
    try {
      chrome.runtime.sendMessage({ type: "fsbo:hello" }, () => void chrome.runtime.lastError);
    } catch (e) {
      /* 外掛重新載入中 */
    }
  };

  window.addEventListener("message", (ev) => {
    if (ev.source !== window || !ev.data || typeof ev.data !== "object") return;
    if (ev.data.type === "fsbo:ready") hello();
    else if (ev.data.type === "fsbo:page-result") {
      const send = pending.get(ev.data.id);
      if (!send) return;
      pending.delete(ev.data.id);
      send({ ok: !!ev.data.ok, text: String(ev.data.text || "") });
    }
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || msg.type !== "fsbo:deliver") return false;
    const id = "c" + Date.now() + "-" + (seq += 1);
    pending.set(id, sendResponse);
    window.postMessage({ type: "fsbo:page", id, payload: msg.payload }, origin);
    setTimeout(() => {
      if (!pending.has(id)) return;
      pending.delete(id);
      sendResponse({ ok: false, text: "後台那一頁 40 秒沒有回應。請切到後台分頁看一下（可能要重新登入），再回來按一次。" });
    }, 40000);
    return true; // 非同步回覆
  });

  // 頁面可能比這支程式早掛好、也可能晚：兩邊各喊一次，先後都接得上
  window.postMessage({ type: "fsbo:bridge-here" }, origin);
})();
