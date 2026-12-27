// FigPeek — locating figure / table captions and the region they belong to.
//
// Everything here is pure: it works on the output of pdf.js'
// `page.getTextContent()` plus the page viewport transform, so it can be unit
// tested in Node without a DOM.
//
// Coordinates: all geometry is in "viewport units at scale 1" — origin at the
// top-left of the page, y grows downwards, 1 unit = 1 PDF point.

// ---------------------------------------------------------------------------
// Reference / caption patterns
// ---------------------------------------------------------------------------

// "3", "3.12", "3-12", "A.1", "S2"
const NUM_SRC = String.raw`(?:[A-Z]\.?\d+|\d+)(?:[.\-–‑]\d+)*`;
// IEEE style "TABLE IV"
const ROMAN_SRC = String.raw`[IVXL]+(?![A-Za-z0-9])`;
const LABEL_SRC = String.raw`(?<fig>Fig(?:ure)?s?\.?|圖|图)|(?<tab>Tab(?:le)?s?\.?|表)`;
const SP = String.raw`[\s ]*`;
const NUMBER_SRC = String.raw`(?<num>${NUM_SRC}|${ROMAN_SRC})(?<sub>[a-z](?![A-Za-z]))?`;

const REF_RE = new RegExp(
  String.raw`(?<![A-Za-z])(?:${LABEL_SRC})${SP}${NUMBER_SRC}`,
  "giud"
);
// ", 4" / " and 5" / "–7" following a reference ("Figures 3, 4 and 5").
const CONT_RE = new RegExp(
  String.raw`${SP}(?<sep>,|，|、|;|and|&|or|to|–|-|及|和|與|与|至)${SP}(?:(?<clabel>Fig(?:ure)?s?\.?|Tab(?:le)?s?\.?)${SP})?${NUMBER_SRC}`,
  "iuyd"
);
const CAPTION_RE = new RegExp(
  String.raw`^${SP}(?:${LABEL_SRC})${SP}${NUMBER_SRC}(?<rest>.*)$`,
  "iu"
);
// After the number: "Figure 3: …", "Fig. 3. …", "Table 2 — …", "圖 3-1：…"
const STRONG_REST_RE = /^[\s ]*(?:\([a-z]\))?[\s ]*[:.|：。—–-]/u;
// "Figure 3.12 The heat …", "TABLE II" (alone on its line), "圖3-1系統架構"
const MEDIUM_REST_RE = /^(?:$|[\s ]+[A-Z0-9㐀-鿿"“'‘]|[㐀-鿿])/u;
const DOT_LEADERS_RE = /(?:\.\s?){4,}|…{2,}|(?:·\s?){4,}/u;
const CJK_TABLE_OK_BEFORE = /[\s (（「『"“，,、。；;：:如見见由於于與与和及參参照在附]$/u;

const ROMAN_VALUES = { I: 1, V: 5, X: 10, L: 50 };

function romanToInt(s) {
  let total = 0;
  for (let i = 0; i < s.length; i++) {
    const v = ROMAN_VALUES[s[i]];
    const next = ROMAN_VALUES[s[i + 1]] || 0;
    total += v < next ? -v : v;
  }
  return total;
}

function kindOf(groups) {
  return groups.fig !== undefined ? "figure" : "table";
}

function isPluralLabel(label) {
  return /^(?:Figures|Figs\.?|Tables)$/i.test(label);
}

/**
 * Normalises a number token. Returns null when the token is not acceptable
 * (e.g. a lowercase "roman numeral", or roman numerals after "Figure").
 */
function normalizeNumber(kind, num, label) {
  if (/^[IVXL]+$/i.test(num) && !/\d/.test(num)) {
    // Roman numerals: only upper-case, only for tables (IEEE "TABLE II").
    if (kind !== "table" || num !== num.toUpperCase() || /\.$/.test(label) && !/^Tab\.$/i.test(label)) {
      return null;
    }
    return String(romanToInt(num));
  }
  return num.replace(/[.\-–‑]/g, ".").toUpperCase();
}

export function refKey(kind, normalizedNumber) {
  return `${kind}:${normalizedNumber}`;
}

export function kindLabel(kind) {
  return kind === "figure" ? "Figure" : "Table";
}

function displayLabel(kind, label, num) {
  const n = /^[IVXL]+$/.test(num) ? num : num.replace(/[–‑]/g, "-");
  return /^[\u3400-\u9fff]/.test(label) ? `${label} ${n}` : `${kindLabel(kind)} ${n}`;
}

/**
 * Finds in-text references such as "Figure 3", "Fig. 2b", "Tables 1 and 2",
 * "TABLE IV", "圖 3-1" in a string.
 * @returns {Array<{start:number,end:number,kind:string,key:string,label:string}>}
 */
export function findRefsInText(text) {
  const out = [];
  REF_RE.lastIndex = 0;
  let m;
  while ((m = REF_RE.exec(text))) {
    const g = m.groups;
    const kind = kindOf(g);
    const label = g.fig ?? g.tab;
    if (label === "表" && m.index > 0 && !CJK_TABLE_OK_BEFORE.test(text.slice(0, m.index))) {
      continue;
    }
    const plural = isPluralLabel(label);
    const numbers = [];
    const [numStart, numEnd] = m.indices.groups.num;
    numbers.push({ start: m.index, numStart, end: m.indices[0][1], num: g.num });

    // Continuations: "Figures 3, 4 and 5", "Figure 3 and 4"
    let pos = m.indices[0][1];
    for (;;) {
      CONT_RE.lastIndex = pos;
      const c = CONT_RE.exec(text);
      if (!c) {
        break;
      }
      const sep = c.groups.sep;
      if (c.groups.clabel && /^Fig/i.test(c.groups.clabel) !== (kind === "figure")) {
        break; // "Figure 2 and Table 1": let the main loop take "Table 1"
      }
      if (/^[,，、;]$/.test(sep) && !plural) {
        break;
      }
      if (/^\d{4,}$/.test(c.groups.num)) {
        break; // "Figure 3, 2015" — a year, not a figure
      }
      const [s, e] = c.indices.groups.num;
      numbers.push({ start: s, numStart: s, end: c.indices[0][1], num: c.groups.num });
      pos = c.indices[0][1];
    }

    for (const n of numbers) {
      // "Figures 2-4" with a plural label is a range, not figure "2.4".
      const range = plural ? /^(\d+)[-–‑](\d+)$/.exec(n.num) : null;
      if (range) {
        const dash = n.numStart + range[1].length;
        out.push(mk(kind, range[1], label, n.start, dash));
        out.push(mk(kind, range[2], label, dash + 1, n.end));
        continue;
      }
      const r = mk(kind, n.num, label, n.start, n.end);
      if (r) {
        out.push(r);
      }
    }
    REF_RE.lastIndex = pos;
  }
  return out.filter(Boolean);

  function mk(kind, num, label, start, end) {
    const norm = normalizeNumber(kind, num, label);
    if (norm === null) {
      return null;
    }
    return {
      start,
      end,
      kind,
      key: refKey(kind, norm),
      label: displayLabel(kind, label, num),
    };
  }
}

/**
 * Decides whether a line of text starts a caption. Returns null or
 * {kind, key, label, score}.
 */
export function matchCaption(text) {
  const m = CAPTION_RE.exec(text);
  if (!m) {
    return null;
  }
  const g = m.groups;
  const kind = kindOf(g);
  const label = g.fig ?? g.tab;
  if (isPluralLabel(label) || g.sub) {
    return null;
  }
  const norm = normalizeNumber(kind, g.num, label);
  if (norm === null) {
    return null;
  }
  const rest = g.rest ?? "";
  if (DOT_LEADERS_RE.test(rest)) {
    return null; // list of figures / table of contents
  }
  let score;
  if (STRONG_REST_RE.test(rest)) {
    score = 3;
  } else if (MEDIUM_REST_RE.test(rest)) {
    score = 2;
  } else {
    return null; // "Figure 3 shows …"
  }
  return {
    kind,
    key: refKey(kind, norm),
    label: displayLabel(kind, label, g.num),
    score,
  };
}

// ---------------------------------------------------------------------------
// Page layout analysis
// ---------------------------------------------------------------------------

function mul(m1, m2) {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function percentile(values, p) {
  if (!values.length) {
    return 0;
  }
  const v = [...values].sort((a, b) => a - b);
  return v[Math.min(v.length - 1, Math.max(0, Math.round(p * (v.length - 1))))];
}

/**
 * @param {{items: Array}} textContent  result of page.getTextContent()
 * @param {{width:number,height:number,transform:number[]}} viewport  scale-1 viewport
 */
export function analyzePage(textContent, viewport) {
  const W = viewport.width;
  const H = viewport.height;

  // 1. Geometry of horizontal text items.
  const items = [];
  for (const it of textContent.items) {
    if (typeof it.str !== "string" || it.str === "") {
      continue;
    }
    const tx = mul(viewport.transform, it.transform);
    const fh = Math.hypot(tx[2], tx[3]);
    if (!(fh > 0.5) || Math.abs(tx[1]) > 0.01 * fh || Math.abs(tx[2]) > 0.01 * fh) {
      continue; // rotated / degenerate text
    }
    const scaleX = Math.hypot(viewport.transform[0], viewport.transform[1]);
    const x0 = tx[4];
    const x1 = x0 + Math.max(0, it.width) * scaleX;
    items.push({
      str: it.str,
      font: it.fontName,
      x0,
      x1,
      base: tx[5],
      top: tx[5] - 0.85 * fh,
      bottom: tx[5] + 0.22 * fh,
      fh,
    });
  }

  // 2. Rows (same baseline) → segments (split at large horizontal gaps).
  items.sort((a, b) => a.base - b.base || a.x0 - b.x0);
  const rows = [];
  for (const it of items) {
    const row = rows.at(-1);
    if (row && Math.abs(it.base - row.base) < 0.35 * Math.min(it.fh, row.fh)) {
      row.items.push(it);
    } else {
      rows.push({ base: it.base, fh: it.fh, items: [it] });
    }
  }
  const lines = [];
  for (const row of rows) {
    row.items.sort((a, b) => a.x0 - b.x0);
    let seg = null;
    for (const it of row.items) {
      const blank = it.str.trim() === "";
      if (seg) {
        const gap = it.x0 - seg.x1;
        if (gap > Math.max(0.9 * Math.max(seg.fh, it.fh), 4) && !blank) {
          lines.push(finish(seg));
          seg = null;
        }
      }
      if (!seg) {
        if (blank) {
          continue;
        }
        seg = { items: [], x0: it.x0, x1: it.x1, text: "", fh: it.fh, top: it.top, bottom: it.bottom };
      } else {
        const gap = it.x0 - seg.x1;
        if (gap > 0.15 * it.fh && !/\s$/.test(seg.text) && !/^\s/.test(it.str)) {
          seg.text += " ";
        }
      }
      seg.items.push(it);
      seg.text += it.str;
      if (!blank) {
        seg.x1 = Math.max(seg.x1, it.x1);
        seg.top = Math.min(seg.top, it.top);
        seg.bottom = Math.max(seg.bottom, it.bottom);
      }
    }
    if (seg) {
      lines.push(finish(seg));
    }
  }
  function finish(seg) {
    const sizes = seg.items.filter(i => i.str.trim()).map(i => i.fh);
    seg.fh = percentile(sizes, 0.5) || seg.fh;
    seg.font = seg.items.find(i => i.str.trim())?.font;
    seg.text = seg.text.trim();
    return seg;
  }

  // 3. Body font size and font (weighted by characters).
  const sizeWeight = new Map();
  const fontWeight = new Map();
  for (const l of lines) {
    const k = Math.round(l.fh * 2) / 2;
    sizeWeight.set(k, (sizeWeight.get(k) || 0) + l.text.length);
    for (const it of l.items) {
      fontWeight.set(it.font, (fontWeight.get(it.font) || 0) + it.str.length);
    }
  }
  const bodyFh = [...sizeWeight].sort((a, b) => b[1] - a[1])[0]?.[0] || 10;
  const bodyFont = [...fontWeight].sort((a, b) => b[1] - a[1])[0]?.[0];
  const isBodySize = l => Math.abs(l.fh - bodyFh) <= 0.15 * bodyFh;

  // 4. Columns.
  const sized = lines.filter(isBodySize);
  const cx0 = percentile(sized.map(l => l.x0), 0.03) || 0;
  const cx1 = percentile(sized.map(l => l.x1), 0.97) || W;
  const mid = (cx0 + cx1) / 2;
  const tol = 0.02 * W;
  const wide = sized.filter(l => l.x1 - l.x0 > 0.25 * (cx1 - cx0));
  const Ls = wide.filter(l => l.x1 <= mid + tol);
  const Rs = wide.filter(l => l.x0 >= mid - tol);
  const S = wide.length - Ls.length - Rs.length;
  const twoCol = Ls.length >= 4 && Rs.length >= 4 && Ls.length + Rs.length >= 2 * S;
  const cols = {
    twoCol,
    mid,
    full: [cx0, cx1],
    left: twoCol ? [percentile(Ls.map(l => l.x0), 0.05), percentile(Ls.map(l => l.x1), 0.95)] : [cx0, cx1],
    right: twoCol ? [percentile(Rs.map(l => l.x0), 0.05), percentile(Rs.map(l => l.x1), 0.95)] : [cx0, cx1],
  };

  // 5. Caption candidates.
  const captions = [];
  lines.forEach((l, i) => {
    const c = matchCaption(l.text);
    if (c) {
      if (bodyFont && l.items[0]?.font !== bodyFont) {
        c.score += 0.5; // caption labels are often bold
      }
      // "Fig. 4. First, the situation is …" inside a paragraph is not a caption.
      const prev = lines
        .filter(o => o !== l && o.bottom <= l.top + 1 &&
                Math.min(o.x1, l.x1) - Math.max(o.x0, l.x0) > 0.5 * (l.x1 - l.x0))
        .reduce((best, o) => (!best || o.bottom > best.bottom ? o : best), null);
      if (prev && isBodySize(prev) && isBodySize(l) && l.top - prev.bottom < 0.5 * l.fh &&
          prev.x1 - prev.x0 > 0.5 * (l.x1 - l.x0)) {
        c.score -= 1.5;
      }
      c.lineIndex = i;
      captions.push(c);
    }
  });
  // Pages full of "Figure 3.1 Something …… 87" are a list of figures.
  if (captions.length >= 5) {
    const listy = captions.filter(c => /\s\d{1,4}$/.test(lines[c.lineIndex].text)).length;
    if (listy >= 0.6 * captions.length) {
      for (const c of captions) {
        c.score -= 2;
      }
    }
  }

  return { width: W, height: H, lines, bodyFh, bodyFont, cols, captions };
}

// ---------------------------------------------------------------------------
// Regions
// ---------------------------------------------------------------------------

function columnFor(info, line) {
  const { cols, width } = info;
  if (!cols.twoCol) {
    return cols.full;
  }
  const tol = 0.012 * width;
  if (line.x1 <= cols.left[1] + tol) {
    return cols.left;
  }
  if (line.x0 >= cols.right[0] - tol) {
    return cols.right;
  }
  return cols.full;
}

function clampRect(info, r) {
  const x0 = Math.max(0, r.x0);
  const y0 = Math.max(0, r.y0);
  const x1 = Math.min(info.width, r.x1);
  const y1 = Math.min(info.height, r.y1);
  return { x0, y0, x1: Math.max(x1, x0 + 40), y1: Math.max(y1, y0 + 40) };
}

/**
 * Region (figure/table body + caption) for a caption found by analyzePage.
 * @returns {{x0:number,y0:number,x1:number,y1:number}}
 */
export function captionRegion(info, caption) {
  const { lines, bodyFh } = info;
  const cl = lines[caption.lineIndex];
  const col = columnFor(info, cl);
  const [c0, c1] = col;
  const overlap = l => Math.min(l.x1, c1) - Math.max(l.x0, c0);
  // Running heads and page numbers are not part of any float.
  const isMargin = l =>
    (l.bottom < 0.08 * info.height || l.top > 0.92 * info.height) &&
    l.x1 - l.x0 < 0.3 * (info.cols.full[1] - info.cols.full[0]);
  const colLines = lines
    .filter(l => l === cl || (overlap(l) >= 0.5 * (l.x1 - l.x0) && !isMargin(l)))
    .sort((a, b) => a.top - b.top || a.x0 - b.x0);
  const ci = colLines.indexOf(cl);

  const ownWidth = l => {
    const [a, b] = columnFor(info, l);
    return b - a;
  };
  const isBody = l =>
    Math.abs(l.fh - bodyFh) <= 0.15 * bodyFh && l.x1 - l.x0 >= 0.6 * ownWidth(l);
  const close = (upper, lower) => lower.top - upper.bottom < 0.6 * Math.max(upper.fh, lower.fh);

  // Caption block: the caption line plus its continuation lines.
  let blockEnd = ci;
  for (let j = ci + 1; j < colLines.length && j <= ci + 15; j++) {
    const p = colLines[blockEnd];
    const q = colLines[j];
    if (q.top < p.bottom - 0.5 * q.fh) {
      continue; // same row (fragment), ignore
    }
    if (q.top - p.bottom > 0.5 * cl.fh || Math.abs(q.fh - cl.fh) > 0.2 * cl.fh || matchCaption(q.text)) {
      break;
    }
    blockEnd = j;
  }
  const capTop = cl.top;
  const capBottom = colLines[blockEnd].bottom;

  const isCaptionLine = l => l !== cl && matchCaption(l.text) !== null;
  // A paragraph line: body-sized, wide, with a tightly spaced body neighbour.
  const isParagraph = j => {
    const l = colLines[j];
    if (!l || !isBody(l)) {
      return false;
    }
    const a = colLines[j - 1];
    const b = colLines[j + 1];
    const sized = n => n && n !== cl && Math.abs(n.fh - bodyFh) <= 0.15 * bodyFh && !isCaptionLine(n);
    return (sized(a) && close(a, l)) || (sized(b) && close(l, b));
  };

  // Nearest lines above the caption and below the caption block.
  let upIdx = -1;
  for (let j = 0; j < colLines.length; j++) {
    if (j !== ci && colLines[j].bottom <= capTop + 1 && (upIdx < 0 || colLines[j].bottom > colLines[upIdx].bottom)) {
      upIdx = j;
    }
  }
  let downIdx = -1;
  for (let j = blockEnd + 1; j < colLines.length; j++) {
    if (colLines[j].top >= capBottom - 1) {
      downIdx = j;
      break;
    }
  }

  // Walking away from the caption, the float ends at the first paragraph of
  // body text or at another caption.
  const scanUp = () => {
    for (let j = upIdx; j >= 0; j--) {
      const l = colLines[j];
      if (l.bottom > capTop + 1) {
        continue;
      }
      if (isCaptionLine(l)) {
        // another float's caption: stop below its caption block
        let k = j;
        while (k + 1 < colLines.length && k + 1 !== ci && colLines[k + 1].bottom <= capTop + 1 &&
               close(colLines[k], colLines[k + 1]) && Math.abs(colLines[k + 1].fh - l.fh) <= 0.2 * l.fh) {
          k++;
        }
        return colLines[k].bottom + 3;
      }
      if (isParagraph(j)) {
        return l.bottom + 3;
      }
      // the short last line of a paragraph
      const above = colLines[j - 1];
      if (above && Math.abs(l.fh - bodyFh) <= 0.15 * bodyFh && close(above, l) && isParagraph(j - 1)) {
        return l.bottom + 3;
      }
    }
    // No body text above: the float starts at the top margin (figures drawn
    // with vector graphics have no text at all).
    return Math.max(0, Math.min((colLines[0]?.top ?? 0) - 4, 0.06 * info.height));
  };
  const scanDown = () => {
    if (downIdx >= 0) {
      for (let j = downIdx; j < colLines.length; j++) {
        const l = colLines[j];
        if (isCaptionLine(l) || isParagraph(j)) {
          return l.top - 3;
        }
      }
    }
    return Math.min(info.height, Math.max((colLines.at(-1)?.bottom ?? info.height) + 4, 0.94 * info.height));
  };

  // Which side of the caption is the float on?
  const upText = upIdx >= 0 && (isParagraph(upIdx) || isCaptionLine(colLines[upIdx]));
  const downText = downIdx >= 0 && (isParagraph(downIdx) || isCaptionLine(colLines[downIdx]));
  const gapUp = upIdx >= 0 ? capTop - colLines[upIdx].bottom : Infinity;
  const gapDown = downIdx >= 0 ? colLines[downIdx].top - capBottom : Infinity;
  let above;
  if (upText !== downText) {
    above = downText; // body text right below → the float is above
  } else if (!upText) {
    // floats (or blank space) on both sides: a caption sits closest to its own float
    above = upIdx < 0 ? false : downIdx < 0 ? true : gapUp <= gapDown;
  } else {
    // body text on both sides: the (text-less) graphic is in the larger gap
    above = gapUp === gapDown ? caption.kind === "figure" : gapUp > gapDown;
  }

  let y0, y1;
  if (above) {
    y0 = scanUp();
    y1 = capBottom + 4;
  } else {
    y0 = capTop - 4;
    y1 = scanDown();
  }

  // A single-column float in a two-column page cannot extend past a line
  // that crosses the gutter (title block, a full-width figure's caption …).
  if (info.cols.twoCol && col !== info.cols.full) {
    const g0 = info.cols.left[1] - 0.01 * info.width;
    const g1 = info.cols.right[0] + 0.01 * info.width;
    for (const l of lines) {
      if (isMargin(l) || !(l.x0 < g0 && l.x1 > g1)) {
        continue;
      }
      if (above && l.bottom <= capTop + 1 && l.bottom + 3 > y0) {
        // include the (possibly short) continuation lines of that block
        let bottom = l.bottom;
        for (const n of [...lines].sort((p, q) => p.top - q.top)) {
          if (n.top > bottom - 1 && n.top - bottom < 0.5 * l.fh && n.bottom <= capTop + 1 &&
              Math.abs(n.fh - l.fh) <= 0.2 * l.fh && Math.abs(n.x0 - l.x0) < 0.02 * info.width) {
            bottom = n.bottom;
          }
        }
        y0 = bottom + 3;
      } else if (!above && l.top >= capBottom - 1 && l.top - 3 < y1) {
        y1 = l.top - 3;
      }
    }
  }
  return clampRect(info, { x0: c0 - 8, x1: c1 + 8, y0, y1 });
}

/**
 * Region around a link destination (citation, equation, section …).
 * @param {number|null} x  viewport x of the destination (may be null)
 * @param {number|null} y  viewport y of the destination (null = page top)
 * @param {boolean} small  true for short targets such as bibliography entries
 */
export function destRegion(info, x, y, small) {
  const { cols } = info;
  let col = cols.full;
  if (cols.twoCol && x !== null && x !== undefined) {
    col = x < cols.mid ? cols.left : cols.right;
  }
  const top = y === null || y === undefined ? 0 : y - 4;
  const h = (small ? 6 : 22) * info.bodyFh;
  return clampRect(info, { x0: col[0] - 8, x1: col[1] + 8, y0: top, y1: top + h });
}
