// FigPeek — background service worker.
//
// * Redirects PDF documents to the bundled pdf.js viewer (with the FigPeek
//   add-on) using declarativeNetRequest. The rule set is adapted from
//   Mozilla's pdf.js Chromium extension (extensions/chromium/pdfHandler.js,
//   Apache License 2.0).
//   Portions Copyright 2012 Mozilla Foundation, licensed under the Apache
//   License 2.0 (see third_party/pdf.js-LICENSE); modified for FigPeek.
// * Toolbar button: open the current tab's PDF in FigPeek, or — when already
//   in FigPeek — go back to the browser's own viewer.
// * Context menus for settings.

"use strict";

const VIEWER_URL = chrome.runtime.getURL("pdfjs/web/viewer.html");
const DEFAULTS = { autoOpen: true, linkMode: "all" };

// ---------------------------------------------------------------------------
// Redirect rules
// ---------------------------------------------------------------------------

function redirectRules() {
  const IGNORE = { type: "allow" };
  const REDIRECT = {
    type: "redirect",
    // DNR cannot URL-encode the match, so the URL is appended verbatim and
    // parsed by the viewer ("?DNR:<url>").
    redirect: { regexSubstitution: VIEWER_URL + "?DNR:\\0" },
  };
  const rules = [
    {
      // Local files (only works when "Allow access to file URLs" is on;
      // otherwise handled by webNavigation below).
      condition: { regexFilter: "^file://.*\\.[Pp][Dd][Ff]$", resourceTypes: ["main_frame"] },
      action: REDIRECT,
    },
    {
      // Sites such as Google Drive use "=download" for real downloads.
      condition: {
        urlFilter: "=download",
        resourceTypes: ["main_frame"],
        responseHeaders: [{ header: "content-disposition", values: ["attachment*"] }],
      },
      action: IGNORE,
    },
    {
      condition: {
        regexFilter: "^.*$",
        excludedRequestMethods: ["post"],
        resourceTypes: ["main_frame"],
        responseHeaders: [{ header: "content-type", values: ["application/pdf", "application/pdf;*"] }],
      },
      action: REDIRECT,
    },
    {
      // Wrong MIME type, but the URL says .pdf
      condition: {
        regexFilter: "^.*\\.pdf\\b.*$",
        excludedRequestMethods: ["post"],
        resourceTypes: ["main_frame"],
        responseHeaders: [
          { header: "content-type", values: ["application/octet-stream", "application/octet-stream;*"] },
        ],
      },
      action: REDIRECT,
    },
    {
      // Wrong MIME type, but Content-Disposition names a .pdf file
      condition: {
        regexFilter: "^.*$",
        excludedRequestMethods: ["post"],
        resourceTypes: ["main_frame"],
        responseHeaders: [{ header: "content-disposition", values: ["*.pdf", '*.pdf"*', "*.pdf'*"] }],
        excludedResponseHeaders: [
          {
            header: "content-type",
            excludedValues: ["application/octet-stream", "application/octet-stream;*"],
          },
        ],
      },
      action: REDIRECT,
    },
  ];
  rules.forEach((rule, i) => {
    rule.id = i + 1;
    rule.priority = rules.length - i;
  });
  return rules;
}

async function syncRules() {
  const { autoOpen } = await chrome.storage.local.get(DEFAULTS);
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existing.map(r => r.id),
    addRules: autoOpen ? redirectRules() : [],
  });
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

/** The PDF URL shown in a FigPeek viewer tab, or null. */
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

/** Opens `url` in the browser's own viewer, bypassing our redirect once. */
async function openWithoutFigPeek(tabId, url) {
  const ruleId = tabId + 1;
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [ruleId],
    addRules: [
      {
        id: ruleId,
        priority: 100,
        condition: { tabIds: [tabId], resourceTypes: ["main_frame"] },
        action: { type: "allow" },
      },
    ],
  });
  bypassTabs.add(tabId);
  await chrome.tabs.update(tabId, { url });
  setTimeout(() => clearBypass(tabId), 30_000);
}

const bypassTabs = new Set();
async function clearBypass(tabId) {
  bypassTabs.delete(tabId);
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [tabId + 1] });
}

// ---------------------------------------------------------------------------
// Context menus
// ---------------------------------------------------------------------------

async function createMenus() {
  const s = await chrome.storage.local.get(DEFAULTS);
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({
    id: "open-link",
    title: "用 FigPeek 開啟這個 PDF 連結",
    contexts: ["link"],
  });
  chrome.contextMenus.create({
    id: "autoOpen",
    type: "checkbox",
    checked: s.autoOpen,
    title: "自動用 FigPeek 開啟所有 PDF",
    contexts: ["action"],
  });
  chrome.contextMenus.create({
    id: "linkAll",
    type: "checkbox",
    checked: s.linkMode === "all",
    title: "點擊引用文獻、公式等內部連結時也顯示預覽",
    contexts: ["action"],
  });
  chrome.contextMenus.create({
    id: "fileAccess",
    title: "開啟本機 PDF 需要的權限設定…",
    contexts: ["action"],
  });
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  switch (info.menuItemId) {
    case "open-link":
      chrome.tabs.create({ url: viewerUrlFor(info.linkUrl), index: tab ? tab.index + 1 : undefined });
      break;
    case "autoOpen":
      await chrome.storage.local.set({ autoOpen: info.checked });
      await syncRules();
      break;
    case "linkAll":
      await chrome.storage.local.set({ linkMode: info.checked ? "all" : "figtab" });
      break;
    case "fileAccess":
      chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
      break;
  }
});

// ---------------------------------------------------------------------------
// Toolbar button
// ---------------------------------------------------------------------------

chrome.action.onClicked.addListener(async tab => {
  const pdf = pdfUrlOfViewer(tab.url);
  if (pdf) {
    await openWithoutFigPeek(tab.id, pdf);
  } else if (/^(?:https?|file):/.test(tab.url ?? "")) {
    await chrome.tabs.update(tab.id, { url: viewerUrlFor(tab.url) });
  }
});

// ---------------------------------------------------------------------------
// Navigation hooks
// ---------------------------------------------------------------------------

// Without "Allow access to file URLs" DNR does not see file:// requests;
// open the viewer anyway so it can explain how to enable access.
chrome.webNavigation.onBeforeNavigate.addListener(
  async details => {
    if (details.frameId !== 0 || bypassTabs.has(details.tabId)) {
      return;
    }
    const { autoOpen } = await chrome.storage.local.get(DEFAULTS);
    if (!autoOpen) {
      return;
    }
    const allowed = await new Promise(r => chrome.extension.isAllowedFileSchemeAccess(r));
    if (!allowed) {
      chrome.tabs.update(details.tabId, { url: viewerUrlFor(details.url) });
    }
  },
  { url: [{ urlPrefix: "file://", pathSuffix: ".pdf" }, { urlPrefix: "file://", pathSuffix: ".PDF" }] }
);

chrome.webNavigation.onCommitted.addListener(details => {
  if (details.frameId === 0 && bypassTabs.has(details.tabId) && !details.url.startsWith(VIEWER_URL)) {
    clearBypass(details.tabId);
  }
});

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get(null);
  await chrome.storage.local.set({ ...DEFAULTS, ...stored });
  await createMenus();
  await syncRules();
});

chrome.runtime.onStartup.addListener(syncRules);
