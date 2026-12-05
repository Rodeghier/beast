/**
 * COIL ENTERING AIR. Mixes scheduled ventilation with modeled return air.
 * Temperatures at the public function boundary are Fahrenheit; psychrometric
 * equations below use Celsius, kg water/kg dry air and kJ/kg dry air.
 * Infiltration affects building loads but does not pass through this mixer.
 */

import { celsius, fahrenheit, humidityRatio, wetBulbF, type SchoolAssumptions, type SchoolRow } from "./school";

export { wetBulbF, humidityRatioAtWetBulb } from "./school";

export const MIXING_PRESSURE_PA = 101325;
export const enthalpy = (dryC: number,w: number) => 1.006*dryC+w*(2501+1.86*dryC);
export type AirContext = { outdoorF: number; outdoorW: number; outdoorH: number; returnF: number; returnW: number; returnH: number; ventilationCfm: number };
// Prepare the outdoor and return states once the building conditions are known.
// Return DB is the free-float estimate limited by active thermostat setpoints;
// return RH uses the entered indoor target, not a dynamic humidity simulation.
export function airContext(row: SchoolRow, school: SchoolAssumptions): AirContext | null {
  if (row.temperatureF===null || row.freeFloatF===null || !Number.isFinite(row.ventilationCfm) || row.ventilationCfm<0) return null;
  const outdoorW=humidityRatio(row.temperature,row.humidity), returnF=Math.min(row.coolingSetpointF,Math.max(row.heatingSetpointF,row.freeFloatF));
  const returnW=humidityRatio(celsius(returnF),school.indoorRh);
  if (outdoorW===null || returnW===null) return null;
  return {outdoorF:row.temperatureF,outdoorW,outdoorH:enthalpy(celsius(row.temperatureF),outdoorW),returnF,returnW,returnH:enthalpy(celsius(returnF),returnW),ventilationCfm:row.ventilationCfm};
}
export function mixAir(context: AirContext | null, supplyCfm: number) {
  if (!context || !Number.isFinite(supplyCfm) || supplyCfm<=0) return null;
  // Mechanical ventilation divided by installed supply CFM gives the mixing fraction.
  // CFM fractions approximate dry-air mass fractions at standard conditions.
  // Airflow does not resize equipment. Admit at most 100% outdoor air and
  // disclose the remaining ventilation request separately. Building thermal
  // loads retain the full requested ventilation load for a conservative check.
  const fraction=Math.min(1,context.ventilationCfm/supplyCfm);
  const unmetVentilationCfm=Math.max(0,context.ventilationCfm-supplyCfm);
  const mixedHumidity=(1-fraction)*context.returnW+fraction*context.outdoorW;
  const h=(1-fraction)*context.returnH+fraction*context.outdoorH;
  // Mix W and h first, then solve temperature from the enthalpy equation.
  // The supply fan is accounted for later; do not add its heat here a second time.
  const initialDryC=(h-2501*mixedHumidity)/(1.006+1.86*mixedHumidity);
  let dryF=fahrenheit(initialDryC), humidity=mixedHumidity;
  const saturated=humidityRatio(initialDryC,100);
  if(saturated!==null&&mixedHumidity>saturated+1e-10){
    // Cold outdoor air mixed with humid return air can form condensate.
    // Solve at saturation on the same moist-air enthalpy line, neglecting
    // condensate enthalpy and assuming the condensed moisture leaves the air.
    let low=initialDryC, high=celsius(Math.max(context.outdoorF,context.returnF));
    for(let i=0;i<32;i++){
      const mid=(low+high)/2;
      const saturation=humidityRatio(mid,100);
      if(saturation===null||enthalpy(mid,saturation)>=h)high=mid;
      else low=mid;
    }
    const saturatedHumidity=humidityRatio(high,100);
    if(saturatedHumidity===null)return null;
    dryF=fahrenheit(high);
    humidity=saturatedHumidity;
  }
  const wetF=wetBulbF(dryF,humidity);
  if (wetF===null) return null;
  return {dryF,wetF,humidityRatio:humidity,condensedHumidityRatio:mixedHumidity-humidity,
    mixingTemperatureRiseF:dryF-fahrenheit(initialDryC),outdoorFraction:fraction,returnDryF:context.returnF,supplyCfm,unmetVentilationCfm};
}
