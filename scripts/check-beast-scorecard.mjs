/**
 * OFFLINE VERIFICATION. Runs assertions against the actual source functions.
 * A failed assertion stops the command and points to the check that disagreed.
 * These checks are independent of a live provider connection. Read the handbook
 * for which engineering assumptions each check covers.
 */

import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PDFDocument, decodePDFRawStream } from "pdf-lib";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url), cache = new Map();
function load(path) {
  let file = resolve(root, path);
  if (!existsSync(file)) file += existsSync(file + ".tsx") ? ".tsx" : ".ts";
  if (file.endsWith(".json")) return JSON.parse(readFileSync(file, "utf8"));
  if (cache.has(file)) return cache.get(file).exports;
  const module = { exports: {} }; cache.set(file, module);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, esModuleInterop: true } });
  const localRequire = name => name.startsWith("@/") ? load(name.slice(2)) : name.startsWith(".") ? load(resolve(dirname(file), name)) : require(name);
  new Function("require", "module", "exports", outputText)(localRequire, module, module.exports);
  return module.exports;
}
const { parseElectricTariffs, EPA_NATURAL_GAS } = load("lib/location-energy.ts");
const { electricityBill, tierCharge, annualPerformance } = load("lib/utility-billing.ts");
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`);
const schedule = () => Array.from({ length: 12 }, () => Array(24).fill(0));
const weekday = schedule(); weekday.forEach(month => { month[12] = 1; });
const raw = { label: "fixture", name: "Bundled TOU", utility: "Test Utility", sector: "Commercial", servicetype: "Bundled", startdate: 1,
  energyratestructure: [[{ max: 100, rate: .1, adj: .01, unit: "kWh" }, { rate: .2, unit: "kWh" }], [{ rate: .3, unit: "kWh" }]], energyweekdayschedule: weekday, energyweekendschedule: schedule(),
  demandratestructure: [[{ rate: 2 }], [{ rate: 3 }]], demandweekdayschedule: weekday, demandweekendschedule: schedule(), demandrateunit: "kW", demandwindow: 15,
  flatdemandstructure: [[{ rate: 5 }]], flatdemandmonths: Array(12).fill(0), flatdemandunit: "kW", fixedchargefirstmeter: 10, fixedchargeunits: "$/month", fueladjustmentsmonthly: Array(12).fill(.01) };
const tariff = parseElectricTariffs({ items: [raw] }, 100)[0];
const hour = (day, hour, electricity) => ({ year: 2025, month: 1, day, hour, minute: 0, electricity, gasTherms: 0 });
const hours = [hour(6, 12, 10), hour(6, 13, 120), hour(11, 12, 20)]; // Monday and Saturday.
const bill = electricityBill(hours, tariff);
assert.equal(bill.reason, null);
near(bill.months[0].energy, 23.5); near(bill.months[0].demand, 870); near(bill.months[0].fixed, 10); near(bill.months[0].total, 903.5);
assert.ok(bill.warnings.some(w => w.includes("15-minute")));
near(tierCharge(100, tariff.energyRates[0]), 11);
near(tierCharge(150, tariff.energyRates[0]), 21);
assert.throws(() => tierCharge(101, [tariff.energyRates[0][0]]));
assert.throws(() => tierCharge(10, [{ ...tariff.energyRates[0][0], rate: null, adjustment: null }]));
assert.throws(() => tierCharge(10, [{ ...tariff.energyRates[0][0], max: -1 }]));
near(tierCharge(10, [{ ...tariff.energyRates[0][1], rate: -.1 }]), -1);
near(electricityBill(hours, { ...tariff, minimumCharge: 1000, minimumChargeUnits: "$/month" }).months[0].minimum, 96.5);
near(electricityBill(hours, { ...tariff, minimumCharge: 2000, minimumChargeUnits: "$/year" }).total, 2000);
near(electricityBill(hours, { ...tariff, fixedCharge: 2, fixedChargeUnits: "$/day" }).months[0].fixed, 62);
near(electricityBill(hours, { ...tariff, fixedCharge: 240, fixedChargeUnits: "$/year" }).months[0].fixed, 20);
for (const bad of [undefined, { ...tariff, unsupportedClauses: ["Ratchet"] }, { ...tariff, serviceType: "Delivery" }, { ...tariff, energyWeekendSchedule: null }, { ...tariff, demandRateUnits: "kVA" }]) assert.equal(electricityBill(hours, bad).total, null);
for (const malformed of [{ fixedchargefirstmeter: "broken" }, { fueladjustmentsmonthly: [1] }, { energyratestructure: [[{ rate: .1, max: "bad" }]] }]) {
  const bad = parseElectricTariffs({ items: [{ ...raw, ...malformed }] }, 100)[0];
  assert.equal(electricityBill(hours, bad).total, null);
}
const seasonal = { ...tariff, flatDemandRates: [tariff.flatDemandRates[0], [{ max: null, rate: 8, adjustment: null, unit: null, sell: null }]], flatDemandMonths: [0, 1, ...Array(10).fill(0)] };
near(electricityBill([{ ...hours[0], month: 2, day: 3 }], seasonal).months[1].demand, 110);

const rows = Array.from({ length: 8760 }, (_, i) => { const d = new Date(Date.UTC(2025, 0, 1, i)); return { year: 2025, month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: 0 }; });
// Daily and demand-based limits affect tier allowances, never the $/kWh price.
const unitTariff = (unit, max) => parseElectricTariffs({ items: [{ ...raw,
  energyratestructure: [[{ max, rate: .1, unit, sell: .9 }, { rate: .2, unit, sell: .9 }]],
  energyweekdayschedule: schedule(), energyweekendschedule: schedule(), dgrules: "Net Metering",
  demandratestructure: undefined, flatdemandstructure: undefined, fueladjustmentsmonthly: undefined,
  fixedchargefirstmeter: 0,
}] }, 100)[0];
for (const [unit, max, expected] of [["kWh", 100, 20], ["kWh daily", 2, 23.8], ["kWh/kW", 1, 18], ["kWh/kW daily", .02, 22.56]]) {
  const selected = unitTariff(unit, max);
  assert.deepEqual(selected.unsupportedClauses, []);
  assert.ok(selected.notes.some(note => note.includes("no export compensation")));
  const computed = electricityBill(hours, selected);
  assert.equal(computed.reason, null);
  near(computed.months[0].energy, expected);
  near(electricityBill([hour(6, 12, 0)], selected).total, 0);
  assert.equal(electricityBill([hour(6, 12, -1)], selected).total, null);
}
const dailyFebruary = electricityBill([{ ...hour(3, 12, 150), month: 2 }], unitTariff("kWh daily", 2));
near(dailyFebruary.months[1].energy, 24.4); // 56 kWh allowance in February 2025.
assert.equal(electricityBill(hours, unitTariff("MWh", 1)).total, null);
const mixed = unitTariff("kWh/kW", 1);
mixed.energyRates[0][1].unit = "kWh";
near(electricityBill(hours, mixed).months[0].energy, 18);
const result = { scenario: { heating:"resistance",cooling:"heat-pump",efficiency:"standard" }, error: null, rows: rows.map(() => ({ electricity: 1,gasTherms:0,boilerFuelConsumption:0,boilerFuelInputBtu:0 })), summary: { fullYear: true, completeHours: 8760, electricity: 8760, gasTherms:0, boilerFuelConsumption:0,boilerFuelInputBtu:0,boilerFuelUnit:null, unmetHeatingHours: 0, unmetCoolingHours: 0 } };
const region = { kgCo2ePerKwh: .5, year: 2023, code: "TEST" };
const performance = annualPerformance(result, rows, tariff, region);
const manual = annualPerformance(result, rows, tariff, region, undefined, undefined, .15);
near(manual.cost, 8760 * .15);
near(manual.co2e, 8760 * .5 / 1000);
near(manual.energy, 8760*3412.141633/1e6);
near(annualPerformance(result, rows, undefined, region, undefined, undefined, .15).cost, manual.cost);
near(electricityBill(hours, undefined, 0).total, 0);
for (const invalidRate of [-1, NaN, Infinity]) assert.equal(electricityBill(hours, tariff, invalidRate).total, null);
assert.ok(manual.electricBill.months.every(m => m.demand === 0 && m.fixed === 0 && m.minimum === 0));
const demandTierPerformance = annualPerformance(result, rows, unitTariff("kWh/kW", 100), region);
near(demandTierPerformance.cost, 8760 * .2 - 12 * 100 * .1);
const { energyEmissions, totalCo2e } = load("lib/emissions.ts");
near(energyEmissions(1000, 0, region, undefined).co2e, 500);
near(totalCo2e(result, region) / 1000, performance.co2e);
assert.equal(energyEmissions(1000, 0, undefined, undefined).co2e, null);
assert.equal(energyEmissions(-1, 0, region, undefined).co2e, null);
assert.equal(energyEmissions(null, 0, region, undefined).co2e, null);
for (const key of ["energy", "cost", "co2e"]) near(performance[key], performance.months.reduce((sum, month) => sum + month[key], 0));
assert.equal(annualPerformance(result, rows, undefined, region).cost, null);
assert.equal(annualPerformance(result, rows, tariff, undefined).co2e, null);
assert.equal(annualPerformance({ ...result, error: "Awaiting curves" }, rows, tariff, region).energy, null);
assert.equal(annualPerformance({ ...result, summary: { ...result.summary, fullYear: false } }, rows, tariff, region).energy, null);
const duplicate = [...rows]; duplicate[1] = duplicate[0];
assert.equal(annualPerformance(result, duplicate, tariff, region).energy, null);
const badCalendar = [...rows]; badCalendar[0] = { ...badCalendar[0], month: 13 };
assert.equal(annualPerformance(result, badCalendar, tariff, region).energy, null);
const missing = { ...result, rows: result.rows.map((r, i) => i === 0 ? { ...r, electricity: null, status: "Detailed fan methodology" } : r) };
const incomplete = annualPerformance(missing, rows, tariff, region);
assert.equal(incomplete.energy, null);
assert.equal(incomplete.cost, null);
assert.equal(incomplete.electricBill.reason, null);
assert.match(incomplete.reason, /First incomplete hour: 2025-01-01 at 00:00/);
assert.doesNotMatch(incomplete.reason, /fan methodology/);
const missingHumidity = rows.map((row, i) => i === 0 ? { ...row, humidity: null } : row);
assert.match(annualPerformance(missing, missingHumidity, tariff, region).reason, /Missing outdoor relative humidity/);
const { AnnualScorecard } = load("components/annual-scorecard.tsx");
const render = (metrics, results = metrics.map(() => result)) => renderToStaticMarkup(createElement(AnnualScorecard, { performance: metrics, results, location: "Test City, WI", year: 2025, loading: false }));
const pendingHtml = renderToStaticMarkup(createElement(AnnualScorecard, { performance: [], results: [result], location: "Test City, WI", year: 2025, loading: false, ready: false }));
assert.match(pendingHtml, /Load results/);
assert.doesNotMatch(pendingHtml, /scorecard-scenario/);
const { analysisReport } = load("lib/analysis-report.ts");
const reportInputs = {
  location: "Test <City>, Wisconsin", year: 2025,
  results: Array(5).fill(result), performance: Array(5).fill(manual),
};
async function pdfPageText(bytes) {
  assert.equal(Buffer.from(bytes.subarray(0, 5)).toString(), "%PDF-");
  const pdf = await PDFDocument.load(bytes);
  return pdf.getPages().map(page => page.node.Contents().asArray().flatMap(ref => {
    const operators = Buffer.from(decodePDFRawStream(pdf.context.lookup(ref)).decode()).toString("latin1");
    return [...operators.matchAll(/<([\dA-F]+)> Tj/g)].map(([, hex]) => Buffer.from(hex, "hex").toString("latin1"));
  }).join("\n"));
}
const report = await pdfPageText(await analysisReport(reportInputs));
assert.equal(report.length, 7);
assert.match(report[0], /Test <City>, Wisconsin/);
assert.match(report[0], /Annual system tradeoffs/);
assert.match(report[0], /\$1,314/);
assert.match(report[1], /Monthly system tradeoffs/);
for (const page of report.slice(0, 2)) {
  assert.match(page, /Modeled site energy/);
  assert.match(page, /Estimated utility cost/);
  assert.match(page, /CO2e emissions/);
}
assert.match(report[1], /Jan[\s\S]*Dec/);
assert.match(report[6], /Scenario E scorecard/);
assert.match(report[6], /Known unmet heating \/ cooling hours/);
const heatPumpResult = {
  ...result, scenario: { ...result.scenario, heating: "heat-pump" },
  summary: { ...result.summary, backupHeatingBtu: 12_500_000, backupHeatingHours: 83 },
  heatPumpHeatingLimit: { outdoorF: 24.6, boundaryEstimate: false, evaluatedHours: 1200, unknownHours: 0 },
};
const heatPumpReport = await pdfPageText(await analysisReport({ ...reportInputs, results: [heatPumpResult], performance: [manual] }));
assert.match(heatPumpReport[2], /Warmest heat-pump capacity shortfall/);
assert.match(heatPumpReport[2], /24.6°F outdoors/);
assert.match(heatPumpReport[2], /Backup heat delivered \(MMBtu\) \/ operating hours/);
assert.match(heatPumpReport[2], /12.5 \/ 83/);
const heatPumpScorecard = render([manual], [heatPumpResult]);
assert.match(heatPumpScorecard, /Warmest hourly shortfall at 24.6°F outdoors/);
assert.match(heatPumpScorecard, /12.5 MMBtu across 83 hours/);
assert.doesNotMatch(report.join("\n"), /assumptions|Manual electricity rate|Applied electricity tariff|Building inputs/i);
const unavailable = annualPerformance(result, rows, undefined, undefined);
const incompleteReport = await pdfPageText(await analysisReport({ ...reportInputs, results: [result], performance: [unavailable] }));
assert.match(incompleteReport[0], /Unavailable/);
assert.doesNotMatch(incompleteReport[0], /\$0/);
assert.equal(incompleteReport[1].match(/Monthly data unavailable/g)?.length, 2);
const html = render(Array(5).fill(performance));
assert.match(html, /Scenario E/);
assert.match(html, /Heat Pump Cooling \+ Electric Resistance Heating/); assert.match(html, /Compare annual performance/); assert.match(html, /Monthly performance/);
assert.match(html, /Annual energy consumption/); assert.match(html, /Annual CO/);
assert.doesNotMatch(html, /bypass factor|rated COP/);
assert.match(render([annualPerformance(result, rows, undefined, undefined)]), /Unavailable/);
assert.doesNotMatch(render([annualPerformance({ ...result, error: "Awaiting curves" }, rows, undefined, undefined)]), /\$0/);
const resultsWithDiagnostics = { ...result, reheatCapacityBtuHr: 12000, summary: {
  ...result.summary, heatingCyclingSharePercent: 20, reheatBtu: 3e6, unmetReheatHours: 5, unmetHeatingHours: 12,
} };
assert.doesNotMatch(render([performance], [resultsWithDiagnostics]), /Calls requiring below-minimum-stage cycling|MHGRH recovered|Known unmet loads|Missing data appear as gaps|8,760 complete hourly energy records/);
const gasData={status:"ok",state:"WI",prices:Array.from({length:12},(_,i)=>({period:`2026-${String(i+1).padStart(2,"0")}`,dollarsPerMcf:10.26}))};
const gasResult={...result,scenario:{heating:"gas",cooling:"heat-pump",efficiency:"standard"},rows:rows.map(()=>({electricity:0,gasTherms:1,boilerFuelConsumption:1,boilerFuelInputBtu:100000})),summary:{...result.summary,electricity:0,gasTherms:8760,boilerFuelConsumption:8760,boilerFuelInputBtu:876000000,boilerFuelUnit:"therms"}};
const gasPerformance=annualPerformance(gasResult,rows,undefined,undefined,gasData,EPA_NATURAL_GAS);
near(gasPerformance.cost,8760);near(gasPerformance.co2e,8760*EPA_NATURAL_GAS.kgCo2ePerTherm/1000);near(gasPerformance.energy,876);
assert.equal(annualPerformance(gasResult,rows,undefined,undefined,undefined,EPA_NATURAL_GAS).cost,null);
near(annualPerformance(gasResult,rows,undefined,undefined,undefined,EPA_NATURAL_GAS).co2e,gasPerformance.co2e);
assert.match(render([gasPerformance],[gasResult]),/Heat Pump Cooling \+ Natural Gas Heating/);
console.log("Scorecard checks passed: electricity tariffs, independent costs/emissions, complete-year validation, reconciliation, missing curves, and rendered scorecards/graphs.");

// Component totals must reconcile without allocating fan energy to overlapping calls.
const componentResult={...result,rows:result.rows.map(r=>({...r,heatingElectricity:.2,coolingElectricity:.6,fanElectricity:.2}))};
const componentPerformance=annualPerformance(componentResult,rows,undefined,region);
for(const metric of ['energy','co2e'])near(componentPerformance.endUses.reduce((sum,use)=>sum+use[metric],0),componentPerformance[metric]);
near(componentPerformance.endUses.find(use=>use.id==='fans').electricity,1752);
const componentGas={...gasResult,rows:gasResult.rows.map(r=>({...r,electricity:1,heatingElectricity:0,coolingElectricity:.6,fanElectricity:.4}))};
const componentGasPerformance=annualPerformance(componentGas,rows,undefined,region,undefined,EPA_NATURAL_GAS);
for(const metric of ['energy','co2e'])near(componentGasPerformance.endUses.reduce((sum,use)=>sum+use[metric],0),componentGasPerformance[metric]);
near(componentGasPerformance.endUses.find(use=>use.id==='heating').energy,876);
near(componentGasPerformance.endUses.find(use=>use.id==='heating').co2e,gasPerformance.co2e);
const missingFactor=annualPerformance(componentGas,rows,undefined,undefined,undefined,EPA_NATURAL_GAS);
assert.equal(missingFactor.co2e,null);
near(missingFactor.endUses.find(use=>use.id==='heating').co2e,gasPerformance.co2e);
assert.equal(missingFactor.endUses.find(use=>use.id==='cooling').co2e,null);
assert.ok(missingFactor.endUses.every(use=>use.energy!==null));
const oil={...componentGas,summary:{...componentGas.summary,boilerFuelUnit:'gal'},rows:componentGas.rows.map(r=>({...r,gasTherms:0,boilerFuelUnit:'gal',boilerFuelInputBtu:140000}))};
const oilPerformance=annualPerformance(oil,rows,undefined,region,undefined,EPA_NATURAL_GAS);
assert.equal(oilPerformance.co2e,null);
assert.equal(oilPerformance.endUses.find(use=>use.id==='heating').co2e,null);
assert.ok(oilPerformance.endUses.find(use=>use.id==='cooling').co2e>0);
assert.ok(oilPerformance.endUses.find(use=>use.id==='heating').energy>0);
assert.deepEqual(annualPerformance({...componentResult,summary:{...componentResult.summary,fullYear:false}},rows,undefined,region).endUses,[]);
const missingComponent={...componentResult,rows:componentResult.rows.map((r,i)=>i===0?{...r,fanElectricity:null}:r)};
assert.equal(annualPerformance(missingComponent,rows,undefined,region).endUses.find(use=>use.id==='fans').energy,null);
const idle={...componentResult,rows:componentResult.rows.map(r=>({...r,electricity:0,heatingElectricity:0,coolingElectricity:0,fanElectricity:0}))};
assert.ok(annualPerformance(idle,rows,undefined,undefined).endUses.every(use=>use.energy===0&&use.co2e===0));
const breakdownHtml=render([componentPerformance,componentGasPerformance],[componentResult,{...componentGas,summary:{...componentGas.summary,unmetHeatingBtu:39700000,unmetHeatingHours:54}}]);
assert.match(breakdownHtml,/Heating, cooling and fan breakdown/);
assert.match(breakdownHtml,/Cooling, excluding supply fans/);
assert.match(breakdownHtml,/Supply fans, all operating hours/);
assert.match(breakdownHtml,/Total equipment/);
assert.doesNotMatch(breakdownHtml,/39.7 MMBtu across 54 hours|Unmet loads remain after any configured backup heating/);
assert.match(breakdownHtml,/colSpan="2"/i);
console.log('End-use breakdown checks passed: component reconciliation, gas and oil, missing factors/components, zero use, incomplete years and comparison table.');
