import type { Place } from "./climate";
import type { DesignSizing } from "./design-sizing";
import { coolingFor, curveRangeMode, scenarioLetter, scenarioName } from "./equipment";
import { equipmentCsvMetadata, type EquipmentResult } from "./equipment-model";
import type { ElectricTariff, EmissionRegion, LocationEnergyContext } from "./location-energy";
import { DEFAULT_SCHOOL, SCHOOL_FIELDS, schoolCsvMetadata, type SchoolAssumptions } from "./school";
import type { SolarLocation } from "./solar";
import type { AnnualPerformance } from "./utility-billing";

export type AnalysisReportInputs = {
  school: SchoolAssumptions;
  buildingType?: string;
  design?: DesignSizing;
  timezone: string;
  solar?: SolarLocation | null;
  weatherSource: string;
};

type ReportData = AnalysisReportInputs & {
  place: Place;
  year: number;
  weatherHours: number;
  results: EquipmentResult[];
  performance: AnnualPerformance[];
  tariff?: ElectricTariff;
  manualRate?: number;
  region?: EmissionRegion;
  locationEnergy: LocationEnergyContext | null;
};

const escape = (value: unknown) => {
  const text = value == null ? "Unavailable" : typeof value === "object" ? JSON.stringify(value) : String(value);
  return text.replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"} as Record<string, string>)[c]);
};
const number = (value: number | null | undefined, digits = 2) => value == null ? "Unavailable" : value.toLocaleString("en-US", { maximumFractionDigits: digits });
const label = (key: string) => key.replaceAll("_", " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, c => c.toUpperCase());

function table(headers: readonly string[], rows: readonly (readonly unknown[])[]) {
  return `<table><thead><tr>${headers.map(h => `<th scope="col">${escape(h)}</th>`).join("")}</tr></thead><tbody>${rows.map(
    ([first, ...rest]) => `<tr><th scope="row">${escape(first)}</th>${rest.map(cell => `<td>${escape(cell)}</td>`).join("")}</tr>`,
  ).join("")}</tbody></table>`;
}
const inputs = (values: Record<string, unknown>) => table(["Input or assumption", "Value"], Object.entries(values)
  .filter(([, value]) => value !== "" && value != null).map(([key, value]) => [label(key), value]));
const scenarioTitle = (result: EquipmentResult, index: number) => `Scenario ${scenarioLetter(index)} · ${scenarioName(result.scenario)}`;

function scorecard(result: EquipmentResult, performance: AnnualPerformance | undefined, index: number) {
  const s = result.summary;
  const notes = [...new Set([result.error, performance?.reason, performance?.electricBill.reason, performance?.gasReason,
    performance?.emissionsReason, ...(performance?.electricBill.warnings ?? [])].filter(Boolean))];
  return `<section class="scenario"><h3>${escape(scenarioTitle(result, index))}</h3>
    ${table(["Operation and coverage", "Result"], [
      ["Electricity (kWh, available hours)", number(s.electricity)],
      [`Fuel (${s.boilerFuelUnit ?? "therms"}, available hours)`, number(s.boilerFuelConsumption ?? s.gasTherms)],
      ["Complete modeled hours", number(s.completeHours, 0)],
      ["Heating / cooling below minimum stage (% of evaluated call hours)", `${number(s.heatingCyclingSharePercent, 1)} / ${number(s.coolingCyclingSharePercent, 1)}`],
      ["Known unmet heating / cooling (hours)", `${number(s.unmetHeatingHours, 0)} / ${number(s.unmetCoolingHours, 0)}`],
      ["Unknown heating / cooling performance (hours)", `${number(s.unknownHeatingHours, 0)} / ${number(s.unknownCoolingHours, 0)}`],
      ["MHGRH recovered heat (MMBtu)", number(s.reheatBtu == null ? null : s.reheatBtu / 1e6)],
      ["Unmet reheat (hours)", number(s.unmetReheatHours, 0)],
    ])}
    ${notes.map(note => `<p class="note">${escape(note)}</p>`).join("")}
    ${performance?.endUses.length ? `<h4>Annual energy and emissions by equipment use</h4>${table(
      ["Equipment use", "Electricity (kWh)", "Fuel", "Site energy (MMBtu)", "CO₂e (t)"],
      performance.endUses.map(use => [use.id === "fans" ? "Supply fans" : label(use.id), number(use.electricity),
        use.fuelConsumption == null ? "Unavailable" : `${number(use.fuelConsumption)} ${use.fuelUnit ?? "therms"}`, number(use.energy), number(use.co2e)]),
    )}` : ""}
    ${performance?.months.length ? `<h4>Monthly performance</h4>${table(
      ["Month", "Electricity (kWh)", `Fuel (${performance.fuelUnit ?? "therms"})`, "Site energy (MMBtu)", "Electricity cost ($)", "Fuel cost ($)", "Fuel price period", "Total cost ($)", "CO₂e (t)"],
      performance.months.map((m, i) => [m.month, number(m.electricity), number(m.fuelConsumption), number(m.energy),
        number(performance.electricBill.months[i]?.total), number(m.gasCost), m.fuelConsumption > 0 ? m.gasPeriod : "Not used", number(m.cost), number(m.co2e)]),
    )}` : ""}
  </section>`;
}

export function analysisReport(data: ReportData): string {
  const { place, year, school, design, results, performance, locationEnergy, manualRate, tariff, region } = data;
  const location = `${place.name}, ${place.state}`;
  const buildingMetadata = schoolCsvMetadata(school, location, data.timezone, data.solar);
  const buildingFields = new Set(SCHOOL_FIELDS.flatMap(group => group.fields.map(f => `${f.label} (${f.unit})`)));
  const equipmentMetadata = results.map(result => equipmentCsvMetadata(school, result));
  const common = Object.fromEntries(Object.entries(equipmentMetadata[0] ?? {}).filter(
    ([key, value]) => (/_basis$/i.test(key) || key === "Equipment_model") && equipmentMetadata.every(item => item[key] === value),
  ));
  const gas = locationEnergy?.gas;
  const combustion = locationEnergy?.emissions.naturalGas;
  const appliedTariff = manualRate === undefined ? tariff : undefined;

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>BEAST report – ${escape(location)} – ${year}</title><style>
    :root{color-scheme:light;font:15px/1.5 system-ui,sans-serif;color:#20354b;background:#fff}
    body{max-width:1080px;margin:2.5rem auto;padding:0 1.4rem}h1,h2,h3,h4{line-height:1.2;color:#173953}
    h1{margin-bottom:.4rem}h2{border-top:2px solid #b6d1df;padding-top:.8rem;margin-top:2rem}h3{margin-top:1.45rem}
    table{border-collapse:collapse;width:100%;margin:.65rem 0 1.25rem}th,td{text-align:left;vertical-align:top;padding:.42rem .6rem;border:1px solid #d8e2e8;overflow-wrap:anywhere}
    thead th{background:#eaf3f8}tbody th{font-weight:600}tbody tr:nth-child(even){background:#f7fafb}
    .note{color:#4b6275}.scenario{margin-bottom:1.6rem}h2,h3,h4{break-after:avoid}tr{break-inside:avoid}
    @media print{@page{margin:14mm}body{margin:0;padding:0;font-size:10pt}thead{display:table-header-group}}
    </style></head><body>
    <header><h1>BEAST analysis report</h1><p>${escape(location)} · ${year} weather · ${results.length} equipment ${results.length === 1 ? "comparison" : "comparisons"}</p></header>
    <main><h2>Equipment scorecards</h2>
    ${table(["Equipment combination", "Annual site energy (MMBtu)", "Estimated annual utility cost ($)", "Annual CO₂e (metric tons)"],
      results.map((result, i) => [scenarioTitle(result, i), number(performance[i]?.energy), number(performance[i]?.cost), number(performance[i]?.co2e)]))}
    <p class="note">Equipment-only estimates. Annual totals require 8,760 complete hourly energy records. Electricity cost uses the selected tariff or flat rate. Natural-gas cost uses the EIA delivered-price benchmark. Unmet loads are excluded from energy and emissions.</p>
    ${results.map((result, i) => scorecard(result, performance[i], i)).join("")}
    <h2>Location, weather and design</h2>
    ${inputs({ location, county: place.county, latitude: place.latitude, longitude: place.longitude, weatherYear: year,
      time: data.timezone, weatherHours: data.weatherHours, weatherDataset: "Sup3rCC EC-Earth3-CC SSP2-4.5", weatherSource: data.weatherSource,
      designSizingBasis: design?.basis, designSizingError: design?.error, ...design?.metadata })}
    <h2>Building inputs</h2>
    ${data.buildingType ? `<p>Selected ComStock building type: ${escape(data.buildingType)}</p>` : ""}
    ${SCHOOL_FIELDS.map(group => `<h3>${escape(group.title)}</h3>${table(["Input", "Value", "Unit"], group.fields.map(field => {
      const value = school[field.key] ?? DEFAULT_SCHOOL[field.key];
      return [field.label, field.options?.find(option => option.value === value)?.label ?? value, field.unit];
    }))}`).join("")}
    <h3>Building model and construction assumptions</h3>
    ${inputs(Object.fromEntries(Object.entries(buildingMetadata).filter(([key]) => !buildingFields.has(key))))}
    <h2>Electricity, gas and emissions assumptions</h2>
    ${inputs({
      electricityPricing: manualRate !== undefined ? "Manual flat rate" : appliedTariff ? "OpenEI tariff" : "No tariff selected",
      "Manual electricity rate ($/kWh)": manualRate, electricitySource: locationEnergy?.electricity.sourceUrl,
      selectedEgridRegion: region?.code ?? "No subregion selected", regionName: region?.name, egridYear: region?.year,
      "Electricity emissions (kg CO₂e/kWh)": region?.kgCo2ePerKwh, egridSource: locationEnergy?.emissions.sourceUrl,
      gasPriceSource: gas?.sourceUrl, gasPriceState: gas?.state, providerDataRetrievedAt: locationEnergy?.retrievedAt,
    })}
    ${appliedTariff ? `<h3>Applied electricity tariff</h3>${inputs(appliedTariff)}` : ""}
    ${gas?.prices.length ? `<h3>Natural-gas price inputs</h3>${table(["EIA source month", "Commercial delivered price ($/Mcf)"], gas.prices.map(p => [p.period, p.dollarsPerMcf]))}` : ""}
    ${combustion ? `<h3>Natural-gas conversion and emissions factors</h3>${inputs(combustion)}` : ""}
    <h2>Equipment inputs and calculation assumptions</h2>
    ${Object.values(common).some(value => value != null) ? `<h3>Common calculation assumptions</h3>${inputs(common)}` : ""}
    ${results.map((result, i) => `<h3>${escape(scenarioTitle(result, i))}</h3>
      ${inputs({ ...result.scenario, cooling: coolingFor(result.scenario), rangeMode: curveRangeMode(result.scenario), airflowMode: result.scenario.airflowMode ?? "variable" })}
      ${inputs(Object.fromEntries(Object.entries(equipmentMetadata[i]).filter(([key]) => !Object.hasOwn(common, key) && !Object.hasOwn(design?.metadata ?? {}, key))))}`,
    ).join("")}
    </main></body></html>`;
}
