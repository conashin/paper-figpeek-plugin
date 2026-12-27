# FigPeek — PDF 圖表預覽擴充功能

讀論文或課本 PDF 時，點一下內文中的「Figure 3」、「Fig. 2b」、「Table IV」、「圖 3-1」、「表 2-1」，旁邊就會跳出小視窗顯示那張圖或表，不必再滑上滑下找圖。

點擊引用文獻 `[12]`、公式編號、章節編號等**內部連結**時，也會用小視窗預覽目標，不會直接跳走。

支援 **Chrome、Edge、Brave 等 Chromium 瀏覽器（147 版以上）**，以及 **Firefox（144 版以上）**。

> 版本下限來自內建的 pdf.js 6.5：它直接使用 `Math.sumPrecise`（Chrome 147、Firefox 137）和 `Map.prototype.getOrInsertComputed`（Chrome 145、Firefox 144），沒有附 polyfill。Firefox ESR 140 因此無法使用。

![點擊 Figure 3.1 後跳出的預覽小視窗](docs/demo.png)

## 安裝

到 [Releases](https://github.com/conashin/paper-figpeek-plugin/releases) 下載打包好的檔案（`.xpi` 未經 Mozilla 簽署，見下方 Firefox 一節），或從原始碼打包（需要 bash、curl、unzip、zip、Python 3）：

```
scripts/setup-pdfjs.sh   # 下載 pdf.js 到 pdfjs/
scripts/build.sh         # 產生 dist/ 下的安裝檔
```

### Chrome / Edge / Brave（開發人員模式）

1. 解壓縮 `figpeek-chrome-0.1.0.zip`。也可以直接使用專案根目錄，但根目錄內必須有 `pdfjs/`；如果沒有，請先執行 `scripts/setup-pdfjs.sh`。
2. 在網址列開啟 `chrome://extensions`（Edge 是 `edge://extensions`）。
3. 打開右上角的「開發人員模式」。
4. 按「載入未封裝項目」，選擇含有 `manifest.json` 的資料夾。
5. **要開本機 PDF 的話**：在擴充功能的「詳細資料」頁面打開「允許存取檔案網址」。

### Firefox

Firefox 正式版只接受經過 Mozilla 簽署的擴充功能，所以有三種裝法：

| 方式 | 步驟 | 重新開機後 |
|---|---|---|
| **暫時載入**（最快，適合先試用） | 開啟 `about:debugging#/runtime/this-firefox` →「載入暫用附加元件…」→ 選 `figpeek-firefox-0.1.0.xpi` | 會被移除，要重新載入 |
| **自己簽署**（推薦長期使用） | 到 [addons.mozilla.org 開發者中心](https://addons.mozilla.org/developers/) 上傳 `.xpi`，選「On your own」（不公開上架）。簽署完成後下載回來，直接拖進 Firefox 安裝 | 永久保留 |
| **Developer Edition / Nightly / ESR** | 在 `about:config` 把 `xpinstall.signatures.required` 設為 `false`，再到 `about:addons` →「從檔案安裝附加元件」 | 永久保留 |

**如果要上架或自行簽署**，請先把 `firefox/manifest.json` 裡的 `browser_specific_settings.gecko.id`（目前是 `figpeek@figpeek.local`）改成你自己的唯一 ID，再重新打包。如果有安裝本機小幫手，安裝時也要指定同一個 ID（見下一節）。

安裝後如果開 PDF 沒有反應，請到 `about:addons` → FigPeek →「權限」，確認已允許「存取所有網站的資料」。也可以直接按一下工具列的 FigPeek 圖示，Firefox 會跳出授權提示。

### Firefox 直接開啟本機 PDF（選用：本機小幫手）

Firefox 不允許任何擴充功能讀取 `file://` 網址（實測 Firefox 162：擴充功能的 `fetch` 會被拒絕，內容腳本也不會在本機檔案頁面執行）。所以要讓本機 PDF 直接用 FigPeek 開啟，需要一個小幫手程式替 FigPeek 讀檔。它透過 Firefox 的 Native Messaging 和 FigPeek 溝通。

**需要 Python 3.8 以上。** 安裝步驟：

1. 解壓縮 `figpeek-native-host-0.1.0.zip`。
2. 依作業系統執行：
   - **Windows**：雙擊 `install.cmd`。
   - **macOS / Linux**：在終端機執行 `./install.sh`。
   - 如果你改過擴充功能 ID，請把新 ID 加在後面：`./install.sh 你的ID`，或 `install.cmd -ExtensionId 你的ID`。
3. 重新開啟本機 PDF 即可，不必重新啟動 Firefox。

裝好以後：

- 在 Firefox 開啟 `file://…/*.pdf`（例如把 PDF 拖進 Firefox，或設定 Firefox 為 PDF 的預設開啟程式），會自動換成 FigPeek 閱讀器。
- 重新整理、返回網頁都正常。但同一分頁先後開了兩個本機 PDF 再返回前一個時，需要重新選取檔案。
- 沒裝小幫手時，本機 PDF 照舊使用 Firefox 內建的檢視器。

小幫手的安全限制：

- 只有 FigPeek（manifest 中 `allowed_extensions` 列出的 ID）能啟動它。
- 它只讀取檔名是 `.pdf`、而且開頭真的是 PDF 檔頭的一般檔案，其他檔案一律拒絕。
- 它只能讀檔，不能寫入或刪除任何東西。
- FigPeek 只會替你在該分頁實際開啟的檔案向它要資料。網頁自己組出來的 `viewer.html?src=file:…` 網址拿不到任何內容。

移除方式：執行 `uninstall.cmd` 或 `./uninstall.sh`。

安裝位置：

| 系統 | 程式 | Firefox 設定 |
|---|---|---|
| Windows | `%LOCALAPPDATA%\FigPeek` | 登錄機碼 `HKCU\Software\Mozilla\NativeMessagingHosts\figpeek_host` |
| macOS | `~/Library/Application Support/FigPeek` | `~/Library/Application Support/Mozilla/NativeMessagingHosts/figpeek_host.json` |
| Linux | `~/.local/share/figpeek` | `~/.mozilla/native-messaging-hosts/figpeek_host.json` |

注意：

- Flatpak 版的 Firefox 預設無法啟動本機程式，小幫手不會生效。
- macOS 開啟「文件」「下載項目」等資料夾裡的檔案時，系統可能會先詢問是否允許 Firefox 存取。

### Firefox 版和 Chrome 版的差異

- **本機 PDF**：
  - 沒有小幫手時，要用 FigPeek 看本機檔案，請在工具列圖示上按右鍵 →「開啟本機 PDF…」，再按提示框裡的「選擇 PDF 檔案…」，或把檔案拖進視窗。
  - 在本機 PDF 上按 FigPeek 圖示，也會打開同一個提示框並顯示檔名，方便你重新選取。
- **在本機 PDF 的 FigPeek 分頁上按工具列按鈕**：Firefox 不允許擴充功能開啟 `file://` 網址，所以無法切回內建檢視器，會改為顯示說明。網路上的 PDF 不受影響。
- 其他功能都相同。

## 使用方式

| 動作 | 效果 |
|---|---|
| 點擊藍色虛線標示的 Figure/Table 參照 | 跳出預覽小視窗，自動裁切到該圖表和它的圖說 |
| 點擊內部連結（引用文獻、公式、章節） | 預覽連結目標 |
| **Ctrl + 點擊**（macOS 用 **⌘ + 點擊**） | 照原本的方式直接跳過去 |
| 拖曳小視窗標題列 | 移動視窗，並自動釘選 📌 |
| 📌 | 釘選後，點其他地方不會關閉，可以邊讀內文邊看圖 |
| − / + 或 Ctrl + 滾輪 | 縮放預覽 |
| ⤢ | 在「只顯示裁切範圍」和「顯示整頁（目標以藍框標示）」之間切換 |
| ↪ | 跳到該圖表的位置 |
| Esc / ✕ | 關閉最新開啟的小視窗 |
| 拖曳視窗右下角 | 調整視窗大小 |

### 開啟 PDF 的方式

- **自動**：瀏覽器開啟任何 PDF（例如 arXiv）時，會自動改用 FigPeek 閱讀器。
- **工具列按鈕**：在一般網頁或 PDF 分頁上按，會用 FigPeek 開啟該分頁；在 FigPeek 分頁上按，會切回瀏覽器原本的 PDF 檢視器（只限這一次）。
- **右鍵點連結** →「用 FigPeek 開啟這個 PDF 連結」。
- 在 FigPeek 視窗中，用右上角「工具」選單（»）裡的「開啟」，或直接把 PDF 拖進視窗。

### 設定（在工具列圖示上按右鍵）

- **自動用 FigPeek 開啟所有 PDF**：取消勾選後，只有手動開啟時才會使用 FigPeek。
- **點擊引用文獻、公式等內部連結時也顯示預覽**：取消勾選後，只有 Figure/Table 參照會跳出預覽，其他內部連結照常跳轉。

## 圖表是怎麼找到的

1. **標記參照**：每頁的文字層渲染完成後，用正規表達式找出 `Figure 3`、`Figs. 2–4`、`Tables 1 and 2`、`TABLE II`（羅馬數字）、`圖 3-1` 等參照，畫上可點擊的標記。PDF 沒有超連結也能運作。
2. **找圖說**：從目前頁面往前後搜尋，找出以 `Figure 3:`、`Fig. 3.`、`TABLE II`、`Figure 3.12 The…`、`圖 2-1 系統…` 開頭的文字行。下列情況會被排除或降低優先順序：
   - 「Figure 3 shows…」這種內文句子
   - 圖目錄（List of Figures）中帶點線或頁碼的條目
   - 夾在段落中間的行

   如果參照本身就是超連結，會優先採用連結目標所在的頁面。
3. **算出範圍**：先判斷版面是單欄還是雙欄，以及圖說屬於哪一欄。接著判斷圖表在圖說的上方還是下方，再往那個方向延伸，直到碰到正文段落、另一個圖說，或是橫跨雙欄的文字行為止。

核心邏輯在 `figpeek/locate.mjs`，是純函式，不依賴 DOM，可以直接拿 pdf.js 的 `getTextContent()` 結果測試。

## 限制

- **掃描版 PDF**（沒有文字層）無法辨識參照和圖說，只能預覽內部超連結。
- 圖說格式特殊時可能找不到圖，例如圖說是圖片、沒有編號，或用了「Exhibit」這類其他字眼。內部超連結仍然可以預覽。
- 裁切範圍是依據文字排版推算的。圖片若超出欄寬、或圖內含有很多段落文字時，範圍可能不夠精確。這時按 ⤢ 看整頁即可。
- 用 POST 請求取得的 PDF，以及嵌在網頁 iframe 裡的 PDF，不會自動改用 FigPeek。
- 瀏覽器版本太舊（Chrome/Edge 低於 147、Firefox 低於 144，包括 Firefox ESR 140）時，pdf.js 會直接無法運作。

## 檔案結構

```
manifest.json            Chrome 版擴充功能設定（Manifest V3）
background.js            Chrome 版：用 declarativeNetRequest 攔截 PDF、工具列按鈕、右鍵選單
firefox/manifest.json    Firefox 版擴充功能設定（Manifest V3，event page）
firefox/background.js    Firefox 版：用 webRequest 攔截 PDF、工具列按鈕、右鍵選單、本機檔案授權
native-host/             Firefox 選用的本機小幫手（figpeek_host.py）與安裝／移除腳本
figpeek/locate.mjs       參照與圖說辨識、版面分析、裁切範圍計算
figpeek/viewer-addon.mjs 接進 pdf.js 閱讀器：標記、點擊、預覽小視窗
figpeek/viewer-addon.css 標記與小視窗樣式（含深色模式）
pdfjs/                   Mozilla pdf.js 6.5.438 預先建置的閱讀器（Apache-2.0，由 setup-pdfjs.sh 產生，不在版本控制內）
scripts/setup-pdfjs.sh   下載 pdf.js 並把 FigPeek 接進 viewer.html
scripts/build.sh         打包成 dist/ 下的 Chrome .zip、Firefox .xpi 和小幫手 .zip
icons/                   圖示
tests/                   測試（見下方）
third_party/             pdf.js 的授權條款
docs/                    README 用的示意圖
.github/workflows/       CI（ci.yml）與發布（release.yml）
LICENSE                  BSD 3-Clause
```

打包兩個版本：`scripts/build.sh`。改版時，`manifest.json` 和 `firefox/manifest.json` 的 `version` 必須一致，否則打包會中止。

更新 pdf.js 時執行 `scripts/setup-pdfjs.sh <版本號>`，並重新確認兩個 manifest 的最低瀏覽器版本。FigPeek 用到 pdf.js 的這些介面：`webviewerloaded` 事件、`PDFViewerApplication`、`textlayerrendered` 和 `annotationlayerrendered` 事件、`.annotationLayer section[data-internal-link]` 的 DOM 結構。換版本後請確認這些介面沒有變。

## 測試

```
pip install -r tests/requirements.txt
python3 tests/gen_pdfs.py                # 產生測試用 PDF（中文那份需要 CJK 字型，可用 CJK_FONT 指定）
(cd tests && npm ci && npm test)         # 參照辨識與裁切範圍
python3 tests/test_native_host.py        # 本機小幫手
powershell tests/test_install_windows.ps1  # 僅 Windows：安裝程式能找到非 ASCII 路徑的 Python
python3 tests/e2e_firefox.py [--helper]  # 需要 Firefox；--helper 需先安裝小幫手
node tests/e2e_chrome.cjs                # 需要 Playwright 和 Chromium 147 以上
```

端對端測試要先執行 `scripts/build.sh`。

## 隱私

FigPeek 只會下載你開啟的那份 PDF，所有分析都在瀏覽器本機完成，不會傳送任何資料到其他地方。

## 授權與致謝

- 本專案以 BSD 3-Clause 授權釋出，全文見 [LICENSE](LICENSE)；下列源自 pdf.js 的部分仍適用 Apache License 2.0。
- PDF 閱讀器使用 [Mozilla pdf.js](https://github.com/mozilla/pdf.js)，授權為 Apache License 2.0，全文見 `third_party/pdf.js-LICENSE`。
- `background.js` 中攔截 PDF 的規則，改寫自 pdf.js Chromium 擴充功能的 `extensions/chromium/pdfHandler.js`（同樣是 Apache-2.0）。`firefox/background.js` 用同樣的判斷邏輯。
