// FigPeek — Firefox background script (MV3 event page).
//
// Differences from the Chromium version (../background.js):
// * PDFs are caught with a blocking webRequest.onHeadersReceived listener
//   instead of declarativeNetRequest response-header rules. The decision
//   logic mirrors those rules (adapted from Mozilla's pdf.js Chromium
//   extension, Apache License 2.0).
//   Portions Copyright 2012 Mozilla Foundation, licensed under the Apache
//   License 2.0 (see third_party/pdf.js-LICENSE); modified for FigPeek.
// * Firefox never lets extensions read file:// URLs. If the optional native
//   helper (../native-host, host name "figpeek_host") is installed, local PDFs
//   are read through it: a committed file://….pdf navigation is replaced by
//   the viewer, and the viewer asks the helper for the bytes. Without the
//   helper, local PDFs stay in Firefox's own viewer, and FigPeek can open them
//   from its file picker (menu item "開啟本機 PDF…").

"use strict";

const api = globalThis.browser;
const VIEWER_URL = api.runtime.getURL("pdfjs/web/viewer.html");
const DEFAULTS = { autoOpen: true, linkMode: "all" };
const ALL_SITES = { origins: ["<all_urls>"] };
const HELPER = "figpeek_host";

let settings = { ...DEFAULTS };
const ready = api.storage.local.get(DEFAULTS).then(s => {
  settings = s;
});
api.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") {
    return;
  }
  for (const [key, { newValue }] of Object.entries(changes)) {
    settings[key] = newValue;
  }
});

// ---------------------------------------------------------------------------
// PDF detection
// ---------------------------------------------------------------------------

function header(details, name) {
  return details.responseHeaders?.find(h => h.name.toLowerCase() === name)?.value ?? "";
}

/** Same decisions as the Chromium redirect rules. */
function isPdfResponse(details) {
  if (details.method !== "GET" || details.statusCode < 200 || details.statusCode >= 300) {
    return false;
  }
  const type = header(details, "content-type").split(";")[0].trim().toLowerCase();
  const disposition = header(details, "content-disposition");
  if (/^\s*attachment/i.test(disposition) && details.url.includes("=download")) {
    return false; // a real download (e.g. Google Drive)
  }
  if (type === "application/pdf") {
    return true;
  }
  const octet = type === "application/octet-stream";
  if (octet && /\.pdf\b/i.test(details.url)) {
    return true; // wrong MIME type, but the URL says .pdf
  }
  if ((octet || type === "") && /\.pdf(?:["'\s;]|$)/i.test(disposition)) {
    return true; // wrong MIME type, but Content-Disposition names a .pdf file
  }
  return false;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function viewerUrlFor(pdfUrl) {
  let hash = "";
  const i = pdfUrl.indexOf("#");
  if (i > 0) {
    hash = pdfUrl.slice(i);
    pdfUrl = pdfUrl.slice(0, i);
  }
  return `${VIEWER_URL}?src=${encodeURIComponent(pdfUrl)}${hash}`;
}

function pdfUrlOfViewer(tabUrl) {
  if (!tabUrl?.startsWith(VIEWER_URL)) {
    return null;
  }
  const rest = tabUrl.slice(VIEWER_URL.length);
  const hashIndex = rest.indexOf("#");
  const search = hashIndex >= 0 ? rest.slice(0, hashIndex) : rest;
  if (search.startsWith("?DNR:")) {
    return search.slice(5);
  }
  return new URLSearchParams(search).get("src");
}

// "Open in the browser's own viewer" skips the redirect once for that tab.
// Kept in storage.session so it survives the event page being unloaded.
async function setBypass(tabId) {
  await api.storage.session.set({ [`bypass:${tabId}`]: Date.now() + 30_000 });
}

async function takeBypass(tabId) {
  const key = `bypass:${tabId}`;
  const { [key]: until } = await api.storage.session.get(key);
  if (!until) {
    return false;
  }
  await api.storage.session.remove(key);
  return until > Date.now();
}

// ---------------------------------------------------------------------------
// Local files (native helper)
// ---------------------------------------------------------------------------

function isLocalPdf(url) {
  const u = URL.parse(url);
  return u?.protocol === "file:" && /\.pdf$/i.test(u.pathname);
}

function withoutHash(url) {
  const i = url.indexOf("#");
  return i >= 0 ? url.slice(0, i) : url;
}

// Is the helper installed? Asking starts it once, so remember the answer for
// a while (a "no" only briefly, so installing it takes effect quickly).
let helperCache = { ok: false, until: 0 };
async function helperAvailable() {
  if (Date.now() < helperCache.until) {
    return helperCache.ok;
  }
  let ok = false;
  try {
    ok = (await api.runtime.sendNativeMessage(HELPER, { op: "ping" }))?.op === "pong";
  } catch {
    ok = false;
  }
  helperCache = { ok, until: Date.now() + (ok ? 10 * 60_000 : 15_000) };
  return ok;
}

// The viewer may only have the helper read files the user opened in that tab
// (by navigating to them or with the toolbar button). The viewer page is web
// accessible, so a "?src=file:…" URL made up by a web page gets nothing.
// All of them are kept, so that Back reaches an earlier one.
async function grantedUrls(tabId) {
  const key = `grant:${tabId}`;
  return (await api.storage.session.get(key))[key] ?? [];
}

async function grantLocal(tabId, url) {
  const urls = new Set(await grantedUrls(tabId)).add(withoutHash(url));
  await api.storage.session.set({ [`grant:${tabId}`]: [...urls] });
}

async function isGranted(sender, url) {
  if (!sender.tab || sender.frameId !== 0 || !sender.url?.startsWith(VIEWER_URL)) {
    return false;
  }
  return (await grantedUrls(sender.tab.id)).includes(withoutHash(url));
}

api.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type === "canReadLocal") {
    return isGranted(sender, String(msg.url));
  }
  return undefined;
});

api.webNavigation.onCommitted.addListener(
  async details => {
    if (details.frameId !== 0 || !isLocalPdf(details.url)) {
      return;
    }
    await ready;
    if (!settings.autoOpen || (await takeBypass(details.tabId)) || !(await helperAvailable())) {
      return;
    }
    await grantLocal(details.tabId, details.url);
    // Replace the file:// history entry, so Back does not land on it and
    // bounce straight into the viewer again.
    await api.tabs.update(details.tabId, { url: viewerUrlFor(details.url), loadReplace: true });
  },
  { url: [{ schemes: ["file"] }] }
);

api.tabs.onRemoved.addListener(tabId => {
  api.storage.session.remove([`grant:${tabId}`, `bypass:${tabId}`]);
});

// ---------------------------------------------------------------------------
// Redirect
// ---------------------------------------------------------------------------

api.webRequest.onHeadersReceived.addListener(
  async details => {
    if (details.tabId < 0 || !isPdfResponse(details)) {
      return {};
    }
    await ready;
    if (!settings.autoOpen || (await takeBypass(details.tabId))) {
      return {};
    }
    return { redirectUrl: viewerUrlFor(details.url) };
  },
  { urls: ["<all_urls>"], types: ["main_frame"] },
  ["blocking", "responseHeaders"]
);

// ---------------------------------------------------------------------------
// Toolbar button
// ---------------------------------------------------------------------------

api.action.onClicked.addListener(async tab => {
  // Must be the first call: Firefox only shows the permission prompt while
  // handling the click. Resolves at once if access was already granted.
  const granted = await api.permissions.request(ALL_SITES);
  if (!granted) {
    return;
  }
  const pdf = pdfUrlOfViewer(tab.url);
  if (pdf) {
    await setBypass(tab.id);
    try {
      await api.tabs.update(tab.id, { url: pdf });
    } catch {
      // Firefox does not let extensions open file:// URLs.
      await api.storage.session.remove(`bypass:${tab.id}`);
      api.runtime.sendMessage({ type: "notice", tabId: tab.id, notice: "cannotOpenOriginal" }).catch(() => {});
    }
  } else if (/^(?:https?|file):/.test(tab.url ?? "")) {
    if (tab.url.startsWith("file:")) {
      await grantLocal(tab.id, tab.url);
    }
    await api.tabs.update(tab.id, { url: viewerUrlFor(tab.url) });
  }
});

// ---------------------------------------------------------------------------
// Menus
// ---------------------------------------------------------------------------

async function createMenus() {
  const s = await api.storage.local.get(DEFAULTS);
  await api.menus.removeAll();
  api.menus.create({ id: "open-link", title: "用 FigPeek 開啟這個 PDF 連結", contexts: ["link"] });
  api.menus.create({
    id: "autoOpen",
    type: "checkbox",
    checked: s.autoOpen,
    title: "自動用 FigPeek 開啟所有 PDF",
    contexts: ["action"],
  });
  api.menus.create({
    id: "linkAll",
    type: "checkbox",
    checked: s.linkMode === "all",
    title: "點擊引用文獻、公式等內部連結時也顯示預覽",
    contexts: ["action"],
  });
  api.menus.create({ id: "openLocal", title: "開啟本機 PDF…", contexts: ["action"] });
}

api.menus.onClicked.addListener(async (info, tab) => {
  switch (info.menuItemId) {
    case "open-link":
      await api.tabs.create({ url: viewerUrlFor(info.linkUrl), index: tab ? tab.index + 1 : undefined });
      break;
    case "autoOpen":
      await api.storage.local.set({ autoOpen: info.checked });
      break;
    case "linkAll":
      await api.storage.local.set({ linkMode: info.checked ? "all" : "figtab" });
      break;
    case "openLocal":
      // An empty viewer: use its "Open file" button or drop a PDF on it.
      await api.tabs.create({ url: VIEWER_URL, index: tab ? tab.index + 1 : undefined });
      break;
  }
});

api.runtime.onInstalled.addListener(async () => {
  const stored = await api.storage.local.get(null);
  await api.storage.local.set({ ...DEFAULTS, ...stored });
  await createMenus();
});
