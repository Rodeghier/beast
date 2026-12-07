/**
 * EQUIPMENT INPUT DEFINITIONS. Type declarations describe allowed choices,
 * like checking the keys and possible values of a Python dictionary.
 * The combination name is derived from heating and cooling choices.
 * No building loads or hourly energy are calculated here.
 */

export type HeatingEquipment = "heat-pump" | "gas" | "resistance";
export type CurveRangeMode = "bounded" | "strict";
export type EquipmentStage = "automatic" | "single" | "multi" | "variable";
export type BackupHeating = "resistance" | "gas";
export type EquipmentScenario = { heating: HeatingEquipment; efficiency: "standard" | "high"; stage: EquipmentStage; gasEfficiencyPercent: number | null; backupHeating: BackupHeating | null; backupSwitchoverF: number | null; backupGasEfficiencyPercent: number | null; airflowMode?: "variable" | "fixed"; rangeMode?: CurveRangeMode;
  cooling?: "packaged" | "campus-chilled-water";
  campusSupplyCfm?: number | null;
  campusFanWattsPerCfm?: number | null;
  campusWaterDeltaF?: number | null;
  campusHeatingCop?: number | null;
  campusCoolingCapacityBtuHr?: number | null;
  campusSensibleCapacityBtuHr?: number | null;
  campusHeatingCapacityBtuHr?: number | null;
  campusReturnFanKw?: number | null;
  // Read the efficiency entered for an older large-boiler scenario.
  boilerSizeClass?: "small" | "large"; largeBoilerEfficiencyPercent?: number | null };
export const curveRangeMode = (scenario: EquipmentScenario): CurveRangeMode => scenario.rangeMode ?? "bounded";
export const EQUIPMENT_NAMES: Record<HeatingEquipment, string> = { "heat-pump": "Rooftop Packaged Heat Pump", gas: "Natural Gas", resistance: "Electric Resistance" };
export const coolingEquipmentName = (scenario: EquipmentScenario) => scenario.cooling==="campus-chilled-water"?"Campus Chilled Water":EQUIPMENT_NAMES["heat-pump"];
export function campusHeatingCop(scenario: EquipmentScenario) {
  return scenario.campusHeatingCop===undefined?3:scenario.campusHeatingCop;
}
// CEE497 AHU-1, Daikin CAH035GDCC technical data sheet dated November 15, 2026.
export const CEE497_AHU_SELECTION = {
  campusSupplyCfm: 14500,
  campusFanWattsPerCfm: 10800 / 14500,
  campusReturnFanKw: 7.8,
  campusWaterDeltaF: 54 - 42,
  campusCoolingCapacityBtuHr: 530217,
  campusSensibleCapacityBtuHr: 414633,
  campusHeatingCapacityBtuHr: 211851,
};
export const scenarioName = (scenario: EquipmentScenario): string => `${scenario.cooling==="campus-chilled-water"?"Campus Chilled Water":"Heat Pump Cooling"} + ${scenario.heating==="heat-pump"?"Heat Pump":EQUIPMENT_NAMES[scenario.heating]} Heating${scenario.cooling!=="campus-chilled-water"&&scenario.heating==="heat-pump"&&scenario.backupHeating?` (${scenario.backupHeating==="gas"?"Natural gas":"Electric resistance"} backup${typeof scenario.backupSwitchoverF==="number"?`, compressor lockout at or below ${scenario.backupSwitchoverF}°F`:""})`:""}`;
export const DEFAULT_GAS_EFFICIENCY_PERCENT = 90;
export const MAX_EQUIPMENT_COMPARISONS = 5;
export const scenarioLetter = (index: number) => String.fromCharCode(65 + index);

export type HeatPumpHeatingLimit = { outdoorF: number | null; boundaryEstimate: boolean; evaluatedHours: number; unknownHours: number };

export function heatPumpHeatingLimitLabel(limit: HeatPumpHeatingLimit | null) {
  if (!limit) return "Unavailable";
  if (limit.evaluatedHours === 0) return limit.unknownHours > 0 ? "Unavailable for all heating hours" : "No heating calls";
  const result = limit.outdoorF === null
    ? "None in evaluated hours"
    : `${limit.outdoorF.toLocaleString("en-US", { maximumFractionDigits: 1 })}°F outdoors${limit.boundaryEstimate ? " (curve boundary estimate)" : ""}`;
  return limit.unknownHours > 0 ? `${result} · ${limit.unknownHours.toLocaleString("en-US")} heating hours unavailable` : result;
}
export const newScenario = (heating: HeatingEquipment = "heat-pump"): EquipmentScenario => ({
  heating, efficiency: "standard", stage: "automatic",
  gasEfficiencyPercent: DEFAULT_GAS_EFFICIENCY_PERCENT,
  backupHeating: "gas", backupSwitchoverF: 0, backupGasEfficiencyPercent: DEFAULT_GAS_EFFICIENCY_PERCENT,
  rangeMode: "bounded", airflowMode: "variable",
});
export const gasHeatingEfficiency = (scenario: EquipmentScenario): number | null =>
  scenario.boilerSizeClass === "large" && scenario.largeBoilerEfficiencyPercent !== undefined
    ? scenario.largeBoilerEfficiencyPercent
    : scenario.gasEfficiencyPercent;
export function validGasEfficiency(percent: number | null): percent is number { return typeof percent === "number" && Number.isFinite(percent) && percent > 0 && percent <= 100; }

export function validateBackup(scenario: EquipmentScenario): string | null {
  if (scenario.heating !== "heat-pump") return null;
  if (scenario.backupHeating !== "gas" && scenario.backupHeating !== "resistance") return "Select electric resistance or natural gas backup heat for heat-pump heating.";
  if (typeof scenario.backupSwitchoverF !== "number" || !Number.isFinite(scenario.backupSwitchoverF)) return "Enter the backup heat switchover outdoor temperature in °F.";
  if (scenario.backupHeating === "gas" && !validGasEfficiency(scenario.backupGasEfficiencyPercent)) return "Enter backup natural-gas heating efficiency above 0% and at or below 100%.";
  return null;
}
