import { PDFDocument, StandardFonts, breakTextIntoLines, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { heatPumpHeatingLimitLabel, scenarioLetter, scenarioName } from "./equipment";
import type { EquipmentResult } from "./equipment-model";
import { PERFORMANCE_COLORS, PERFORMANCE_METRICS, PERFORMANCE_MONTHS, type PerformanceMetric } from "./performance-metrics";
import type { AnnualPerformance } from "./utility-billing";

type ReportData = {
  location: string;
  year: number;
  results: EquipmentResult[];
  performance: AnnualPerformance[];
};

type Scenario = {
  letter: string;
  name: string;
  color: ReturnType<typeof rgb>;
  dash: number[];
  result: EquipmentResult;
  performance?: AnnualPerformance;
};

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 44;
const CONTENT_WIDTH = PAGE_WIDTH - 2 * MARGIN;
const RIGHT = PAGE_WIDTH - MARGIN;
const INK = rgb(0.09, 0.18, 0.24);
const MUTED = rgb(0.28, 0.36, 0.41);
const GRID = rgb(0.85, 0.89, 0.91);
const SHADE = rgb(0.95, 0.97, 0.98);
const ACCENT = rgb(0.10, 0.34, 0.43);
const WHITE = rgb(1, 1, 1);
const SCENARIO_LINES = [[], [7, 3], [2, 3], [9, 3, 2, 3], [4, 3]];
const METRICS = Object.keys(PERFORMANCE_METRICS) as PerformanceMetric[];

const available = (value: number | null | undefined): value is number => typeof value === "number" && Number.isFinite(value);
const display = (value: number | null | undefined, digits = 1) => available(value)
  ? value.toLocaleString("en-US", { maximumFractionDigits: digits })
  : "Unavailable";
const money = (value: number | null | undefined, digits = 0) => available(value)
  ? value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: digits })
  : "Unavailable";
const toMmbtu = (value: number | null) => value == null ? null : value / 1e6;
const percent = (value: number | null) => available(value) ? `${display(value)}%` : "Unavailable";

function paletteColor(hex: string) {
  return rgb(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255);
}

function reportPage(page: PDFPage, regular: PDFFont, bold: PDFFont, location: string, year: number) {
  const supported = new Set(regular.getCharacterSet());
  // Standard PDF fonts use WinAnsi. Preserve supported accented place names and
  // fall back to the base letter for accents outside that character set.
  const encode = (value: string) => Array.from(value.replace(/[‘ʻ]/g, "'")).map(char => {
    if (supported.has(char.codePointAt(0)!)) return char;
    const plain = char.normalize("NFKD").replace(/\p{Mark}/gu, "");
    return plain && Array.from(plain).every(c => supported.has(c.codePointAt(0)!)) ? plain : "?";
  }).join("");

  function text(value: string, x: number, top: number, options: {
    size?: number;
    strong?: boolean;
    color?: ReturnType<typeof rgb>;
    align?: "left" | "center" | "right";
  } = {}) {
    const { size = 10, strong = false, color = INK, align = "left" } = options;
    const font = strong ? bold : regular;
    const encoded = encode(value);
    const width = font.widthOfTextAtSize(encoded, size);
    page.drawText(encoded, { x: x - (align === "right" ? width : align === "center" ? width / 2 : 0), y: PAGE_HEIGHT - top - size, size, font, color });
  }

  function wrap(value: string, width: number, size: number) {
    return breakTextIntoLines(encode(value), [" "], width, line => regular.widthOfTextAtSize(line, size));
  }

  function paragraph(value: string, x: number, top: number, width: number, size = 10) {
    const lines = wrap(value, width, size);
    lines.forEach((line, i) => text(line, x, top + i * (size + 3), { size, color: MUTED }));
    return top + lines.length * (size + 3);
  }

  function line(x1: number, top1: number, x2: number, top2: number, color = GRID, thickness = 0.6, dashArray?: number[]) {
    page.drawLine({ start: { x: x1, y: PAGE_HEIGHT - top1 }, end: { x: x2, y: PAGE_HEIGHT - top2 }, color, thickness, dashArray });
  }

  function rectangle(x: number, top: number, width: number, height: number, color: ReturnType<typeof rgb>) {
    page.drawRectangle({ x, y: PAGE_HEIGHT - top - height, width, height, color });
  }

  function dot(x: number, top: number, color: ReturnType<typeof rgb>) {
    page.drawCircle({ x, y: PAGE_HEIGHT - top, size: 1.9, color });
  }

  function heading(title: string, subtitle: string) {
    rectangle(MARGIN, 38, 30, 3, ACCENT);
    text("BEAST ANALYSIS REPORT", MARGIN, 49, { size: 9, strong: true, color: ACCENT });
    text(title, MARGIN, 66, { size: 27, strong: true });
    const bottom = paragraph(subtitle, MARGIN, 101, CONTENT_WIDTH);
    line(MARGIN, bottom + 9, RIGHT, bottom + 9);
    return bottom + 23;
  }

  function footer(number: number, pages: number) {
    line(MARGIN, 748, RIGHT, 748);
    text(`${location}  ·  ${year} weather`, MARGIN, 757, { size: 8, color: MUTED });
    text(`${number} / ${pages}`, RIGHT, 757, { size: 8, color: MUTED, align: "right" });
  }

  return { text, wrap, paragraph, line, rectangle, dot, heading, footer };
}

type ReportPage = ReturnType<typeof reportPage>;

function annualGraphs(page: ReportPage, scenarios: Scenario[], subtitle: string) {
  let top = page.heading("Annual system tradeoffs", subtitle);
  for (const scenario of scenarios) {
    page.rectangle(MARGIN, top, 16, 14, scenario.color);
    page.text(scenario.letter, MARGIN + 8, top + 1, { size: 9, strong: true, color: WHITE, align: "center" });
    top = page.paragraph(scenario.name, MARGIN + 24, top + 1, CONTENT_WIDTH - 24, 9) + 5;
  }
  top += 8;

  for (const metric of METRICS) {
    const { title, unit } = PERFORMANCE_METRICS[metric];
    const height = 39 + scenarios.length * 16;
    const values = scenarios.map(scenario => scenario.performance?.[metric]).filter(available);
    const minimum = Math.min(0, ...values);
    const maximum = Math.max(0, ...values);
    const start = MARGIN + 37;
    const scale = (value: number) => start + (RIGHT - 107 - start) * (value - minimum) / (maximum - minimum || 1);
    const zero = scale(0);

    page.rectangle(MARGIN, top, CONTENT_WIDTH, height, SHADE);
    page.text(title.normalize("NFKC"), MARGIN + 12, top + 8, { size: 12, strong: true });
    page.text(unit.normalize("NFKC"), RIGHT - 12, top + 9, { size: 9, color: MUTED, align: "right" });
    page.line(zero, top + 30, zero, top + height - 7, GRID, 0.8);

    scenarios.forEach((scenario, i) => {
      const value = scenario.performance?.[metric];
      const row = top + 30 + i * 16;
      page.text(scenario.letter, MARGIN + 14, row, { size: 9, strong: true, color: scenario.color });
      if (available(value)) {
        const end = scale(value);
        if (end === zero) page.dot(zero, row + 5.5, scenario.color);
        else page.rectangle(Math.min(zero, end), row + 2, Math.abs(end - zero), 7, scenario.color);
      }
      page.text(metric === "cost" ? money(value) : display(value, 2), RIGHT - 12, row,
        { size: 9, strong: available(value), color: available(value) ? INK : MUTED, align: "right" });
    });
    top += height + 12;
  }
}

function monthlyGraphs(page: ReportPage, scenarios: Scenario[], subtitle: string) {
  const top = page.heading("Monthly system tradeoffs", subtitle);
  scenarios.forEach((scenario, i) => {
    const x = MARGIN + i * 50;
    page.line(x, top + 6, x + 24, top + 6, scenario.color, 1.5, scenario.dash);
    page.text(scenario.letter, x + 29, top, { size: 9, strong: true });
  });
  page.text("Gaps indicate unavailable months.", RIGHT, top, { size: 9, color: MUTED, align: "right" });

  METRICS.forEach((metric, index) => {
    const graphTop = top + 25 + index * 178;
    const { title, unit } = PERFORMANCE_METRICS[metric];
    page.text(`${title} (${unit})`.normalize("NFKC"), MARGIN, graphTop, { size: 12, strong: true });
    const series = scenarios.map(scenario => ({
      ...scenario,
      values: PERFORMANCE_MONTHS.map((_, i) => scenario.performance?.months[i]?.[metric]),
    }));
    const values = series.flatMap(scenario => scenario.values).filter(available);
    if (!values.length) {
      page.rectangle(MARGIN, graphTop + 26, CONTENT_WIDTH, 105, SHADE);
      page.text("Monthly data unavailable", PAGE_WIDTH / 2, graphTop + 67, { size: 10, color: MUTED, align: "center" });
      return;
    }

    const minimum = Math.min(0, ...values);
    const maximum = Math.max(0, ...values) || (minimum === 0 ? 1 : 0);
    const tickSize = (maximum - minimum) / 4;
    const magnitude = 10 ** Math.floor(Math.log10(tickSize));
    const step = ([1, 2, 2.5, 5, 10].find(n => n * magnitude >= tickSize) ?? 10) * magnitude;
    const first = Math.floor(minimum / step);
    const last = Math.ceil(maximum / step);
    const x = (i: number) => MARGIN + 46 + i * (CONTENT_WIDTH - 60) / 11;
    const y = (value: number) => graphTop + 29 + (last - value / step) * 107 / (last - first);
    const tickLabel = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });

    for (let tick = first; tick <= last; tick++) {
      const value = tick * step;
      page.line(x(0), y(value), x(11), y(value), tick === 0 ? MUTED : GRID, tick === 0 ? 0.8 : 0.5);
      page.text(tickLabel.format(value), x(0) - 7, y(value) - 5, { size: 8, color: MUTED, align: "right" });
    }
    PERFORMANCE_MONTHS.forEach((month, i) => page.text(month, x(i), graphTop + 142, { size: 8, color: MUTED, align: "center" }));
    for (const scenario of series) {
      scenario.values.forEach((value, i) => {
        if (!available(value)) return;
        const previous = scenario.values[i - 1];
        if (available(previous)) page.line(x(i - 1), y(previous), x(i), y(value), scenario.color, 1.5, scenario.dash);
        page.dot(x(i), y(value), scenario.color);
      });
    }
  });
}

function table(page: ReportPage, title: string, columns: [label: string, width: number][], rows: string[][], top: number) {
  page.text(title, MARGIN, top, { size: 12, strong: true });
  const header = top + 19;
  const headerHeight = columns.some(([label]) => label.includes("\n")) ? 29 : 19;
  const rowHeight = 16;
  page.rectangle(MARGIN, header, CONTENT_WIDTH, headerHeight, SHADE);
  let x = MARGIN;
  columns.forEach(([label, width], i) => {
    const anchor = i === 0 ? x + 7 : x + width - 7;
    const align = i === 0 ? "left" : "right";
    label.split("\n").forEach((line, lineIndex) => page.text(line, anchor, header + 4 + lineIndex * 10, { size: 8, strong: true, align }));
    rows.forEach((row, rowIndex) => page.text(row[i], anchor, header + headerHeight + rowIndex * rowHeight + 3, { size: 8.5, align }));
    x += width;
  });
  rows.forEach((_, i) => {
    const bottom = header + headerHeight + (i + 1) * rowHeight;
    page.line(MARGIN, bottom, RIGHT, bottom, GRID, 0.4);
  });
  return header + headerHeight + rows.length * rowHeight + 18;
}

function scenarioScorecard(page: ReportPage, scenario: Scenario, addPage: () => ReportPage) {
  const { letter, name, result, performance } = scenario;
  let top = page.heading(`Scenario ${letter} scorecard`, name);
  const s = result.summary;
  top = table(page, "Operation and coverage", [["Modeled result", 302], ["Value", 222]], [
    ["Electricity over available hours (kWh)", display(s.electricity)],
    [`Fuel over available hours (${s.boilerFuelUnit ?? "therms"})`, display(s.boilerFuelConsumption ?? s.gasTherms)],
    ["Complete modeled hours", display(s.completeHours, 0)],
    ["Below-minimum-stage heating / cooling calls", `${percent(s.heatingCyclingSharePercent)} / ${percent(s.coolingCyclingSharePercent)}`],
    ["Known unmet heating / cooling hours", `${display(s.unmetHeatingHours, 0)} / ${display(s.unmetCoolingHours, 0)}`],
    ["Known unmet heating / cooling load (MMBtu)", `${display(toMmbtu(s.unmetHeatingBtu))} / ${display(toMmbtu(s.unmetCoolingBtu))}`],
    ["Unknown heating / cooling performance hours", `${display(s.unknownHeatingHours, 0)} / ${display(s.unknownCoolingHours, 0)}`],
    ["Recovered MHGRH heat (MMBtu) / hours with unmet reheat", `${display(toMmbtu(s.reheatBtu))} / ${display(s.unmetReheatHours, 0)}`],
    ...(result.scenario.heating === "heat-pump" ? [
      ["Warmest heat-pump capacity shortfall", heatPumpHeatingLimitLabel(result.error ? null : result.heatPumpHeatingLimit)],
      ["Backup heat delivered (MMBtu) / operating hours", `${display(toMmbtu(s.backupHeatingBtu), 2)} / ${display(s.backupHeatingHours, 0)}`],
    ] : []),
  ], top);

  if (performance?.endUses.length) {
    top = table(page, "Annual energy and emissions by equipment use",
      [["Equipment use", 160], ["Electricity (kWh)", 98], ["Fuel", 86], ["Site energy (MMBtu)", 94], ["CO2e (t)", 86]],
      performance.endUses.map(use => [
        { heating: "Heating", cooling: "Cooling", fans: "Supply fans" }[use.id],
        display(use.electricity), use.fuelConsumption === 0 ? "0" : available(use.fuelConsumption) ? `${display(use.fuelConsumption)} ${use.fuelUnit ?? "therms"}` : "Unavailable",
        display(use.energy), display(use.co2e, 2),
      ]), top);
  }

  if (performance?.months.length) {
    top = table(page, "Monthly performance", [
      ["Month", 48], ["Electricity\n(kWh)", 70], [`Fuel\n(${performance.fuelUnit ?? "therms"})`, 61], ["Site energy\n(MMBtu)", 65],
      ["Electric cost\n(USD)", 72], ["Fuel cost\n(USD)", 68], ["Total cost\n(USD)", 76], ["CO2e\n(t)", 64],
    ], performance.months.map((month, i) => [
      PERFORMANCE_MONTHS[month.month - 1], display(month.electricity, 2), display(month.fuelConsumption, 2), display(month.energy, 2),
      money(performance.electricBill.months[i]?.total, 2), money(month.gasCost, 2), money(month.cost, 2), display(month.co2e, 2),
    ]), top);
  }

  const notes = new Set([result.error, performance?.reason, performance?.electricBill.reason, performance?.gasReason, performance?.emissionsReason]);
  for (const note of notes) {
    if (!note) continue;
    for (const line of page.wrap(note, CONTENT_WIDTH, 8)) {
      if (top + 11 > 738) {
        page = addPage();
        top = page.heading(`Scenario ${letter} scorecard`, name);
      }
      page.text(line, MARGIN, top, { size: 8, color: MUTED });
      top += 11;
    }
    top += 3;
  }
}

export async function analysisReport({ location, year, results, performance }: ReportData) {
  const document = await PDFDocument.create();
  document.setTitle(`BEAST analysis report - ${location} - ${year}`);
  document.setSubject("Equipment performance comparison");
  const regular = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const scenarios = results.map((result, index): Scenario => ({
    letter: scenarioLetter(index),
    name: scenarioName(result.scenario),
    color: paletteColor(PERFORMANCE_COLORS[index]),
    dash: SCENARIO_LINES[index],
    result,
    performance: performance[index],
  }));
  const subtitle = `${location}  ·  ${year} weather`;
  const pages: ReportPage[] = [];
  const addPage = () => {
    const page = reportPage(document.addPage([PAGE_WIDTH, PAGE_HEIGHT]), regular, bold, location, year);
    pages.push(page);
    return page;
  };
  annualGraphs(addPage(), scenarios, subtitle);
  monthlyGraphs(addPage(), scenarios, subtitle);
  scenarios.forEach(scenario => scenarioScorecard(addPage(), scenario, addPage));
  pages.forEach((page, i) => page.footer(i + 1, pages.length));
  return document.save();
}
