export type BoilerFuelUnit = "therms";

export type OnOffBoilerHour = {
  capacityBtuHr: number | null;
  deliveredOutputBtuHr: number | null;
  partLoadRatio: number | null;
  runtimeFraction: number | null;
  gasTherms: number | null;
  fuelConsumption: number | null;
  fuelUnit: BoilerFuelUnit | null;
  fuelInputBtu: number | null;
};

/** Calculates full-fire runtime and fuel for one hourly timestep. */
export function calculateNoncondensingOnOffBoilerHour(
  loadBtuHr: number | null,
  capacityBtuHr: number | null,
  efficiencyPercent: number | null,
  durationHours = 1,
  partLoadEfficiencyMultiplier = 1,
): OnOffBoilerHour {
  if (typeof loadBtuHr !== "number" || !Number.isFinite(loadBtuHr) || loadBtuHr < 0 ||
      typeof capacityBtuHr !== "number" || !Number.isFinite(capacityBtuHr) || capacityBtuHr < 0 ||
      typeof efficiencyPercent !== "number" || !Number.isFinite(efficiencyPercent) || efficiencyPercent <= 0 || efficiencyPercent > 100 ||
      !Number.isFinite(partLoadEfficiencyMultiplier) || partLoadEfficiencyMultiplier <= 0 ||
      !Number.isFinite(durationHours) || durationHours < 0 || (capacityBtuHr === 0 && loadBtuHr > 0)) {
    return { capacityBtuHr, deliveredOutputBtuHr: null, partLoadRatio: null, runtimeFraction: null, gasTherms: null, fuelConsumption: null, fuelUnit: "therms", fuelInputBtu: null };
  }

  if (capacityBtuHr === 0) return { capacityBtuHr, deliveredOutputBtuHr: 0, partLoadRatio: 0, runtimeFraction: 0, gasTherms: 0, fuelConsumption: 0, fuelUnit: "therms", fuelInputBtu: 0 };

  const deliveredOutputBtuHr = Math.min(loadBtuHr, capacityBtuHr);
  const partLoadRatio = deliveredOutputBtuHr / capacityBtuHr;
  const runtimeFraction = partLoadRatio;
  const efficiency = efficiencyPercent / 100;
  // One therm = 100,000 Btu. Runtime scales the boiler's full-fire input.
  // This equals delivered output / efficiency when the placeholder multiplier is 1.
  const gasTherms = capacityBtuHr * runtimeFraction * durationHours /
    (100_000 * efficiency * partLoadEfficiencyMultiplier);

  return { capacityBtuHr, deliveredOutputBtuHr, partLoadRatio, runtimeFraction, gasTherms, fuelConsumption: gasTherms, fuelUnit: "therms", fuelInputBtu: gasTherms * 100_000 };
}
