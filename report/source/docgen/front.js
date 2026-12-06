const L = require("./lib");
const { d, FONT, P, center, blank, frontHeading, table, runs } = L;
const { Paragraph, TextRun, AlignmentType, TabStopType, Table, TableRow, TableCell, WidthType, BorderStyle, VerticalAlign, HeightRule, ShadingType } = d;

const TITLE = "EV Smart Charging Router and Grid Optimizer";
const SUBTITLE = "Grid-Aware Routing and Scheduling of Electric Vehicle Charging";
const TEAM = [
  ["Bhavya Gupta", "[Roll No.]"],
  ["Suyash Kansal", "[Roll No.]"],
  ["Abhishek Dogra", "[Roll No.]"],
  ["Jaskeerat Singh", "[Roll No.]"],
  ["Mayank Singla", "[Roll No.]"],
];
const COLLEGE = "Punjab Engineering College (Deemed to be University), Chandigarh";
const DEPT = "[Department of ____________ Engineering]";
const DEGREE = "Bachelor of Technology in [Branch]";
const GUIDE = "[Guide Name]";
const GUIDE_DESIG = "[Designation], [Department]";

const T = (text, size, o = {}) => new Paragraph({
  alignment: AlignmentType.CENTER, spacing: { after: o.after ?? 120, before: o.before ?? 0, line: o.line ?? 300 },
  children: [new TextRun({ text, font: FONT, size, bold: o.bold, italics: o.italics, color: o.color, characterSpacing: o.cs })],
});

function noBorderTable(rows, widths) {
  const nb = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const bs = { top: nb, bottom: nb, left: nb, right: nb };
  return new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: widths, alignment: AlignmentType.CENTER,
    borders: { top: nb, bottom: nb, left: nb, right: nb, insideHorizontal: nb, insideVertical: nb },
    rows: rows.map((r) => new TableRow({ children: r.map((c, i) => new TableCell({
      borders: bs, width: { size: widths[i], type: WidthType.DXA },
      children: [new Paragraph({ alignment: i === 0 ? AlignmentType.LEFT : AlignmentType.RIGHT, spacing: { after: 40 },
        children: [new TextRun({ text: c, font: FONT, size: 24 })] })],
    })) })),
  });
}

function logoBox() {
  const dash = { style: BorderStyle.DASHED, size: 6, color: "999999" };
  return new Table({
    width: { size: 1900, type: WidthType.DXA }, columnWidths: [1900], alignment: AlignmentType.CENTER,
    rows: [new TableRow({ height: { value: 1900, rule: HeightRule.EXACT }, children: [new TableCell({
      width: { size: 1900, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER,
      borders: { top: dash, bottom: dash, left: dash, right: dash },
      children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "[College Logo]", font: FONT, size: 18, color: "888888" })] })],
    })] })],
  });
}

function cover() {
  return [
    T("A Minor Project Report on", 24, { before: 200, italics: true }),
    T(TITLE.toUpperCase(), 34, { bold: true, before: 200, after: 120, line: 360 }),
    T(SUBTITLE, 24, { italics: true, after: 480 }),
    T("Submitted in partial fulfilment of the requirements for the award of the degree of", 22, { after: 80 }),
    T(DEGREE, 26, { bold: true, after: 480 }),
    T("Submitted by", 22, { italics: true, after: 140 }),
    noBorderTable(TEAM.map(([n, r]) => [n, r]), [3200, 2000]),
    T("Under the guidance of", 22, { italics: true, before: 420, after: 80 }),
    T(GUIDE, 24, { bold: true, after: 40 }),
    T(GUIDE_DESIG, 22, { after: 480 }),
    logoBox(),
    T(DEPT, 24, { bold: true, before: 300, after: 40 }),
    T(COLLEGE, 24, { bold: true, after: 40 }),
    T("December 2026", 24, { after: 0 }),
  ];
}

function sigBlock(people) {
  // two per row, line above each name
  const rows = [];
  for (let i = 0; i < people.length; i += 2) rows.push(people.slice(i, i + 2));
  const nb = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const bs = { top: nb, bottom: nb, left: nb, right: nb };
  const cell = (p) => new TableCell({
    borders: bs, width: { size: 4300, type: WidthType.DXA },
    children: p ? [
      new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 520, after: 0 }, children: [new TextRun({ text: "____________________", font: FONT, size: 22 })] }),
      new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 }, children: [new TextRun({ text: p[0], font: FONT, size: 22, bold: true })] }),
      new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 }, children: [new TextRun({ text: p[1], font: FONT, size: 22 })] }),
    ] : [new Paragraph({ children: [] })],
  });
  return new Table({
    width: { size: 8600, type: WidthType.DXA }, columnWidths: [4300, 4300], alignment: AlignmentType.CENTER,
    borders: { top: nb, bottom: nb, left: nb, right: nb, insideHorizontal: nb, insideVertical: nb },
    rows: rows.map((r) => new TableRow({ children: [cell(r[0]), cell(r[1])] })),
  });
}

function declaration() {
  return [
    ...frontHeading("Declaration"),
    P(`We, the undersigned, declare that the work embodied in this project report entitled **"${TITLE}"** is an authentic record of our own work, carried out at ${COLLEGE} under the guidance of ${GUIDE}, as per the requirements of the Minor Project for the award of the degree of **${DEGREE}**. This work has not been submitted, in part or in full, for any other degree or diploma at this or any other college or university.`),
    P("Wherever we have used the work of others, including published papers, open datasets and open-source software, it has been acknowledged in the text and listed in the References section."),
    P("We further declare that the information in this document has been obtained and presented in accordance with academic rules and ethical conduct."),
    sigBlock(TEAM),
    ...blank(1),
    P("Date: [DD-MM-YYYY]", { after: 40, align: AlignmentType.LEFT }),
    P(`Place: ${COLLEGE}`, { align: AlignmentType.LEFT }),
  ];
}

function certificate() {
  return [
    ...frontHeading("Certificate"),
    P(`This is to certify that the project report entitled **"${TITLE}"**, submitted by ${TEAM.map((t) => t[0]).join(", ").replace(/, ([^,]*)$/, " and $1")} in partial fulfilment of the requirements for the award of the degree of **${DEGREE}** at ${COLLEGE}, is a record of bona fide work carried out by them under my supervision and guidance.`),
    P("To the best of my knowledge, the matter embodied in this report has not been submitted to any other university or institution for the award of any degree or diploma."),
    ...blank(3),
    new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 0 }, children: [new TextRun({ text: "____________________", font: FONT, size: 24 })] }),
    new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 0 }, children: [new TextRun({ text: GUIDE, font: FONT, size: 24, bold: true })] }),
    new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 0 }, children: [new TextRun({ text: "Project Guide", font: FONT, size: 24 })] }),
    new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 0 }, children: [new TextRun({ text: GUIDE_DESIG, font: FONT, size: 24 })] }),
    ...blank(2),
    P("Date: [DD-MM-YYYY]", { after: 40, align: AlignmentType.LEFT }),
    P(`Place: Chandigarh`, { align: AlignmentType.LEFT }),
  ];
}

function acknowledgement() {
  return [
    ...frontHeading("Acknowledgement"),
    P(`We would like to thank ${COLLEGE}, and the ${DEPT.replace(/[\[\]]/g, "")}, for giving us the opportunity to work on this project and for the facilities provided during the semester.`),
    P(`We are deeply grateful to our project guide, ${GUIDE} (${GUIDE_DESIG}), for the regular guidance, technical advice and encouragement throughout the project. The discussions on how a distribution network actually behaves under load, and on how to present the results honestly, shaped much of this work.`),
    P("We also thank the teaching and non-teaching staff of the department for their support, and our classmates for testing early versions of the dashboard and pointing out what was confusing."),
    P("This project relies on open data and open-source software. We acknowledge Grid-India and the authors of the Mendeley dataset of hourly Indian electricity demand, the OpenStreetMap contributors, the Open-Meteo project, the OSRM routing project, and the maintainers of FastAPI, SimPy, scikit-learn, pybind11, React and Leaflet."),
    P("Finally, we thank our families and friends for their patience and encouragement during the many late evenings spent on this project."),
    ...blank(2),
    new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: TEAM.map((t) => t[0]).join(", "), font: FONT, size: 24, italics: true })] }),
  ];
}

function abstract() {
  return [
    ...frontHeading("Abstract"),
    P("Electric vehicles (EVs) are being adopted quickly in Indian cities, but the low-voltage distribution network that feeds public charging stations was not designed for them. A single DC fast charger draws 50 to 150 kW, about as much as a whole street of houses, and EV users tend to charge at the same times of day. If every driver simply goes to the nearest station and plugs in at once, the local distribution transformer can be pushed well beyond its rating, which shortens its life and can trip protection. Upgrading every transformer is slow and expensive; coordinating *where* and *when* vehicles charge is a cheaper first step."),
    P("This project designs and builds a working prototype of an **EV Smart Charging Router and Grid Optimizer**. Each charging request (vehicle position, battery level, target charge and maximum charging power) is sent to a central FastAPI service. The service gathers the current state of stations and transformers, real road travel times from the OSRM routing engine, and a short-term electricity price forecast, and passes them to an optimization engine written in C++17 and exposed to Python through pybind11. The engine returns, for every vehicle, the station to drive to and the time slot in which to plug in, together with an estimated cost. It serves the most urgent vehicles first and only accepts a station and slot if the vehicle can reach the station, the charge can finish within the planning window, and a charger and enough transformer capacity are free in *every* time slot the session spans. Among the feasible options it prefers the most convenient station and then the cheapest slot. Decisions are stored in PostgreSQL and pushed to a live dashboard through Redis and a WebSocket."),
    P("The simulation is anchored to real data wherever it exists: an hourly all-India demand curve published by Grid-India (12,984 hours, January 2024 to June 2025), a temperature-sensitivity model fitted on that data, live weather for Chandigarh, 50 real substation locations from OpenStreetMap, and the battery and charging specifications of seven popular Indian EV models. A SimPy discrete-event model of the grid, a gradient-boosted price forecaster built with scikit-learn and a synthetic fleet generator complete the test bench."),
    P("In experiments with fleets of 10 to 200 vehicles on a two-transformer test network, an uncoordinated *nearest station, charge now* policy pushed the most loaded transformer to between 162% and 207% of its rating, with up to 68 overloaded transformer-slots in a four-hour window. With the optimizer, peak loading never exceeded 100% in any slot, and the average energy price paid by scheduled vehicles was between 0.1% and 9.6% lower. The price of this safety is that fewer vehicles can start charging inside the window once demand exceeds what the transformers can carry; the remaining vehicles are told to wait instead of overloading the grid. The engine schedules 4,000 vehicles across 50 stations in about 1.2 seconds on a laptop, and all 62 automated tests that do not need a live database pass, the four that do being run by the end-to-end check in continuous integration. The report also discusses the limits of the current prototype, such as the fixed planning window and the synthetic prices, and the steps needed to turn it into a live, city-scale grid view."),
    new Paragraph({ spacing: { before: 200, after: 0 }, children: runs("**Keywords:** electric vehicles, smart charging, distribution transformer, grid-aware scheduling, greedy optimization, time-of-use pricing, FastAPI, C++, discrete-event simulation") }),
  ];
}

module.exports = { cover, declaration, certificate, acknowledgement, abstract, TITLE, TEAM, COLLEGE, DEPT, GUIDE };
