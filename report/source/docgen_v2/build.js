const fs = require("fs");
const path = require("path");
const L = require("./lib");
const C = require("./content");
const { d, FONT, P, plainTitle } = L;
const {
  Document, Packer, Paragraph, TextRun, Header, Footer, AlignmentType, PageNumber, NumberFormat, LevelFormat,
  TableOfContents, StyleLevel, Table, TableRow, TableCell, WidthType, BorderStyle, VerticalAlign, HeightRule,
} = d;

const TITLE = "EV Smart Charging Router and Grid Optimizer";
const SUB = "Grid-Aware Routing and Scheduling of Electric Vehicle Charging";
const TEAM = ["Bhavya Gupta", "Suyash Kansal", "Abhishek Dogra", "Jaskeerat Singh", "Mayank Singla"];
const COLLEGE = "Punjab Engineering College (Deemed to be University), Chandigarh";
const DEPT = "Department of [__________] Engineering";
const DEGREE = "Bachelor of Technology in [Branch]";
const GUIDE = "[Guide Name]", GUIDE_D = "[Designation], [Department]";

const NB = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const NBS = { top: NB, bottom: NB, left: NB, right: NB };
const C_ = (text, size, o = {}) => new Paragraph({ alignment: AlignmentType.CENTER,
  spacing: { before: o.before ?? 0, after: o.after ?? 100, line: o.line ?? 280 },
  border: o.border,
  children: [new TextRun({ text, font: FONT, size, bold: o.bold, italics: o.italics, smallCaps: o.sc, characterSpacing: o.cs })] });
const rule = (size = 6, after = 0, before = 0) => new Paragraph({ spacing: { before, after },
  border: { bottom: { style: BorderStyle.SINGLE, size, color: "000000", space: 1 } }, children: [] });

function grid(rows, widths, align = [AlignmentType.LEFT, AlignmentType.RIGHT], size = 23) {
  return new Table({ width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: widths,
    alignment: AlignmentType.CENTER, borders: { ...NBS, insideHorizontal: NB, insideVertical: NB },
    rows: rows.map((r) => new TableRow({ children: r.map((c, i) => new TableCell({ borders: NBS, width: { size: widths[i], type: WidthType.DXA },
      children: [new Paragraph({ alignment: align[i], spacing: { after: 30 }, children: [new TextRun({ text: c, font: FONT, size })] })] })) })) });
}

function cover() {
  const dash = { style: BorderStyle.DOTTED, size: 4, color: "808080" };
  return [
    C_("PUNJAB ENGINEERING COLLEGE", 24, { cs: 40, before: 0, after: 20 }),
    C_("(Deemed to be University), Chandigarh", 21, { after: 40 }),
    C_(DEPT, 20, { italics: true, after: 300 }),
    rule(12, 0, 200),
    C_(TITLE, 40, { bold: true, before: 360, after: 140, line: 400 }),
    C_(SUB, 25, { italics: true, after: 300 }),
    rule(12, 560),
    C_("A Minor Project Report", 26, { sc: true, cs: 20, after: 80 }),
    C_("submitted in partial fulfilment of the requirements for the award of the degree of", 21, { italics: true, after: 80 }),
    C_(DEGREE, 25, { bold: true, after: 460 }),
    C_("Submitted by", 21, { sc: true, cs: 20, after: 120 }),
    grid(TEAM.map((n) => [n, "[Roll No.]"]), [3000, 1900]),
    C_("Under the guidance of", 21, { sc: true, cs: 20, before: 400, after: 80 }),
    C_(GUIDE, 24, { bold: true, after: 20 }),
    C_(GUIDE_D, 21, { after: 380 }),
    new Table({ width: { size: 1500, type: WidthType.DXA }, columnWidths: [1500], alignment: AlignmentType.CENTER,
      rows: [new TableRow({ height: { value: 1500, rule: HeightRule.EXACT }, children: [new TableCell({ width: { size: 1500, type: WidthType.DXA },
        verticalAlign: VerticalAlign.CENTER, borders: { top: dash, bottom: dash, left: dash, right: dash },
        children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "[College logo]", font: FONT, size: 17, color: "808080" })] })] })] })] }),
    C_("December 2026", 22, { before: 300, after: 0, sc: true, cs: 20 }),
  ];
}

function signatures() {
  const nb = (p) => new TableCell({ borders: NBS, width: { size: 4333, type: WidthType.DXA }, children: p ? [
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 500, after: 0 }, border: { top: { style: BorderStyle.SINGLE, size: 4, color: "000000", space: 4 } }, indent: { left: 700, right: 700 }, children: [new TextRun({ text: p, font: FONT, size: 22, bold: true })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 }, children: [new TextRun({ text: "[Roll No.]", font: FONT, size: 21 })] }),
  ] : [new Paragraph({ children: [] })] });
  const rows = [];
  for (let i = 0; i < TEAM.length; i += 2) rows.push(new TableRow({ children: [nb(TEAM[i]), nb(TEAM[i + 1])] }));
  return new Table({ width: { size: 8666, type: WidthType.DXA }, columnWidths: [4333, 4333], borders: { ...NBS, insideHorizontal: NB, insideVertical: NB }, rows });
}
const left = (t) => P(t, { align: AlignmentType.LEFT, after: 40 });
const names = TEAM.slice(0, -1).join(", ") + " and " + TEAM[TEAM.length - 1];

const front = [
  ...plainTitle("Declaration"),
  P(`We declare that the work presented in this report, entitled **"${TITLE}"**, is our own work, carried out at ${COLLEGE} under the guidance of ${GUIDE} as part of the Minor Project for the degree of ${DEGREE}. It has not been submitted for any other degree or diploma at this or any other institution.`),
  P("Wherever the work of others has been used, including published papers, open datasets and open-source software, it is acknowledged in the text and listed in the References."),
  signatures(),
  new Paragraph({ children: [], spacing: { after: 300 } }),
  left("Date: [DD-MM-YYYY]"), left(`Place: Chandigarh`),

  ...plainTitle("Certificate"),
  P(`This is to certify that the project report entitled **"${TITLE}"**, submitted by ${names} in partial fulfilment of the requirements for the degree of ${DEGREE} at ${COLLEGE}, is a record of work carried out by them under my supervision.`),
  P("To the best of my knowledge, the work in this report has not been submitted to any other institution for the award of any degree or diploma."),
  new Paragraph({ children: [], spacing: { after: 1100 } }),
  new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 0 }, border: { top: { style: BorderStyle.SINGLE, size: 4, color: "000000", space: 4 } }, indent: { left: 5600 }, children: [new TextRun({ text: GUIDE, font: FONT, size: 23, bold: true })] }),
  new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 0 }, children: [new TextRun({ text: "Project Guide", font: FONT, size: 22 })] }),
  new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 400 }, children: [new TextRun({ text: GUIDE_D, font: FONT, size: 22 })] }),
  left("Date: [DD-MM-YYYY]"),

  ...plainTitle("Acknowledgement"),
  P(`We thank ${COLLEGE} and the ${DEPT} for the opportunity to carry out this project.`),
  P(`We are grateful to our project guide, ${GUIDE}, for guidance and encouragement throughout the project.`),
  P("This work relies on open data and open-source software. We acknowledge Grid-India and the publishers of the hourly Indian electricity demand dataset on Mendeley Data, the OpenStreetMap contributors, Open-Meteo, the OSRM project, and the developers of FastAPI, SimPy, scikit-learn, pybind11, React and Leaflet."),
  P("Finally, we thank our families and friends for their support."),
  new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { before: 400 }, children: [new TextRun({ text: names, font: FONT, size: 23, italics: true })] }),

  ...plainTitle("Abstract"),
  P("Public EV charging stations draw power from local distribution transformers that were not sized for them. A DC fast charger draws tens of kilowatts or more, and if every driver goes to the nearest station and starts charging at once, the transformer feeding it can be overloaded."),
  P("This project designs and builds a working prototype that decides, for each charging request, which station a vehicle should use and in which time slot it should start. Requests go to a FastAPI service, which collects station and transformer data, road travel times from the OSRM routing engine and a price forecast, and passes them to an optimization engine written in C++17. The engine serves the most urgent vehicles first and accepts a station and slot only if the vehicle can reach the station, the charge can finish within the planning window, and a charger and enough transformer capacity are free in every slot the session spans. Among the feasible options it prefers the most convenient station and then the cheapest slot. Decisions are stored in PostgreSQL, and a live snapshot is kept in Redis and served over a WebSocket. Real public data is used where available: Grid-India's hourly demand curve, Chandigarh weather, 50 substation locations from OpenStreetMap and the specifications of seven Indian EV models. A SimPy grid model, a gradient-boosted price forecaster and a fleet generator complete the test bench."),
  P("In experiments on a two-transformer test network with 10 to 200 vehicles, an uncoordinated nearest-station policy loaded the busiest transformer to between 162% and 207% of its rating, while the engine never exceeded 100% in any slot. For four of the five fleet sizes the average price paid was 4–10% lower. When demand exceeded the available capacity, the engine scheduled fewer vehicles and asked the rest to wait rather than overload the transformer. The engine planned 4,000 vehicles across 50 stations in about 1.2 seconds on a laptop. Of 66 automated tests, 62 passed and 4, which need live database servers, were skipped."),
  new Paragraph({ spacing: { before: 160 }, children: L.runs("**Keywords:** electric vehicles, smart charging, distribution transformer, scheduling, greedy optimization, FastAPI, C++, simulation") }),

  new Paragraph({ pageBreakBefore: true, spacing: { before: 1100, after: 0 }, children: [new TextRun({ text: "Contents", font: FONT, size: 40, bold: true })] }),
  new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: "000000", space: 6 } }, spacing: { before: 120, after: 420 }, children: [] }),
  new TableOfContents("Contents", { hyperlink: true, headingStyleRange: "1-2" }),

  new Paragraph({ pageBreakBefore: true, spacing: { before: 1100, after: 0 }, children: [new TextRun({ text: "List of Figures", font: FONT, size: 40, bold: true })] }),
  new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: "000000", space: 6 } }, spacing: { before: 120, after: 300 }, children: [] }),
  new TableOfContents("List of Figures", { hyperlink: true, stylesWithLevels: [new StyleLevel("Figure Caption", 1)] }),
  new Paragraph({ spacing: { before: 600, after: 0 }, keepNext: true, children: [new TextRun({ text: "List of Tables", font: FONT, size: 40, bold: true })] }),
  new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: "000000", space: 6 } }, spacing: { before: 120, after: 300 }, keepNext: true, children: [] }),
  new TableOfContents("List of Tables", { hyperlink: true, stylesWithLevels: [new StyleLevel("Table Caption", 1)] }),
];

const main = [...C.ch1(), ...C.ch2(), ...C.ch3(), ...C.ch4(), ...C.ch5(), ...C.ch6(), ...C.ch7(), ...C.references(), ...C.appendix()];

const page = { size: { width: 11906, height: 16838 }, margin: { top: 1500, bottom: 1300, left: 1800, right: 1440, header: 720, footer: 620 } };
const pageNo = (fmt) => new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER,
  children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 21 })] })] });
const header = new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 0 },
  border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: "000000", space: 4 } },
  children: [new TextRun({ text: TITLE, font: FONT, size: 18, italics: true })] })] });

const doc = new Document({
  creator: "Project team", title: TITLE,
  styles: {
    default: { document: { run: { font: FONT, size: 24 }, paragraph: { spacing: { line: 360 } } } },
    paragraphStyles: [
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: FONT, size: 40, bold: true, color: "000000" }, paragraph: { keepNext: true, outlineLevel: 0 } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: FONT, size: 27, bold: true, color: "000000" }, paragraph: { spacing: { before: 340, after: 120, line: 300 }, keepNext: true, outlineLevel: 1 } },
      { id: "Heading3", name: "Heading 3", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: FONT, size: 24, bold: true, italics: true, color: "000000" }, paragraph: { spacing: { before: 220, after: 80, line: 300 }, keepNext: true, outlineLevel: 2 } },
      { id: "FigCaption", name: "Figure Caption", basedOn: "Normal", next: "Normal",
        run: { font: FONT, size: 21 }, paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 40, after: 260, line: 260 } } },
      { id: "TabCaption", name: "Table Caption", basedOn: "Normal", next: "Normal",
        run: { font: FONT, size: 21 }, paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 160, after: 100, line: 260 }, keepNext: true } },
    ],
  },
  numbering: { config: [
    { reference: "bullets", levels: [{ level: 0, format: LevelFormat.BULLET, text: "–", alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 500, hanging: 280 } } } }] },
    ...L.numRefs.map((ref) => ({ reference: ref, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 500, hanging: 340 } } } }] })),
  ] },
  sections: [
    { properties: { page }, children: cover() },
    { properties: { page: { ...page, pageNumbers: { start: 1, formatType: NumberFormat.LOWER_ROMAN } } }, footers: { default: pageNo() }, children: front },
    { properties: { page: { ...page, pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL } } }, headers: { default: header }, footers: { default: pageNo() }, children: main },
  ],
});

const out = path.join(__dirname, "build", "report.docx");
fs.mkdirSync(path.dirname(out), { recursive: true });
Packer.toBuffer(doc).then((b) => { fs.writeFileSync(out, b); console.log("wrote", out); });
