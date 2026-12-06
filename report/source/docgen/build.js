const fs = require("fs");
const path = require("path");
const L = require("./lib");
const { d, FONT, P, frontHeading, table } = L;
const {
  Document, Packer, Paragraph, TextRun, Footer, AlignmentType, PageNumber, NumberFormat, LevelFormat,
  TableOfContents, StyleLevel, HeadingLevel,
} = d;
const F = require("./front");
const { ch1, ch2 } = require("./ch1_2");
const { ch3, ch4 } = require("./ch3_4");
const { ch5 } = require("./ch5");
const { ch6, ch7 } = require("./ch6_7");
const { ch8, references, appendices } = require("./ch8_end");

const page = {
  size: { width: 11906, height: 16838 },                       // A4
  margin: { top: 1440, bottom: 1300, left: 1800, right: 1440, header: 708, footer: 600 },
};
const footer = new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER,
  children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 22 })] })] });

const listTitle = (t) => new Paragraph({ pageBreakBefore: true, alignment: AlignmentType.CENTER, spacing: { before: 240, after: 360 },
  children: [new TextRun({ text: t, font: FONT, size: 36, bold: true })] });

function abbreviations() {
  const rows = [
    ["AC / DC", "Alternating current / direct current"], ["API", "Application programming interface"],
    ["CI", "Continuous integration"], ["CSV", "Comma-separated values"], ["DISCOM", "Distribution company"],
    ["ER", "Entity–relationship"], ["EV", "Electric vehicle"], ["FK / PK", "Foreign key / primary key"],
    ["GBRT", "Gradient-boosted regression trees"], ["IEX", "Indian Energy Exchange"], ["IST", "Indian Standard Time"],
    ["JSON", "JavaScript Object Notation"], ["kVA, kW, kWh", "Kilovolt-ampere, kilowatt, kilowatt-hour"],
    ["MAE", "Mean absolute error"], ["MILP", "Mixed-integer linear programming"], ["OCPP", "Open Charge Point Protocol"],
    ["ODbL", "Open Database Licence"], ["OSM", "OpenStreetMap"], ["OSRM", "Open Source Routing Machine"],
    ["REST", "Representational state transfer [24]"], ["SoC", "State of charge"], ["SQL", "Structured Query Language"],
    ["ToU", "Time of use (tariff)"], ["TX", "Transformer"], ["V2G", "Vehicle-to-grid"], ["WS", "WebSocket"],
  ];
  return [listTitle("List of Abbreviations"), table(["Abbreviation", "Meaning"], rows, [2600, 6066], { size: 21 })];
}

const front = [
  ...F.declaration(), ...F.certificate(), ...F.acknowledgement(), ...F.abstract(),
  new Paragraph({ pageBreakBefore: true, alignment: AlignmentType.CENTER, spacing: { before: 240, after: 360 },
    children: [new TextRun({ text: "Table of Contents", font: FONT, size: 36, bold: true })] }),
  new TableOfContents("Table of Contents", { hyperlink: true, headingStyleRange: "1-2" }),
  listTitle("List of Figures"),
  new TableOfContents("List of Figures", { hyperlink: true, stylesWithLevels: [new StyleLevel("Figure Caption", 1)] }),
  listTitle("List of Tables"),
  new TableOfContents("List of Tables", { hyperlink: true, stylesWithLevels: [new StyleLevel("Table Caption", 1)] }),
  ...abbreviations(),
];

const main = [...ch1(), ...ch2(), ...ch3(), ...ch4(), ...ch5(), ...ch6(), ...ch7(), ...ch8(), ...references(), ...appendices()];

const numbering = {
  config: [
    { reference: "bullets", levels: [
      { level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 300 } } } },
      { level: 1, format: LevelFormat.BULLET, text: "–", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 1080, hanging: 300 } } } },
    ] },
    ...L.numRefs.map((ref) => ({ reference: ref, levels: [
      { level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 360 } } } },
    ] })),
  ],
};

const doc = new Document({
  creator: "EV Smart Charging Router project team",
  title: F.TITLE,
  description: "Minor project report",
  styles: {
    default: { document: { run: { font: FONT, size: 24 }, paragraph: { spacing: { line: 360 } } } },
    paragraphStyles: [
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: FONT, size: 36, bold: true, color: "000000" },
        paragraph: { spacing: { before: 120, after: 120 }, keepNext: true, outlineLevel: 0 } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: FONT, size: 28, bold: true, color: "000000" },
        paragraph: { spacing: { before: 360, after: 140, line: 300 }, keepNext: true, outlineLevel: 1 } },
      { id: "Heading3", name: "Heading 3", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: FONT, size: 24, bold: true, italics: true, color: "000000" },
        paragraph: { spacing: { before: 240, after: 100, line: 300 }, keepNext: true, outlineLevel: 2 } },
      { id: "FigCaption", name: "Figure Caption", basedOn: "Normal", next: "Normal",
        run: { font: FONT, size: 21, italics: false },
        paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 40, after: 280, line: 260 } } },
      { id: "TabCaption", name: "Table Caption", basedOn: "Normal", next: "Normal",
        run: { font: FONT, size: 21 },
        paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 200, after: 100, line: 260 }, keepNext: true } },
    ],
  },
  numbering,
  sections: [
    { properties: { page }, children: F.cover() },
    { properties: { page: { ...page, pageNumbers: { start: 1, formatType: NumberFormat.LOWER_ROMAN } } },
      footers: { default: footer }, children: front },
    { properties: { page: { ...page, pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL } } },
      footers: { default: footer }, children: main },
  ],
});

const out = path.join(__dirname, "..", "EV_Smart_Charging_Minor_Project_Report.docx");
Packer.toBuffer(doc).then((buf) => { fs.writeFileSync(out, buf); console.log("wrote", out, buf.length); });
