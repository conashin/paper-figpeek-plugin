# FigPeek — figure and table previews for PDFs

While reading a paper or textbook PDF, click "Figure 3", "Fig. 2b", "Table IV", "圖 3-1" or "表 2-1" in the text, and a small window pops up next to it showing that figure or table. No more scrolling up and down to find it.

Clicking an **internal link**, such as a citation `[12]`, an equation number or a section number, also previews the target in a small window instead of jumping away.

Works in **Chromium browsers such as Chrome, Edge and Brave (version 147 or later)** and in **Firefox (version 144 or later)**.

The extension's own interface (menus, notices and installer messages) is in Traditional Chinese. This README quotes those labels as they appear, with an English translation.

> The minimum versions come from the bundled pdf.js 6.5, which uses `Math.sumPrecise` (Chrome 147, Firefox 137) and `Map.prototype.getOrInsertComputed` (Chrome 145, Firefox 144) directly, with no polyfill. For this reason Firefox ESR 140 is not supported.

![Preview window shown after clicking Figure 3.1](docs/demo.png)

## Installation

Download the packages from [Releases](https://github.com/conashin/paper-figpeek-plugin/releases) (the `.xpi` is not signed by Mozilla; see the Firefox section below), or build them from source (needs bash, curl, unzip, zip and Python 3):

```
scripts/setup-pdfjs.sh   # download pdf.js into pdfjs/
scripts/build.sh         # create the packages in dist/
```

### Chrome / Edge / Brave (developer mode)

1. Unzip `figpeek-chrome-0.1.0.zip`. You can also use the project root directly, but it must contain `pdfjs/`; if it does not, run `scripts/setup-pdfjs.sh` first.
2. Open `chrome://extensions` in the address bar (`edge://extensions` in Edge).
3. Turn on "Developer mode" in the top right corner.
4. Click "Load unpacked" and choose the folder that contains `manifest.json`.
5. **To open local PDFs**: on the extension's "Details" page, turn on "Allow access to file URLs".

### Firefox

Release builds of Firefox only accept extensions signed by Mozilla, so there are three ways to install:

| Method | Steps | After a restart |
|---|---|---|
| **Load temporarily** (quickest, good for a first try) | Open `about:debugging#/runtime/this-firefox` → "Load Temporary Add-on…" → choose `figpeek-firefox-0.1.0.xpi` | Removed; load it again |
| **Sign it yourself** (recommended for long-term use) | Upload the `.xpi` to the [addons.mozilla.org Developer Hub](https://addons.mozilla.org/developers/) and choose "On your own" (not listed publicly). Download the signed file and drag it into Firefox | Stays installed |
| **Developer Edition / Nightly / ESR** | Set `xpinstall.signatures.required` to `false` in `about:config`, then go to `about:addons` → "Install Add-on From File…" | Stays installed |

**Before publishing or signing it yourself**, change `browser_specific_settings.gecko.id` in `firefox/manifest.json` (currently `figpeek@figpeek.local`) to a unique ID of your own, then rebuild. If you install the native helper, give it the same ID (see the next section).

If opening a PDF does nothing after installation, go to `about:addons` → FigPeek → "Permissions and data" and check that "Access your data for all websites" is allowed. You can also click the FigPeek toolbar icon, and Firefox will ask for the permission.

### Opening local PDFs directly in Firefox (optional native helper)

Firefox does not let any extension read `file://` URLs (tested with Firefox 162: an extension's `fetch` is refused, and content scripts do not run on local file pages). Opening local PDFs directly in FigPeek therefore needs a small helper program that reads the file on FigPeek's behalf. It talks to FigPeek through Firefox Native Messaging.

**Requires Python 3.8 or later.** To install:

1. Unzip `figpeek-native-host-0.1.0.zip`.
2. Run the installer for your operating system:
   - **Windows**: double-click `install.cmd`.
   - **macOS / Linux**: run `./install.sh` in a terminal.
   - If you changed the extension ID, add the new one: `./install.sh YOUR_ID`, or `install.cmd -ExtensionId YOUR_ID`.
3. Open a local PDF again. There is no need to restart Firefox.

Once installed:

- Opening a `file://…/*.pdf` in Firefox (for example by dragging a PDF into Firefox, or by making Firefox your default PDF application) switches to the FigPeek viewer automatically.
- Back, Forward and Reload all work.
- Without the helper, local PDFs stay in Firefox's built-in viewer.

The helper's safety limits:

- Only FigPeek (the IDs listed in `allowed_extensions` in the host manifest) can start it.
- It only reads regular files whose name ends in `.pdf` and that really start with a PDF header. Everything else is refused.
- It can only read files. It cannot write or delete anything.
- FigPeek only asks it for files you actually opened in that tab. A `viewer.html?src=file:…` URL made up by a web page gets nothing.

To remove it, run `uninstall.cmd` or `./uninstall.sh`.

Where it is installed:

| System | Program | Firefox configuration |
|---|---|---|
| Windows | `%LOCALAPPDATA%\FigPeek` | Registry key `HKCU\Software\Mozilla\NativeMessagingHosts\figpeek_host` |
| macOS | `~/Library/Application Support/FigPeek` | `~/Library/Application Support/Mozilla/NativeMessagingHosts/figpeek_host.json` |
| Linux | `~/.local/share/figpeek` | `~/.mozilla/native-messaging-hosts/figpeek_host.json` |

Notes:

- The Flatpak build of Firefox cannot start local programs by default, so the helper does not work there.
- On macOS, when you open a file in folders such as Documents or Downloads, the system may first ask whether Firefox may access it.

### Differences between the Firefox and Chrome versions

- **Local PDFs**:
  - Without the helper, to view a local file in FigPeek, right-click the toolbar icon → 「開啟本機 PDF…」 (Open local PDF…), then click 「選擇 PDF 檔案…」 (Choose a PDF file…) in the notice, or drag the file into the window.
  - Clicking the FigPeek icon on a local PDF opens the same notice with the file name shown, so you can select the file again.
- **Clicking the toolbar button on a FigPeek tab that shows a local PDF**: Firefox does not let extensions open `file://` URLs, so FigPeek cannot switch back to the built-in viewer and shows an explanation instead. PDFs from the web are not affected.
- Everything else works the same.

## Usage

| Action | Result |
|---|---|
| Click a Figure/Table reference marked with a blue dotted line | A preview window opens, cropped to the figure or table and its caption |
| Click an internal link (citation, equation, section) | Previews the link target |
| **Ctrl + click** (**⌘ + click** on macOS) | Jumps there as usual |
| Drag the window's title bar | Moves the window and pins it 📌 |
| 📌 | A pinned window stays open when you click elsewhere, so you can read the text and look at the figure at the same time |
| − / + or Ctrl + mouse wheel | Zooms the preview |
| ⤢ | Switches between the cropped area and the whole page (with the target outlined in blue) |
| ↪ | Jumps to the figure's location |
| Esc / ✕ | Closes the most recently opened window |
| Drag the bottom right corner | Resizes the window |

### Ways to open a PDF

- **Automatically**: when the browser opens any PDF (from arXiv, for example), it uses the FigPeek viewer.
- **Toolbar button**: on an ordinary web page or PDF tab, it opens that tab in FigPeek; on a FigPeek tab, it switches back to the browser's own PDF viewer (this time only).
- **Right-click a link** → 「用 FigPeek 開啟這個 PDF 連結」 (Open this PDF link in FigPeek).
- In a FigPeek window, use "Open" in the "Tools" menu (») at the top right, or drag a PDF into the window.

### Settings (right-click the toolbar icon)

- 「自動用 FigPeek 開啟所有 PDF」 (Open all PDFs in FigPeek automatically): when unchecked, FigPeek is used only when you open a PDF with it yourself.
- 「點擊引用文獻、公式等內部連結時也顯示預覽」 (Also preview internal links such as citations and equations): when unchecked, only Figure/Table references open a preview, and other internal links jump as usual.

## How figures and tables are found

1. **Marking references**: after each page's text layer is rendered, regular expressions find references such as `Figure 3`, `Figs. 2–4`, `Tables 1 and 2`, `TABLE II` (Roman numerals) and `圖 3-1`, and mark them as clickable. This works even if the PDF has no hyperlinks.
2. **Finding captions**: FigPeek searches backwards and forwards from the current page for lines that start like `Figure 3:`, `Fig. 3.`, `TABLE II`, `Figure 3.12 The…` or `圖 2-1 系統…`. The following are excluded or ranked lower:
   - Sentences in the body text such as "Figure 3 shows…"
   - Entries in a List of Figures with dot leaders or page numbers
   - Lines in the middle of a paragraph

   If the reference is itself a hyperlink, the page of the link target is tried first.
3. **Working out the area**: it first decides whether the page has one column or two and which column the caption belongs to. It then decides whether the figure or table is above or below the caption, and extends in that direction until it reaches body text, another caption, or a line of text spanning both columns.

The core logic is in `figpeek/locate.mjs`. It consists of pure functions that do not depend on the DOM, so you can test it directly with the output of pdf.js `getTextContent()`.

## Limitations

- **Scanned PDFs** (with no text layer): references and captions cannot be recognised; only internal hyperlinks can be previewed.
- Unusual captions may not be found, for example when the caption is an image, has no number, or uses another word such as "Exhibit". Internal hyperlinks can still be previewed.
- The crop area is estimated from the text layout. It may be inaccurate when an image is wider than its column or a figure contains a lot of paragraph text. Press ⤢ to see the whole page.
- PDFs fetched with a POST request, and PDFs embedded in an iframe on a web page, do not switch to FigPeek automatically.
- On older browsers (Chrome/Edge below 147, Firefox below 144, including Firefox ESR 140), pdf.js does not work at all.

## File layout

```
manifest.json            Chrome extension manifest (Manifest V3)
background.js            Chrome: intercepts PDFs with declarativeNetRequest, toolbar button, context menus
firefox/manifest.json    Firefox extension manifest (Manifest V3, event page)
firefox/background.js    Firefox: intercepts PDFs with webRequest, toolbar button, context menus, local file grants
native-host/             Optional native helper for Firefox (figpeek_host.py) and its install/uninstall scripts
figpeek/locate.mjs       Reference and caption recognition, layout analysis, crop area calculation
figpeek/viewer-addon.mjs Hooks into the pdf.js viewer: markers, clicks, preview windows
figpeek/viewer-addon.css Styles for markers and preview windows (including dark mode)
pdfjs/                   Prebuilt Mozilla pdf.js 6.5.438 viewer (Apache-2.0, created by setup-pdfjs.sh, not in version control)
scripts/setup-pdfjs.sh   Downloads pdf.js and hooks FigPeek into viewer.html
scripts/build.sh         Packages the Chrome .zip, Firefox .xpi and helper .zip into dist/
icons/                   Icons
tests/                   Tests (see below)
third_party/             pdf.js license
docs/                    Screenshot used by this README
.github/workflows/       CI (ci.yml) and release (release.yml)
LICENSE                  BSD 3-Clause
```

`scripts/build.sh` packages both browser versions. When releasing a new version, `version` in `manifest.json` and `firefox/manifest.json` must match, or the build stops.

To update pdf.js, run `scripts/setup-pdfjs.sh <version>` and check the minimum browser versions in both manifests again. FigPeek uses these pdf.js interfaces: the `webviewerloaded` event, `PDFViewerApplication`, the `textlayerrendered` and `annotationlayerrendered` events, and the DOM structure of `.annotationLayer section[data-internal-link]`. After changing the version, check that these have not changed.

## Tests

```
pip install -r tests/requirements.txt
python3 tests/gen_pdfs.py                # create the test PDFs (the Chinese one needs a CJK font; set CJK_FONT to choose it)
(cd tests && npm ci && npm test)         # reference recognition and crop areas
python3 tests/test_native_host.py        # native helper
powershell tests/test_install_windows.ps1  # Windows only: the installer finds a Python in a non-ASCII path
python3 tests/e2e_firefox.py [--helper]  # needs Firefox; --helper needs the helper installed first
node tests/e2e_chrome.cjs                # needs Playwright and Chromium 147 or later
```

Run `scripts/build.sh` before the end-to-end tests.

## Privacy

FigPeek only downloads the PDF you open. All analysis happens locally in your browser, and no data is sent anywhere else.

## License and credits

- This project is released under the BSD 3-Clause License; see [LICENSE](LICENSE). The parts derived from pdf.js listed below remain under the Apache License 2.0.
- The PDF viewer is [Mozilla pdf.js](https://github.com/mozilla/pdf.js), licensed under the Apache License 2.0; the full text is in `third_party/pdf.js-LICENSE`.
- The PDF interception rules in `background.js` are adapted from `extensions/chromium/pdfHandler.js` in the pdf.js Chromium extension (also Apache-2.0). `firefox/background.js` uses the same decision logic.
