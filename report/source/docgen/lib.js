// Helpers that turn a small block DSL into docx-js objects.
const fs = require("fs");
const path = require("path");
const d = require("docx");
const {
  Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, BorderStyle,
  AlignmentType, ShadingType, HeadingLevel, PageBreak, TabStopType, VerticalAlign, HeightRule,
} = d;

const FONT = "Times New Roman";
const MONO = "Consolas";
const FIG = path.join(__dirname, "..", "fig");
const TEXT_W = 9026 - 360; // usable width in DXA (A4 with 1.25in left / 1in right margin) ~ 8666

// ---- inline markup: **bold**, *italic*, `code`, ^sup^, ~sub~
function runs(text, base = {}) {
  const out = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\^[^^]+\^|~[^~]+~)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(new TextRun({ text: text.slice(last, m.index), font: FONT, ...base }));
    const t = m[0];
    if (t.startsWith("**")) out.push(new TextRun({ text: t.slice(2, -2), bold: true, font: FONT, ...base }));
    else if (t.startsWith("`")) out.push(new TextRun({ text: t.slice(1, -1), font: MONO, size: (base.size || 24) - 3, ...{ color: base.color } }));
    else if (t.startsWith("^")) out.push(new TextRun({ text: t.slice(1, -1), superScript: true, font: FONT, ...base }));
    else if (t.startsWith("~")) out.push(new TextRun({ text: t.slice(1, -1), subScript: true, font: FONT, ...base }));
    else out.push(new TextRun({ text: t.slice(1, -1), italics: true, font: FONT, ...base }));
    last = m.index + t.length;
  }
  if (last < text.length) out.push(new TextRun({ text: text.slice(last), font: FONT, ...base }));
  return out;
}

const P = (text, o = {}) => new Paragraph({
  children: runs(text, o.run || {}),
  alignment: o.align || AlignmentType.JUSTIFIED,
  spacing: { after: o.after ?? 160, before: o.before ?? 0, line: o.line ?? 360 },
  indent: o.indent, keepNext: o.keepNext, style: o.style, pageBreakBefore: o.pageBreakBefore,
});

const blank = (n = 1) => Array.from({ length: n }, () => new Paragraph({ children: [], spacing: { after: 0 } }));
const center = (text, o = {}) => P(text, { ...o, align: AlignmentType.CENTER });
const pageBreak = () => new Paragraph({ children: [new PageBreak()] });

function bullets(items, level = 0, ref = "bullets") {
  return items.map((it) => new Paragraph({
    children: runs(it), numbering: { reference: ref, level },
    alignment: AlignmentType.JUSTIFIED, spacing: { after: 80, line: 340 },
  }));
}
let numCounter = 0;
const numRefs = [];
function numbered(items) {
  numCounter += 1;
  const ref = `num${numCounter}`;
  numRefs.push(ref);
  return items.map((it) => new Paragraph({
    children: runs(it), numbering: { reference: ref, level: 0 },
    alignment: AlignmentType.JUSTIFIED, spacing: { after: 80, line: 340 },
  }));
}

// ---- tables
const border = { style: BorderStyle.SINGLE, size: 4, color: "8A8A8A" };
const borders = { top: border, bottom: border, left: border, right: border };

function table(headers, rows, widths, o = {}) {
  const total = widths.reduce((a, b) => a + b, 0);
  const fs = o.size || 20;
  const keep = rows.length <= 14;
  const mk = (txt, head, w, align, kn) => new TableCell({
    width: { size: w, type: WidthType.DXA }, borders,
    shading: head ? { fill: "E7ECF2", type: ShadingType.CLEAR, color: "auto" } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 }, verticalAlign: VerticalAlign.CENTER,
    children: String(txt).split("\n").map((line) => new Paragraph({
      children: runs(line, { size: fs, bold: head || undefined }),
      alignment: align || AlignmentType.LEFT, spacing: { after: 0, line: 260 }, keepNext: kn,
    })),
  });
  const AL = { 1: AlignmentType.CENTER, 2: AlignmentType.RIGHT };
  const aligns = (o.aligns || []).map((x) => (typeof x === "number" ? AL[x] : x));
  return new Table({
    width: { size: total, type: WidthType.DXA }, columnWidths: widths, alignment: AlignmentType.CENTER,
    rows: [
      new TableRow({ tableHeader: true, children: headers.map((h, i) => mk(h, true, widths[i], aligns[i], true)) }),
      ...rows.map((r, ri) => new TableRow({ cantSplit: true, children: r.map((c, i) => mk(c, false, widths[i], aligns[i], keep && ri < rows.length - 1)) })),
    ],
  });
}

// ---- captions (styled so the List of Figures / Tables TOC fields can collect them)
const figCaption = (t) => new Paragraph({ style: "FigCaption", children: runs(t, { size: 21 }), alignment: AlignmentType.CENTER });
const tabCaption = (t) => new Paragraph({ style: "TabCaption", children: runs(t, { size: 21 }), alignment: AlignmentType.CENTER, keepNext: true });

function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
function figure(name, caption, widthIn = 6.0) {
  const file = path.join(FIG, name + ".png");
  const { w, h } = pngSize(file);
  const W = Math.round(widthIn * 96), H = Math.round((widthIn * 96 * h) / w);
  return [
    new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 120, after: 60 },
      children: [new ImageRun({ type: "png", data: fs.readFileSync(file), transformation: { width: W, height: H } })] }),
    figCaption(caption),
  ];
}

function screenshot(label, caption, heightTw = 3800) {
  const t = new Table({
    width: { size: 7800, type: WidthType.DXA }, columnWidths: [7800], alignment: AlignmentType.CENTER,
    rows: [new TableRow({ height: { value: heightTw, rule: HeightRule.EXACT }, children: [new TableCell({
      width: { size: 7800, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER,
      borders: { top: { style: BorderStyle.DASHED, size: 6, color: "999999" }, bottom: { style: BorderStyle.DASHED, size: 6, color: "999999" },
        left: { style: BorderStyle.DASHED, size: 6, color: "999999" }, right: { style: BorderStyle.DASHED, size: 6, color: "999999" } },
      shading: { fill: "F4F4F4", type: ShadingType.CLEAR, color: "auto" },
      children: [
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 60 }, children: [new TextRun({ text: "[ Screenshot to be inserted ]", font: FONT, size: 22, color: "777777", bold: true })] }),
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 }, children: [new TextRun({ text: label, font: FONT, size: 20, color: "777777", italics: true })] }),
      ],
    })] })],
  });
  return [new Paragraph({ children: [], spacing: { before: 120, after: 0 }, keepNext: true }), t, figCaption(caption)];
}

// ---- code / pseudocode block
function code(text) {
  const lines = text.replace(/^\n/, "").replace(/\s+$/, "").split("\n");
  return lines.map((ln, i) => new Paragraph({
    children: [new TextRun({ text: ln.length ? ln : " ", font: MONO, size: 17 })],
    shading: { fill: "F5F5F5", type: ShadingType.CLEAR, color: "auto" },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: "1F4E79", space: 8 } },
    indent: { left: 240, right: 240 },
    spacing: { after: 0, before: i === 0 ? 120 : 0, line: 250 },
    keepLines: true, keepNext: i < lines.length - 1,
  })).concat([new Paragraph({ children: [], spacing: { after: 120 } })]);
}

// ---- display equation with right-aligned number
function eq(text, num) {
  return new Paragraph({
    tabStops: [{ type: TabStopType.CENTER, position: 4330 }, { type: TabStopType.RIGHT, position: 8660 }],
    spacing: { before: 80, after: 120, line: 300 },
    children: [new TextRun({ text: "\t", font: FONT }), ...runs(text), new TextRun({ text: "\t" + (num || ""), font: FONT })],
  });
}

// ---- headings
const H2 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: t })] });
const H3 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun({ text: t })] });
function chapter(n, title) {
  return [
    new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, alignment: AlignmentType.CENTER, spacing: { before: 600, after: 120, line: 480 },
      children: [new TextRun({ text: `Chapter ${n}`, size: 26, color: "444444" }), new TextRun({ text: title, break: 1 })] }),
    new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "999999", space: 1 } }, spacing: { after: 360 }, children: [] }),
  ];
}
function frontHeading(title) {
  return [
    new Paragraph({ heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER, pageBreakBefore: true, spacing: { before: 240, after: 360 }, children: [new TextRun({ text: title })] }),
  ];
}

module.exports = { numRefs, d, FONT, MONO, runs, P, blank, center, pageBreak, bullets, numbered, table, figure, screenshot, code, eq, H2, H3, chapter, frontHeading, tabCaption, figCaption, TEXT_W };
