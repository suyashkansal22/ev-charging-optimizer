// Black-and-white, book-style helpers for the condensed report.
const fs = require("fs");
const path = require("path");
const d = require("docx");
const {
  Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, BorderStyle, AlignmentType,
  ShadingType, HeadingLevel, TabStopType, VerticalAlign, HeightRule,
} = d;

const FONT = "Times New Roman";
const MONO = "Consolas";
const FIG = path.join(__dirname, "..", "fig_bw");
const TEXT_W = 8666; // A4 with 1.25" left and 1" right margins, in DXA

// inline markup: **bold**, *italic*, `code`, ^sup^, ~sub~
function runs(text, base = {}) {
  const out = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\^[^^]+\^|~[^~]+~)/g;
  let last = 0, m;
  const T = (o) => new TextRun({ font: FONT, ...base, ...o });
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(T({ text: text.slice(last, m.index) }));
    const t = m[0];
    if (t.startsWith("**")) out.push(T({ text: t.slice(2, -2), bold: true }));
    else if (t.startsWith("`")) out.push(new TextRun({ text: t.slice(1, -1), font: MONO, size: (base.size || 24) - 4 }));
    else if (t.startsWith("^")) out.push(T({ text: t.slice(1, -1), superScript: true }));
    else if (t.startsWith("~")) out.push(T({ text: t.slice(1, -1), subScript: true }));
    else out.push(T({ text: t.slice(1, -1), italics: true }));
    last = m.index + t.length;
  }
  if (last < text.length) out.push(T({ text: text.slice(last) }));
  return out;
}

const P = (text, o = {}) => new Paragraph({
  children: runs(text, o.run || {}),
  alignment: o.align || AlignmentType.JUSTIFIED,
  spacing: { before: o.before ?? 0, after: o.after ?? 140, line: o.line ?? 360 },
  keepNext: o.keepNext, indent: o.indent,
});

function bullets(items) {
  return items.map((it) => new Paragraph({
    children: runs(it), numbering: { reference: "bullets", level: 0 },
    alignment: AlignmentType.JUSTIFIED, spacing: { after: 70, line: 340 },
  }));
}
const numRefs = [];
function numbered(items) {
  const ref = `num${numRefs.length + 1}`; numRefs.push(ref);
  return items.map((it) => new Paragraph({
    children: runs(it), numbering: { reference: ref, level: 0 },
    alignment: AlignmentType.JUSTIFIED, spacing: { after: 70, line: 340 },
  }));
}

// ---- booktabs-style table: heavy top/bottom rules, light rule under the header, no verticals
const NONE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const heavy = { style: BorderStyle.SINGLE, size: 12, color: "000000" };
const light = { style: BorderStyle.SINGLE, size: 4, color: "000000" };
const hair = { style: BorderStyle.SINGLE, size: 2, color: "BFBFBF" };

function table(headers, rows, widths, o = {}) {
  const fs = o.size || 20;
  const AL = { 1: AlignmentType.CENTER, 2: AlignmentType.RIGHT };
  const aligns = (o.aligns || []).map((x) => (typeof x === "number" ? AL[x] : x));
  const keep = rows.length <= 16;
  const cell = (txt, i, kind, ri) => new TableCell({
    width: { size: widths[i], type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER,
    margins: { top: 55, bottom: 55, left: 90, right: 90 },
    borders: {
      left: NONE, right: NONE,
      top: kind === "head" ? heavy : NONE,
      bottom: kind === "head" ? light : kind === "last" ? heavy : (o.rules ? hair : NONE),
    },
    children: String(txt).split("\n").map((line) => new Paragraph({
      children: runs(line, { size: fs, bold: kind === "head" || undefined }),
      alignment: aligns[i] || AlignmentType.LEFT, spacing: { after: 0, line: 252 },
      keepNext: kind === "head" || (keep && kind !== "last"),
    })),
  });
  return new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: widths,
    alignment: AlignmentType.CENTER,
    borders: { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE },
    rows: [
      new TableRow({ tableHeader: true, children: headers.map((h, i) => cell(h, i, "head")) }),
      ...rows.map((r, ri) => new TableRow({ cantSplit: true,
        children: r.map((c, i) => cell(c, i, ri === rows.length - 1 ? "last" : "body", ri)) })),
    ],
  });
}

// captions: "Table 3.1" / "Figure 3.1" in bold, then the text
const tabCap = (label, text) => new Paragraph({ style: "TabCaption", keepNext: true,
  children: [new TextRun({ text: label + "  ", bold: true, font: FONT, size: 21 }), ...runs(text, { size: 21 })] });
const figCap = (label, text) => new Paragraph({ style: "FigCaption",
  children: [new TextRun({ text: label + "  ", bold: true, font: FONT, size: 21 }), ...runs(text, { size: 21 })] });
function tableBlock(label, caption, headers, rows, widths, o) {
  return [tabCap(label, caption), table(headers, rows, widths, o), new Paragraph({ children: [], spacing: { after: 120 } })];
}

function pngSize(file) { const b = fs.readFileSync(file); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; }
function figure(name, label, caption, widthIn = 5.9) {
  const file = path.join(FIG, name + ".png");
  const { w, h } = pngSize(file);
  return [
    new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 160, after: 80 },
      children: [new ImageRun({ type: "png", data: fs.readFileSync(file),
        transformation: { width: Math.round(widthIn * 96), height: Math.round((widthIn * 96 * h) / w) } })] }),
    figCap(label, caption),
  ];
}

function screenshot(hint, label, caption, heightTw = 3300) {
  const b = { style: BorderStyle.DASHED, size: 4, color: "000000" };
  return [
    new Paragraph({ children: [], spacing: { before: 120, after: 0 }, keepNext: true }),
    new Table({
      width: { size: 7600, type: WidthType.DXA }, columnWidths: [7600], alignment: AlignmentType.CENTER,
      rows: [new TableRow({ height: { value: heightTw, rule: HeightRule.EXACT }, children: [new TableCell({
        width: { size: 7600, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER,
        borders: { top: b, bottom: b, left: b, right: b },
        children: [
          new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { after: 40 }, children: [new TextRun({ text: "Screenshot to be inserted", font: FONT, size: 22, color: "595959", smallCaps: true })] }),
          new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { after: 0 }, children: [new TextRun({ text: hint, font: FONT, size: 19, italics: true, color: "595959" })] }),
        ],
      })] })],
    }),
    figCap(label, caption),
  ];
}

function code(text) {
  const lines = text.replace(/^\n/, "").replace(/\s+$/, "").split("\n");
  const n = lines.length;
  return lines.map((ln, i) => new Paragraph({
    children: [new TextRun({ text: ln.length ? ln : " ", font: MONO, size: 17 })],
    border: {
      left: { style: BorderStyle.SINGLE, size: 4, color: "000000", space: 6 },
      right: { style: BorderStyle.SINGLE, size: 4, color: "000000", space: 6 },
      ...(i === 0 ? { top: { style: BorderStyle.SINGLE, size: 4, color: "000000", space: 4 } } : {}),
      ...(i === n - 1 ? { bottom: { style: BorderStyle.SINGLE, size: 4, color: "000000", space: 4 } } : {}),
    },
    indent: { left: 200, right: 200 }, spacing: { after: 0, before: i === 0 ? 140 : 0, line: 245 },
    keepLines: true, keepNext: i < n - 1,
  })).concat([new Paragraph({ children: [], spacing: { after: 140 } })]);
}

function eq(text, num) {
  return new Paragraph({
    tabStops: [{ type: TabStopType.CENTER, position: 4333 }, { type: TabStopType.RIGHT, position: TEXT_W }],
    spacing: { before: 60, after: 100, line: 300 },
    children: [new TextRun({ text: "\t", font: FONT }), ...runs(text), new TextRun({ text: "\t" + (num || ""), font: FONT })],
  });
}

const H2 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: t })] });
const H3 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun({ text: t })] });

// Chapter opener: small spaced label, large title, rule. The heading carries both (TOC shows "Chapter n  Title").
function chapter(n, title) {
  return [
    new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, alignment: AlignmentType.LEFT,
      spacing: { before: 1100, after: 0, line: 300 },
      children: [new TextRun({ text: `Chapter ${n}`, size: 22, bold: false, smallCaps: true }),
        new TextRun({ text: title, break: 1, size: 44 })] }),
    new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: "000000", space: 6 } }, spacing: { before: 120, after: 480 }, children: [] }),
  ];
}
// Unnumbered front/back-matter title, same visual language
function plainTitle(title, inToc = true) {
  return [
    new Paragraph({ heading: inToc ? HeadingLevel.HEADING_1 : undefined, pageBreakBefore: true, alignment: AlignmentType.LEFT,
      spacing: { before: 1100, after: 0, line: 300 }, children: [new TextRun({ text: title, font: FONT, size: 40, bold: true })] }),
    new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: "000000", space: 6 } }, spacing: { before: 120, after: 420 }, children: [] }),
  ];
}

module.exports = { d, FONT, MONO, runs, P, bullets, numbered, numRefs, table, tableBlock, figure, screenshot, code, eq, H2, H3, chapter, plainTitle, TEXT_W };
