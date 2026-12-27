// FigPeek — viewer add-on for the pdf.js generic viewer.
//
// * Marks in-text references ("Figure 3", "Fig. 2b", "Table IV", "圖 3-1") on
//   every rendered page.
// * Clicking a reference — or an internal link such as a citation or an
//   equation number — opens a floating preview of the target instead of
//   jumping there. Ctrl/⌘-click keeps the original "jump" behaviour.
//
// Loaded by pdfjs/web/viewer.html *before* viewer.mjs, so that the
// "webviewerloaded" event can be observed.

import {
  analyzePage,
  captionRegion,
  destRegion,
  findRefsInText,
} from "./locate.mjs";

// WebExtension API: `browser` in Firefox, `chrome` in Chromium (both promise-based in MV3).
const ext = globalThis.browser?.storage ? globalThis.browser : globalThis.chrome?.storage ? globalThis.chrome : null;
const isFirefox = !!ext && ext.runtime.getURL("").startsWith("moz-extension:");
const settings = { linkMode: "all" }; // "all" | "figtab"
const MSG = {
  searching: "正在尋找",
  notFound: label => `找不到 ${label} 的圖說。這份 PDF 可能是掃描檔（沒有文字層），或圖說格式比較特別。`,
  page: n => `第 ${n} 頁`,
  goto: "跳到該處 (Ctrl/⌘+點擊)",
  pin: "釘選：點其他地方時不關閉",
  zoomIn: "放大",
  zoomOut: "縮小",
  toggle: "切換：裁切範圍 / 整頁",
  close: "關閉 (Esc)",
  fileAccess:
    "FigPeek 無法讀取本機檔案。要讓它直接開啟，請到 chrome://extensions → FigPeek →「詳細資料」，開啟「允許存取檔案網址」，然後重新整理此頁。或者按下方按鈕選擇這個檔案，也可以把 PDF 拖進這個視窗。",
  fileAccessFirefox: name =>
    `Firefox 不允許擴充功能直接讀取本機檔案${name ? `「${name}」` : ""}。請按下方按鈕再選一次這個檔案，或把它拖進這個視窗。安裝 FigPeek 本機小幫手後，本機 PDF 就能直接開啟（見說明文件）。`,
  pickLocal: name => `要開啟本機檔案${name ? `「${name}」` : ""}，請按下方按鈕選擇它，或把它拖進這個視窗。`,
  helperFailed: (name, why) =>
    `本機小幫手無法讀取${name ? `「${name}」` : "這個檔案"}：${why}。請按下方按鈕選擇檔案，或把它拖進這個視窗。`,
  helperErrors: {
    "not-found": "找不到檔案",
    denied: "沒有讀取權限",
    "not-pdf": "這不是 PDF 檔",
    "too-large": "檔案超過 1 GB",
  },
  cannotOpenOriginal:
    "Firefox 不允許擴充功能開啟本機網址，所以無法切換回內建檢視器。若要用內建檢視器看本機 PDF，請在 FigPeek 圖示上按右鍵，取消「自動用 FigPeek 開啟所有 PDF」，再重新開啟檔案。",
  openLocal: "請選擇要開啟的 PDF，或把檔案拖進這個視窗。",
  loadFailed: "無法載入這份 PDF。請確認已在 about:addons → FigPeek →「權限」中允許「存取所有網站的資料」。",
  pickFile: "選擇 PDF 檔案…",
  dismiss: "關閉",
};

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

document.addEventListener("webviewerloaded", () => {
  const options = window.PDFViewerApplicationOptions;
  options.set("defaultUrl", ""); // we open the document ourselves
  boot();
});

async function boot() {
  const app = window.PDFViewerApplication;
  if (ext) {
    Object.assign(settings, await ext.storage.local.get(settings));
    ext.storage.onChanged.addListener(changes => {
      if (changes.linkMode) {
        settings.linkMode = changes.linkMode.newValue;
      }
    });
  }
  await app.initializedPromise;
  wire(app);
  if (ext?.tabs?.getCurrent) {
    const tabId = (await ext.tabs.getCurrent())?.id;
    ext.runtime.onMessage.addListener(msg => {
      if (msg?.type === "notice" && msg.tabId === tabId && MSG[msg.notice]) {
        showBanner(MSG[msg.notice]);
      }
    });
  }

  const src = sourceUrl();
  if (src) {
    openSource(app, src);
  } else {
    showBanner(MSG.openLocal, { pick: true });
  }
}

/** The PDF to open: "?DNR:<raw url>" (from the redirect rules) or "?src=<encoded url>". */
function sourceUrl() {
  const { search } = location;
  if (search.startsWith("?DNR:")) {
    return search.slice(5);
  }
  const src = new URLSearchParams(search).get("src");
  return src || null;
}

async function openSource(app, url) {
  if (url.startsWith("file:") && isFirefox) {
    await openLocalFirefox(app, url);
    return;
  }
  try {
    await app.open({ url, originalUrl: url, withCredentials: true });
  } catch (ex) {
    if (url.startsWith("file:") && ext?.extension?.isAllowedFileSchemeAccess) {
      if (!(await ext.extension.isAllowedFileSchemeAccess())) {
        showBanner(MSG.fileAccess, { pick: true });
      }
    } else if (isFirefox) {
      showBanner(MSG.loadFailed);
    }
    console.error("FigPeek: failed to open", url, ex);
  }
}

/**
 * Firefox: extensions cannot read file:// URLs, so ask the native helper
 * (see ../native-host) for the bytes. Falls back to the file picker.
 */
async function openLocalFirefox(app, url) {
  const name = fileName(url);
  let file;
  try {
    file = await readWithHelper(url);
  } catch (ex) {
    console.warn("FigPeek: local helper:", ex.code, ex.message);
    const text =
      ex.code === "no-helper"
        ? MSG.fileAccessFirefox(name)
        : ex.code === "not-granted"
          ? MSG.pickLocal(name)
          : MSG.helperFailed(name, MSG.helperErrors[ex.code] ?? ex.message);
    showBanner(text, { pick: true });
    return;
  }
  try {
    await app.open({ data: file.data, filename: file.name || name });
  } catch (ex) {
    console.error("FigPeek: failed to open", url, ex);
  }
}

const HELPER = "figpeek_host";

function helperError(code, message = code) {
  return Object.assign(new Error(message), { code });
}

/** Reads a local PDF through the native helper: { data: Uint8Array, name }. */
async function readWithHelper(url) {
  if (!ext?.runtime?.connectNative) {
    throw helperError("no-helper");
  }
  if (!(await ext.runtime.sendMessage({ type: "canReadLocal", url }))) {
    throw helperError("not-granted");
  }
  return new Promise((resolve, reject) => {
    const port = ext.runtime.connectNative(HELPER);
    let data = null;
    let name = "";
    let offset = 0;
    const finish = (err, value) => {
      port.disconnect();
      err ? reject(err) : resolve(value);
    };
    port.onMessage.addListener(msg => {
      switch (msg?.op) {
        case "meta":
          data = new Uint8Array(msg.size);
          name = msg.name;
          break;
        case "chunk":
          if (!data) {
            finish(helperError("io", "protocol error"));
            return;
          }
          offset += data.subarray(offset).setFromBase64(msg.data).written;
          break;
        case "end":
          if (data && offset === data.length) {
            finish(null, { data, name });
          } else {
            finish(helperError("io", "incomplete file"));
          }
          break;
        case "error":
          finish(helperError(msg.code, msg.message));
          break;
      }
    });
    // Also fires when the helper is not installed or could not be started.
    port.onDisconnect.addListener(p => {
      reject(helperError(p.error ? "no-helper" : "io", p.error?.message ?? "helper exited"));
    });
    port.postMessage({ op: "read", url: url.split("#")[0] });
  });
}

/** Last path segment of a URL, decoded ("paper.pdf"), or "" if there is none. */
function fileName(url) {
  const last = (URL.parse(url)?.pathname ?? "").split("/").pop();
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/**
 * Show a notice at the top of the viewer. With `pick`, it has a button that
 * opens pdf.js's file picker (the click is the user gesture the picker needs).
 * The notice goes away by itself once any document has loaded.
 */
function showBanner(text, { pick = false } = {}) {
  hideBanner();
  const div = document.createElement("div");
  div.className = "fp-banner";
  div.setAttribute("role", "status");
  const p = document.createElement("p");
  p.textContent = text;
  const actions = document.createElement("div");
  actions.className = "fp-banner-actions";
  if (pick) {
    const btn = bannerButton(MSG.pickFile, "fp-banner-primary");
    btn.addEventListener("click", () => {
      window.PDFViewerApplication.eventBus.dispatch("openfile", { source: window });
    });
    actions.append(btn);
  }
  const close = bannerButton(MSG.dismiss);
  close.addEventListener("click", hideBanner);
  actions.append(close);
  div.append(p, actions);
  document.body.append(div);
}

function bannerButton(label, className = "") {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = className;
  btn.textContent = label;
  return btn;
}

function hideBanner() {
  document.querySelector(".fp-banner")?.remove();
}

// ---------------------------------------------------------------------------
// Per-document caches
// ---------------------------------------------------------------------------

let currentDoc = null;
let pageInfoCache = new Map(); // pageIndex -> Promise<info>
let annotCache = new Map(); // pageNumber -> Map(id -> annotation)

function resetCaches(doc) {
  currentDoc = doc;
  pageInfoCache = new Map();
  annotCache = new Map();
}

function pageInfo(doc, pageIndex) {
  let p = pageInfoCache.get(pageIndex);
  if (!p) {
    p = (async () => {
      const page = await doc.getPage(pageIndex + 1);
      const viewport = page.getViewport({ scale: 1 });
      const text = await page.getTextContent();
      return analyzePage(text, viewport);
    })();
    pageInfoCache.set(pageIndex, p);
  }
  return p;
}

// ---------------------------------------------------------------------------
// Wiring into the viewer
// ---------------------------------------------------------------------------

function wire(app) {
  const { eventBus } = app;
  const container = app.appConfig.mainContainer; // #viewerContainer

  eventBus.on("documentloaded", () => {
    hideBanner();
    resetCaches(app.pdfDocument);
    closeAll(true);
  });
  eventBus.on("textlayerrendered", ({ source, pageNumber }) => {
    if (app.pdfDocument !== currentDoc) {
      resetCaches(app.pdfDocument);
    }
    decoratePage(source, pageNumber);
  });
  eventBus.on("annotationlayerrendered", async ({ source, pageNumber }) => {
    if (annotCache.has(pageNumber) || !source.pdfPage) {
      return;
    }
    const map = new Map();
    annotCache.set(pageNumber, map);
    try {
      for (const a of await source.pdfPage.getAnnotations({ intent: "display" })) {
        if (a.subtype === "Link" && a.dest) {
          map.set(a.id, a);
        }
      }
    } catch (ex) {
      console.warn("FigPeek: getAnnotations failed", ex);
    }
  });

  // Click: capture phase, so that we run before pdf.js' link handlers.
  container.addEventListener("click", evt => onClick(app, evt), true);

  // Hover feedback (pointer cursor + highlight) for marked references.
  let raf = 0;
  let lastEvt = null;
  container.addEventListener("mousemove", evt => {
    lastEvt = evt;
    if (!raf) {
      raf = requestAnimationFrame(() => {
        raf = 0;
        updateHover(lastEvt);
      });
    }
  });
  container.addEventListener("mouseleave", () => updateHover(null));

  // Close transient popups on outside clicks, Esc closes the newest one.
  document.addEventListener(
    "pointerdown",
    evt => {
      if (!evt.target.closest?.(".fp-popup")) {
        closeAll(false);
      }
    },
    true
  );
  window.addEventListener(
    "keydown",
    evt => {
      if (evt.key === "Escape" && popups.length) {
        popups.at(-1).close();
        evt.preventDefault();
        evt.stopImmediatePropagation();
      }
    },
    true
  );
}

// ---------------------------------------------------------------------------
// Reference marks
// ---------------------------------------------------------------------------

/**
 * Finds references in the text layer of a page and draws non-interactive
 * marks over them (in % of the page, so they survive zooming).
 */
function decoratePage(pageView, pageNumber) {
  const textLayer = pageView.textLayer?.div;
  const pageDiv = pageView.div;
  if (!textLayer || !pageDiv) {
    return;
  }
  pageDiv.querySelector(":scope > .fp-refLayer")?.remove();

  // Concatenate the text nodes, remembering where each one starts.
  const nodes = [];
  let text = "";
  const walker = document.createTreeWalker(textLayer, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) {
      nodes.push({ node: n, start: text.length });
      text += n.data;
    } else if (n.nodeName === "BR") {
      text += "\n";
    }
  }
  const refs = findRefsInText(text);
  if (!refs.length) {
    return;
  }

  const locate = offset => {
    // last node whose start <= offset
    let lo = 0;
    let hi = nodes.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (nodes[mid].start <= offset) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    const { node, start } = nodes[lo];
    return [node, Math.min(offset - start, node.data.length)];
  };

  const base = textLayer.getBoundingClientRect();
  if (!base.width || !base.height) {
    return;
  }
  const layer = document.createElement("div");
  layer.className = "fp-refLayer";
  const range = document.createRange();
  for (const ref of refs) {
    try {
      range.setStart(...locate(ref.start));
      range.setEnd(...locate(ref.end));
    } catch {
      continue;
    }
    for (const r of range.getClientRects()) {
      if (r.width < 1 || r.height < 1) {
        continue;
      }
      const mark = document.createElement("div");
      mark.className = "fp-ref";
      mark.dataset.key = ref.key;
      mark.dataset.label = ref.label;
      mark.style.left = `${(100 * (r.left - base.left)) / base.width}%`;
      mark.style.top = `${(100 * (r.top - base.top)) / base.height}%`;
      mark.style.width = `${(100 * r.width) / base.width}%`;
      mark.style.height = `${(100 * r.height) / base.height}%`;
      layer.append(mark);
    }
  }
  pageDiv.append(layer);
  pageDiv.dataset.fpPage = String(pageNumber);
}

function hitRef(evt) {
  const pageDiv = evt.target.closest?.(".page");
  if (!pageDiv) {
    return null;
  }
  const pad = 2;
  for (const mark of pageDiv.querySelectorAll(".fp-refLayer > .fp-ref")) {
    const r = mark.getBoundingClientRect();
    if (
      evt.clientX >= r.left - pad &&
      evt.clientX <= r.right + pad &&
      evt.clientY >= r.top - pad &&
      evt.clientY <= r.bottom + pad
    ) {
      return mark;
    }
  }
  return null;
}

let hovered = null;
function updateHover(evt) {
  const mark = evt ? hitRef(evt) : null;
  if (mark === hovered) {
    return;
  }
  hovered?.classList.remove("fp-hover");
  hovered = mark;
  if (mark) {
    mark.classList.add("fp-hover");
  }
  document.body.classList.toggle("fp-pointer", !!mark);
}

// ---------------------------------------------------------------------------
// Clicks
// ---------------------------------------------------------------------------

function internalLinkAt(evt) {
  const a = evt.target.closest?.(".annotationLayer section[data-internal-link] > a");
  if (!a) {
    return null;
  }
  const section = a.parentElement;
  const pageDiv = section.closest(".page");
  const pageNumber = Number(pageDiv?.dataset.pageNumber);
  const annot = annotCache.get(pageNumber)?.get(section.dataset.annotationId);
  return annot ? { a, section, pageNumber, annot } : null;
}

function onClick(app, evt) {
  if (evt.button !== 0 || !app.pdfDocument) {
    return;
  }
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed && sel.toString().trim()) {
    return; // the user was selecting text
  }
  const mark = hitRef(evt);
  const link = internalLinkAt(evt);
  if (!mark && !link) {
    return;
  }
  if (!mark && settings.linkMode !== "all") {
    return; // only figure/table previews are wanted
  }
  const jump = evt.ctrlKey || evt.metaKey;
  if (jump && link) {
    return; // let pdf.js follow the link
  }
  evt.preventDefault();
  evt.stopPropagation();

  const pageNumber = Number(evt.target.closest(".page")?.dataset.pageNumber) || app.page;
  const anchor = (mark ?? link.section).getBoundingClientRect();
  const request = {
    key: mark?.dataset.key ?? null,
    label: mark?.dataset.label ?? null,
    link: link?.annot ?? null,
    linkText: link?.annot.overlaidText ?? "",
    fromPage: pageNumber - 1,
  };
  if (jump) {
    resolveTarget(app, request).then(t => t && gotoTarget(app, t));
    return;
  }
  const popup = new Popup(app, anchor);
  popup.load(request);
}

// ---------------------------------------------------------------------------
// Resolving targets
// ---------------------------------------------------------------------------

async function resolveDest(doc, dest) {
  const explicit = typeof dest === "string" ? await doc.getDestination(dest) : dest;
  if (!Array.isArray(explicit)) {
    return null;
  }
  const [ref, mode, ...args] = explicit;
  let pageIndex;
  if (ref && typeof ref === "object") {
    pageIndex = await doc.getPageIndex(ref);
  } else if (Number.isInteger(ref)) {
    pageIndex = ref;
  } else {
    return null;
  }
  let x = null;
  let y = null;
  switch (mode?.name) {
    case "XYZ":
      [x, y] = args;
      break;
    case "FitH":
    case "FitBH":
      [y] = args;
      break;
    case "FitR":
      x = args[0];
      y = args[3];
      break;
    case "FitV":
    case "FitBV":
      [x] = args;
      break;
  }
  const page = await doc.getPage(pageIndex + 1);
  const viewport = page.getViewport({ scale: 1 });
  const [vx, vy] = viewport.convertToViewportPoint(x ?? 0, y ?? page.view[3]);
  return {
    pageIndex,
    x: x === null ? null : vx,
    y: y === null ? null : vy,
    explicit,
    name: typeof dest === "string" ? dest : "",
  };
}

/** Search order: preferred pages first, then outwards from `from`. */
function* pageOrder(numPages, preferred, from) {
  const seen = new Set();
  for (const p of preferred) {
    if (p >= 0 && p < numPages && !seen.has(p)) {
      seen.add(p);
      yield p;
    }
  }
  for (let d = 0; d < numPages; d++) {
    for (const p of [from + d, from - d]) {
      if (p >= 0 && p < numPages && !seen.has(p)) {
        seen.add(p);
        yield p;
      }
    }
  }
}

async function findCaption(doc, key, preferred, from, onProgress) {
  let weak = null;
  for (const pageIndex of pageOrder(doc.numPages, preferred, from)) {
    onProgress?.(pageIndex);
    const info = await pageInfo(doc, pageIndex);
    let best = null;
    for (const c of info.captions) {
      if (c.key === key && (!best || c.score > best.score)) {
        best = c;
      }
    }
    if (!best) {
      continue;
    }
    if (best.score >= 2) {
      return { pageIndex, info, caption: best };
    }
    if (!weak || best.score > weak.caption.score) {
      weak = { pageIndex, info, caption: best };
    }
  }
  return weak;
}

function linkTitle(text) {
  const t = (text ?? "").trim();
  if (!t) {
    return "連結目標";
  }
  return /^\d+[a-z]?$/.test(t) ? `[${t}]` : t;
}

function looksSmallTarget(dest, linkText) {
  const name = dest?.name ?? "";
  return (
    /^(?:cite|bib|equation|eq|footnote|Hfootnote)\b/i.test(name) ||
    /^\s*[[(]?\s*\d+[a-z]?\s*[\])]?\s*$/.test(linkText) || // [12] (3)
    /\b(?:19|20)\d{2}[a-z]?\b/.test(linkText) // author–year
  );
}

/**
 * @returns {Promise<null | {kind: "caption"|"dest", pageIndex, rect, title, dest}>}
 */
async function resolveTarget(app, req, onProgress) {
  const doc = app.pdfDocument;
  let dest = null;
  if (req.link) {
    try {
      dest = await resolveDest(doc, req.link.dest);
    } catch (ex) {
      console.warn("FigPeek: cannot resolve destination", ex);
    }
  }
  if (req.key) {
    const preferred = dest ? [dest.pageIndex] : [];
    const found = await findCaption(doc, req.key, preferred, req.fromPage, onProgress);
    // With a link, only trust a caption that is on the link's target page.
    if (found && (!dest || found.pageIndex === dest.pageIndex || found.caption.score >= 2.5)) {
      return {
        kind: "caption",
        pageIndex: found.pageIndex,
        rect: captionRegion(found.info, found.caption),
        title: req.label,
        dest,
      };
    }
  }
  if (dest) {
    const info = await pageInfo(doc, dest.pageIndex);
    return {
      kind: "dest",
      pageIndex: dest.pageIndex,
      rect: destRegion(info, dest.x, dest.y, looksSmallTarget(dest, req.linkText)),
      title: req.label ?? linkTitle(req.linkText),
      dest,
    };
  }
  return null;
}

function gotoTarget(app, target) {
  if (target.kind === "dest") {
    app.pdfLinkService.goToDestination(target.dest.explicit);
    return;
  }
  app.pdfDocument.getPage(target.pageIndex + 1).then(page => {
    const viewport = page.getViewport({ scale: 1 });
    const [x, y] = viewport.convertToPdfPoint(target.rect.x0, target.rect.y0);
    app.pdfViewer.scrollPageIntoView({
      pageNumber: target.pageIndex + 1,
      destArray: [null, { name: "XYZ" }, x, y, null],
      allowNegativeOffset: true,
    });
  });
}

// ---------------------------------------------------------------------------
// Popup
// ---------------------------------------------------------------------------

const popups = [];

function closeAll(includingPinned) {
  for (const p of [...popups]) {
    if (includingPinned || !p.pinned) {
      p.close();
    }
  }
}

const CSS_UNITS = 96 / 72;

class Popup {
  constructor(app, anchor) {
    closeAll(false); // one transient popup at a time
    this.app = app;
    this.anchor = anchor;
    this.pinned = false;
    this.wholePage = false;
    this.renderTask = null;
    this.target = null;
    this.scale = 1;
    popups.push(this);

    const el = (this.el = document.createElement("div"));
    el.className = "fp-popup";
    el.innerHTML = `
      <div class="fp-head">
        <span class="fp-title"></span>
        <span class="fp-page"></span>
        <span class="fp-spacer"></span>
        <button type="button" data-act="out">−</button>
        <button type="button" data-act="in">+</button>
        <button type="button" data-act="toggle">⤢</button>
        <button type="button" data-act="pin">📌</button>
        <button type="button" data-act="goto">↪</button>
        <button type="button" data-act="close">✕</button>
      </div>
      <div class="fp-body"><div class="fp-status"></div></div>`;
    const titles = {
      out: MSG.zoomOut,
      in: MSG.zoomIn,
      toggle: MSG.toggle,
      pin: MSG.pin,
      goto: MSG.goto,
      close: MSG.close,
    };
    for (const b of el.querySelectorAll("button")) {
      b.title = titles[b.dataset.act];
    }
    this.titleEl = el.querySelector(".fp-title");
    this.pageEl = el.querySelector(".fp-page");
    this.body = el.querySelector(".fp-body");
    this.status = el.querySelector(".fp-status");
    el.querySelector(".fp-head").addEventListener("click", evt => this.onButton(evt));
    this.enableDrag(el.querySelector(".fp-head"));
    this.body.addEventListener(
      "wheel",
      evt => {
        if (evt.ctrlKey || evt.metaKey) {
          evt.preventDefault();
          evt.stopPropagation();
          this.zoom(evt.deltaY < 0 ? 1.15 : 1 / 1.15, evt);
        }
      },
      { passive: false }
    );
    document.body.append(el);
    this.place(360, 120);
  }

  async load(req) {
    this.titleEl.textContent = req.label ?? linkTitle(req.linkText);
    this.status.textContent = `${MSG.searching} ${req.label ?? ""}…`;
    let target;
    try {
      target = await resolveTarget(this.app, req, pageIndex => {
        this.status.textContent = `${MSG.searching} ${req.label ?? ""}…（${MSG.page(pageIndex + 1)}）`;
      });
    } catch (ex) {
      console.error(ex);
    }
    if (this.closed) {
      return;
    }
    if (!target) {
      this.status.textContent = MSG.notFound(req.label ?? "");
      return;
    }
    this.target = target;
    this.titleEl.textContent = target.title;
    this.pageEl.textContent = MSG.page(target.pageIndex + 1);

    const { rect } = target;
    const w = rect.x1 - rect.x0;
    const h = rect.y1 - rect.y0;
    const maxW = Math.min(window.innerWidth * 0.9, 1100);
    const maxH = window.innerHeight * 0.75 - 34;
    const viewerScale = (this.app.pdfViewer.currentScale || 1) * CSS_UNITS;
    this.scale = Math.max(0.4, Math.min(Math.max(viewerScale, 1.2), maxW / w, maxH / h));
    await this.render();
    this.place(w * this.scale + 2, h * this.scale + 34 + 2);
    this.scrollToRect();
  }

  async render() {
    const { pageIndex } = this.target;
    const page = await this.app.pdfDocument.getPage(pageIndex + 1);
    const dpr = window.devicePixelRatio || 1;
    let pixelRatio = dpr;
    const base = page.getViewport({ scale: this.scale });
    const MAX_PIXELS = 16e6;
    if (base.width * base.height * pixelRatio * pixelRatio > MAX_PIXELS) {
      pixelRatio = Math.sqrt(MAX_PIXELS / (base.width * base.height));
    }
    const viewport = page.getViewport({ scale: this.scale * pixelRatio });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    canvas.style.width = `${base.width}px`;
    canvas.style.height = `${base.height}px`;

    this.renderTask?.cancel();
    const task = (this.renderTask = page.render({
      canvas,
      canvasContext: canvas.getContext("2d"),
      viewport,
    }));
    try {
      await task.promise;
    } catch (ex) {
      if (ex?.name === "RenderingCancelledException") {
        return;
      }
      throw ex;
    }
    if (this.closed) {
      return;
    }
    const wrap = document.createElement("div");
    wrap.className = "fp-canvasWrap";
    wrap.style.width = `${base.width}px`;
    wrap.style.height = `${base.height}px`;
    wrap.append(canvas);
    const hl = document.createElement("div");
    hl.className = "fp-target";
    const { rect } = this.target;
    hl.style.left = `${rect.x0 * this.scale}px`;
    hl.style.top = `${rect.y0 * this.scale}px`;
    hl.style.width = `${(rect.x1 - rect.x0) * this.scale}px`;
    hl.style.height = `${(rect.y1 - rect.y0) * this.scale}px`;
    wrap.append(hl);
    this.body.replaceChildren(wrap);
    this.el.classList.toggle("fp-whole", this.wholePage);
  }

  scrollToRect() {
    const { rect } = this.target;
    this.body.scrollLeft = rect.x0 * this.scale;
    this.body.scrollTop = rect.y0 * this.scale;
  }

  /** Positions the popup next to the anchor, inside the window. */
  place(width, height) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.min(width, vw - 16);
    const h = Math.min(height, vh - 16);
    this.el.style.width = `${w}px`;
    this.el.style.height = `${h}px`;
    if (this.moved) {
      return;
    }
    const a = this.anchor;
    let left = Math.min(Math.max(8, a.left + a.width / 2 - w / 2), vw - w - 8);
    let top;
    if (vh - a.bottom - 8 >= h + 8) {
      top = a.bottom + 8;
    } else if (a.top - 8 >= h + 8) {
      top = a.top - h - 8;
    } else {
      top = Math.max(8, Math.min(vh - h - 8, vh - a.bottom > a.top ? a.bottom + 8 : a.top - h - 8));
      // overlapping the anchor vertically: move sideways if possible
      if (a.right + w + 16 <= vw) {
        left = a.right + 16;
      } else if (a.left - w - 16 >= 0) {
        left = a.left - w - 16;
      }
    }
    this.el.style.left = `${left}px`;
    this.el.style.top = `${top}px`;
  }

  async zoom(factor, evt) {
    if (!this.target) {
      return;
    }
    const b = this.body;
    const br = b.getBoundingClientRect();
    const px = evt ? evt.clientX - br.left : b.clientWidth / 2;
    const py = evt ? evt.clientY - br.top : b.clientHeight / 2;
    const ux = (b.scrollLeft + px) / this.scale;
    const uy = (b.scrollTop + py) / this.scale;
    this.scale = Math.min(6, Math.max(0.25, this.scale * factor));
    await this.render();
    b.scrollLeft = ux * this.scale - px;
    b.scrollTop = uy * this.scale - py;
  }

  async toggleWhole() {
    if (!this.target) {
      return;
    }
    this.wholePage = !this.wholePage;
    const page = await this.app.pdfDocument.getPage(this.target.pageIndex + 1);
    const vp = page.getViewport({ scale: 1 });
    const { rect } = this.target;
    if (this.wholePage) {
      const maxW = Math.min(window.innerWidth * 0.9, 1100);
      this.scale = Math.max(0.4, Math.min(this.scale, (maxW - 20) / vp.width));
      await this.render();
      this.place(vp.width * this.scale + 20, window.innerHeight * 0.85);
      this.body.scrollLeft = 0;
      this.body.scrollTop = Math.max(0, rect.y0 * this.scale - 40);
    } else {
      const w = rect.x1 - rect.x0;
      const h = rect.y1 - rect.y0;
      const maxW = Math.min(window.innerWidth * 0.9, 1100);
      const maxH = window.innerHeight * 0.75 - 34;
      this.scale = Math.max(0.4, Math.min(Math.max(this.scale, 1), maxW / w, maxH / h));
      await this.render();
      this.place(w * this.scale + 2, h * this.scale + 36);
      this.scrollToRect();
    }
  }

  onButton(evt) {
    const act = evt.target.closest("button")?.dataset.act;
    switch (act) {
      case "in":
        this.zoom(1.25);
        break;
      case "out":
        this.zoom(1 / 1.25);
        break;
      case "toggle":
        this.toggleWhole();
        break;
      case "pin":
        this.setPinned(!this.pinned);
        break;
      case "goto":
        if (this.target) {
          gotoTarget(this.app, this.target);
          if (!this.pinned) {
            this.close();
          }
        }
        break;
      case "close":
        this.close();
        break;
    }
  }

  setPinned(on) {
    this.pinned = on;
    this.el.classList.toggle("fp-pinned", on);
  }

  enableDrag(handle) {
    handle.addEventListener("pointerdown", evt => {
      if (evt.button !== 0 || evt.target.closest("button")) {
        return;
      }
      evt.preventDefault();
      const r = this.el.getBoundingClientRect();
      const dx = evt.clientX - r.left;
      const dy = evt.clientY - r.top;
      handle.setPointerCapture(evt.pointerId);
      const move = e => {
        this.moved = true;
        this.setPinned(true); // a moved popup stays where the user put it
        const left = Math.min(Math.max(0, e.clientX - dx), window.innerWidth - 60);
        const top = Math.min(Math.max(0, e.clientY - dy), window.innerHeight - 30);
        this.el.style.left = `${left}px`;
        this.el.style.top = `${top}px`;
      };
      const up = () => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        handle.removeEventListener("pointercancel", up);
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
      handle.addEventListener("pointercancel", up);
    });
  }

  close() {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.renderTask?.cancel();
    this.el.remove();
    const i = popups.indexOf(this);
    if (i >= 0) {
      popups.splice(i, 1);
    }
  }
}
