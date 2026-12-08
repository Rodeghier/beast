/**
 * EQUIPMENT SELECTION AND HOURLY ENERGY. This is the main equipment worksheet.
 * Read fanAdjustedLoads -> autosizePackaged -> simulateEquipment -> CSV exports.
 * SchoolRow supplies thermal demands; PackagedSelection supplies size/count;
 * EquipmentHour supplies delivered/unmet loads, kWh and therms for one hour.
 * null means unavailable, never a substitute for zero. All installed values
 * include unit count; curve evaluators and nominal ratings are per unit.
 * See docs/REPOSITORY_GUIDE.md sections 8 through 12 for a worked trace.
 */

import { hourlyOperation } from "./hourly-operation";
import { equipmentOperationCsv } from "./equipment-operation";
import { parseCsv } from "./csv";
import { schoolCsv, type SchoolAssumptions, type SchoolRow } from "./school";
import type { SolarLocation } from "./solar";
import { CEE497_AHU_RATING, campusBoilerWaterDeltaF, coolingEquipmentName, curveRangeMode, gasHeatingEfficiency, scenarioName, EQUIPMENT_NAMES, validGasEfficiency, validateBackup, type EquipmentScenario, type HeatPumpHeatingLimit } from "./equipment";
import { HEATING_BASIS, heatingModelFor } from "./packaged-heating";
import { CURVE_RANGE_BASIS } from "./curve-evaluation";
import { airContext, mixAir } from "./mixed-air";
import { unitRatingFor, COOLING_POWER_BASIS } from "./unit-ratings";
import { compressorStages, matchesPackagedScenario, minimumModulatingCapacity } from "./precedent-stages";
import { calculateNoncondensingOnOffBoilerHour } from "./boiler-model";
import type { BoilerFuelUnit } from "./boiler-model";
import type { DesignSizing } from "./design-sizing";

export const BTU_PER_KWH=3412.141633;
export const BTU_PER_TON_HOUR=12000;
// Standard water-side approximation: BTU/hr = 500 × GPM × ΔT (°F).
export function waterFlowGpm(loadBtuHr:number|null|undefined,deltaF:number|null|undefined) {
  return finite(loadBtuHr)&&finite(deltaF)&&deltaF>0?loadBtuHr/(500*deltaF):null;
}
export function waterGallons(loadBtuHr:number|null|undefined,deltaF:number|null|undefined) {
  const flow=waterFlowGpm(loadBtuHr,deltaF);
  return flow===null?null:60*flow;
}
const CAMPUS_COIL_BASIS="Total and sensible coil capacity scale linearly from the CEE497 AHU-1 rating using maximum supply CFM calculated from occupied design sensible, latent, heating and ventilation requirements. Latent capacity is the difference between total and sensible capacity. Fan airflow scales with the larger of the heating and cooling design-load fractions, with scheduled ventilation as a floor and calculated supply CFM as a cap. Supply and return/exhaust fan power follow the cubic law using the supply airflow fraction as a control proxy. Supply fan heat enters the supply-air balance. Return/exhaust fan heat is omitted. Cooling is purchased thermal energy in ton-hours. Plant electricity, pumping, coil psychrometrics, reheat and economizer operation are outside this model.";
const CAMPUS_BOILER_CAPACITY_BASIS="AHU-1 hot-water coil rating scaled linearly by maximum supply CFM relative to the rated AHU airflow.";
const CAMPUS_HEAT_PUMP_BASIS="Heating bank sizing uses occupied ASHRAE heating loads after supply fan heat credit, at design mixed-air and outdoor conditions. Among banks of one catalog size, select fewest units then least nominal tonnage. Hourly capacity and power use the standard BEAST heating curves and staging, with catalog fan power and heat removed before accounting for the selected air handler.";
export { CYCLING_DEGRADATION_COEFFICIENT, cyclingRuntimeFraction, stagedPowerFraction, stagedSystemOperation } from "./equipment-staging";
export const EQUIPMENT_MODEL_VERSION="equipment-intellipak-economizer-21.10";
export type { PackagedSelection } from "./packaged-bank";
import { bankRatings, bankCooling, bankHeating, dispatchCooling, dispatchHeating, selectionGroupsLabel, type PackagedGroup, type PackagedSelection } from "./packaged-bank";
import { optimizePackagedBank } from "./packaged-optimizer";
import { COOLING_MODELS, SHARED_COOLING_CAPACITY } from "./packaged-cooling";
import { LARGE_UNIT_BASIS } from "./catalog-sizes";
import { INTELLIPAK_SOURCE } from "./intellipak-performance";
import { ECONOMIZER_BASIS, solveVariableAirside, VARIABLE_AIRSIDE_BASIS } from "./variable-airside";
import { optimizeVariablePackagedBank } from "./variable-sizing";
import { VARIABLE_FAN_BASIS } from "./variable-fan";
import { MHGRH_BASIS } from "./mhgrh";
import { AIRFLOW_COOLING_FIT } from "./airflow-cooling";
// Every row is one hour. electricity fields are kWh for that hour; fanHeat and
// capacity/delivered/unmet fields are BTU/hr. COP and SHR are dimensionless.
export type EquipmentHour={mhgrhAvailableBtuHr:number|null;mhgrhBoundaryEstimate:boolean;returnAirCfm:number|null;actualOutdoorAirCfm:number|null;economizerOutdoorAirCfm:number|null;economizerSensibleCoolingBtuHr:number|null;coilLeavingDryF:number|null;supplyDryF:number|null;supplyHumidityRatio:number|null;dehumidificationActive:boolean;unmetLatentBtuHr:number|null;reheatNeed:number|null;reheatDelivered:number|null;reheatElectricity:number|null;reheatGasTherms:number|null;unmetReheat:number|null;heatingCompressorElectricity:number|null;backupActive:boolean;backupHeatingElectricity:number|null;backupGasTherms:number|null;backupDeliveredHeating:number|null;electricity:number|null;heatingElectricity:number|null;coolingElectricity:number|null;fanElectricity:number|null;fanHeat:number|null;gasTherms:number|null;boilerFuelConsumption:number|null;boilerFuelUnit:BoilerFuelUnit|null;boilerFuelInputBtu:number|null;
  heatPumpCapacityShortfall:number|null;heatPumpCapacityBoundaryEstimate:boolean;
  heatingStage:string|null;heatingOnMinutes:string|null;heatingDerate:string|null;coolingStage:string|null;coolingOnMinutes:string|null;coolingDerate:string|null;fanOnMinutes:number|null;campusReturnFanElectricity?:number|null;
  campusBoilerCoilOutput?:number|null;
  boilerPartLoadRatio:number|null;boilerRuntimeFraction:number|null;
  availableHeating:number|null;availableCooling:number|null;deliveredHeating:number|null;deliveredCooling:number|null;unmetHeating:number|null;unmetCooling:number|null;
  heatingCop:number|null;coolingCop:number|null;coolingOperatingCop:number|null;coolingShr:number|null;coolingOperatingShr:number|null;deliverableCooling:number|null;availableSensibleCooling:number|null;availableLatentCooling:number|null;enteringWetBulbF:number|null;enteringDryBulbF:number|null;outdoorAirFraction:number|null;supplyCfm:number|null;unmetVentilationCfm:number|null;
  heatingBoundaryEstimate:boolean;coolingBoundaryEstimate:boolean;heatingCurveOutdoorF:number|null;heatingCurveDryF:number|null;coolingCurveOutdoorF:number|null;coolingCurveWetF:number|null;coolingCurveDryF:number|null;groupPerformance:string|null;status:string};
export type EquipmentResult={scenario:EquipmentScenario;selection:PackagedSelection|null;sizing:DesignSizing|null;heatingCapacityBtuHr:number|null;backupHeatingCapacityBtuHr:number|null;reheatCapacityBtuHr:number|null;error:string|null;rows:EquipmentHour[];
  campusHeatingGroup?:PackagedGroup|null;
  heatPumpHeatingLimit:HeatPumpHeatingLimit|null;
  campusCooling?:{supplyCfm:number|null;capacityBtuHr:number|null;sensibleCapacityBtuHr:number|null;tonHours:number|null;designFlowGpm:number|null;gallons:number|null;returnFanKwh:number|null};
  campusBoilerWater?:{deltaF:number|null;designFlowGpm:number|null;gallons:number|null;deliveredBtu:number|null};
  summary:{reheatElectricity:number|null;reheatGasTherms:number|null;reheatBtu:number|null;unmetReheatBtu:number|null;unmetReheatHours:number;backupHeatingBtu:number|null;backupHeatingHours:number;electricity:number|null;gasTherms:number|null;boilerFuelConsumption:number|null;boilerFuelUnit:BoilerFuelUnit|null;boilerFuelInputBtu:number|null;heatingElectricity:number|null;coolingElectricity:number|null;fanElectricity:number|null;completeHours:number;fullYear:boolean;
    unmetHeatingBtu:number|null;unmetCoolingBtu:number|null;unmetHeatingHours:number;unmetCoolingHours:number;unknownHeatingHours:number;unknownCoolingHours:number;estimatedHeatingHours:number;estimatedCoolingHours:number;heatingCyclingSharePercent:number|null;coolingCyclingSharePercent:number|null}};
const finite=(v:number|null|undefined):v is number=>typeof v==="number"&&Number.isFinite(v);
const validCooling=(r:SchoolRow)=>finite(r.sensibleCooling)&&finite(r.latentCooling)&&r.sensibleCooling<=0&&r.latentCooling<=0;
const needsCooling=(r:SchoolRow)=>validCooling(r)&&(r.sensibleCooling!<0||r.latentCooling!<0);
/** All zone-unit fans run through scheduled occupied operation, even without a
 * compressor call. Unoccupied heating/cooling calls can also start all fans. */
export const fanRuns=(r:SchoolRow)=>r.occupied||r.ventilationCfm>0||(finite(r.heating)&&r.heating>0)||needsCooling(r);
// Convert stored cooling signs into positive equipment demands, then credit fan
// heat against heating and add it to the signed sensible cooling balance.
export function fanAdjustedLoads(r:SchoolRow,fanHeat:number) {
  const heat=finite(r.heating)?Math.max(0,r.heating-fanHeat):null;
  // The signed balance retains thermostat deadband during fan-only ventilation.
  const sensible=validCooling(r)?Math.max(0,(finite(r.coolBalance)?r.coolBalance:-r.sensibleCooling!)+fanHeat):null;
  return {heat,sensible,latent:validCooling(r)?-r.latentCooling!:null};
}

/** Select a bank of mixed catalog sizes. Only occupied design hours determine size. */
export const autosizePackaged=optimizePackagedBank;

function sizeCampusHeatPump(hours:{need:number;outdoor:number|null;entering:number|null}[],scenario:EquipmentScenario):PackagedGroup|null {
  const candidates=COOLING_MODELS.flatMap(model=>{
    if(!matchesPackagedScenario(model,scenario.efficiency,scenario.stage,"heat-pump"))return [];
    const heatingModel=heatingModelFor(model);
    const rating=unitRatingFor(model);
    if(!heatingModel||!rating)return [];
    const group={model,heatingModel,count:1};
    let count=1;
    for(const {need,outdoor,entering} of hours){
      if(outdoor===null||entering===null)return [];
      const point=bankHeating([group],outdoor,entering,curveRangeMode(scenario));
      if(!point||point.powerKw<=rating.inferred_supply_fan_power_kW)return [];
      const capacity=point.capacity-rating.inferred_supply_fan_heat_Btu_hr;
      if(capacity<=0)return [];
      count=Math.max(count,Math.ceil(need/capacity));
    }
    return [{...group,count}];
  });
  return candidates.sort((a,b)=>a.count-b.count||a.model.nominal_tons-b.model.nominal_tons)[0]??null;
}

// An undefined selection requests sizing; explicit null skips it.
export function simulateEquipment(rows:SchoolRow[],school:SchoolAssumptions,scenario:EquipmentScenario,preparedSelection?:PackagedSelection|null,sizing?:DesignSizing):EquipmentResult {
  return simulateEquipmentModel(rows,school,scenario,preparedSelection,sizing,false);
}

/** Fixed-rating worksheet used for reference calculations without reheat. */
export function simulateFixedAirflowReference(rows:SchoolRow[],school:SchoolAssumptions,scenario:EquipmentScenario,preparedSelection?:PackagedSelection|null,sizing?:DesignSizing):EquipmentResult {
  return simulateEquipmentModel(rows,school,{...scenario,airflowMode:"fixed"},preparedSelection,sizing,true);
}

function simulateEquipmentModel(rows:SchoolRow[],school:SchoolAssumptions,scenario:EquipmentScenario,preparedSelection:PackagedSelection|null|undefined,sizing:DesignSizing|undefined,referenceAirside:boolean):EquipmentResult {
  const campus=scenario.cooling==="campus-chilled-water";
  const heatPump=scenario.heating==="heat-pump";
  const campusHeatPump=campus&&heatPump;
  const rangeMode=curveRangeMode(scenario);
  const variableAirflow=!referenceAirside;
  const airsideOptions={minimumOnMinutes:school.minimumCompressorOnMinutes,airflowMode:scenario.airflowMode};
  // Sizing and annual simulation have separate inputs. Never fall back to the
  // annual peak when design data are unavailable.
  const sizingError=!sizing?"ASHRAE design-day conditions are required to size equipment.":sizing.error||(!sizing.rows.some(r=>r.occupied)?"No occupied design-day loads are available for sizing.":null);
  const designRows=sizingError?[]:sizing!.rows.filter(r=>r.occupied);
  const selection=!campus&&!sizingError?(preparedSelection===undefined?(variableAirflow?optimizeVariablePackagedBank(designRows,school,scenario.efficiency,scenario.heating,rangeMode,scenario.stage,scenario.airflowMode):autosizePackaged(designRows,school,scenario.efficiency,scenario.heating,rangeMode,scenario.stage)):preparedSelection):null;
  const campusWatts=scenario.campusFanWattsPerCfm;
  const sensiblePerCfm=CEE497_AHU_RATING.sensibleBtuHr/CEE497_AHU_RATING.supplyCfm;
  const latentPerCfm=(CEE497_AHU_RATING.totalBtuHr-CEE497_AHU_RATING.sensibleBtuHr)/CEE497_AHU_RATING.supplyCfm;
  const heatingPerCfm=CEE497_AHU_RATING.hotWaterBtuHr/CEE497_AHU_RATING.supplyCfm;
  const netSensiblePerCfm=finite(campusWatts)?sensiblePerCfm-campusWatts*BTU_PER_KWH/1000:0;
  const campusDeltaF=scenario.campusWaterDeltaF;
  const returnFanKw=scenario.campusReturnFanKw??0;
  const coolingLoad=(r:SchoolRow)=>!validCooling(r)?null:-r.sensibleCooling!-r.latentCooling!;
  const peakCooling=Math.max(0,...designRows.map(r=>coolingLoad(r)??0));
  const peakHeating=Math.max(0,...designRows.map(r=>finite(r.heating)?r.heating:0));
  const campusError=!campus?null:!finite(campusWatts)||campusWatts<=0?"Enter positive design supply fan watts per CFM."
    :netSensiblePerCfm<=0?"Design supply fan heat must be lower than the rated sensible coil output per CFM."
    :!finite(campusDeltaF)||campusDeltaF<=0?"Enter a positive chilled-water temperature rise in °F."
    :!finite(returnFanKw)||returnFanKw<0?"Enter a nonnegative return/exhaust fan power."
    :designRows.some(r=>coolingLoad(r)===null||!finite(r.heating)||!finite(r.ventilationCfm)||r.ventilationCfm<0)?"Campus airflow sizing requires complete occupied design loads and ventilation.":null;
  // Use full-speed supply fan heat for conservative design sensible sizing.
  // Heating airflow uses the AHU-1 hot-water output per design CFM as a proxy.
  const campusCfm=campus&&!sizingError&&!campusError
    ?Math.ceil(Math.max(peakHeating/heatingPerCfm,...designRows.map(r=>Math.max(
      r.ventilationCfm,
      (finite(r.coolBalance)?r.coolBalance:-r.sensibleCooling!)/netSensiblePerCfm,
      -r.latentCooling!/latentPerCfm,
    )))):null;
  const loadFraction=(load:number,peak:number)=>load<=0?0:peak>0?load/peak:1;
  function campusFan(r:SchoolRow) {
    const cooling=coolingLoad(r);
    if(!campus||sizingError||campusError||!finite(campusCfm)||!finite(campusWatts)||cooling===null||!finite(r.heating))return null;
    const fraction=campusCfm===0?0:Math.min(1,Math.max(loadFraction(cooling,peakCooling),loadFraction(r.heating,peakHeating),r.ventilationCfm/campusCfm));
    const kw=campusCfm*campusWatts/1000*fraction**3;
    return {cfm:campusCfm*fraction,kw,returnKw:returnFanKw*fraction**3,heat:kw*BTU_PER_KWH};
  }
  const campusDesign=campus?designRows.map(r=>{
    const fan=campusFan(r);
    return fan?fanAdjustedLoads(r,fan.heat):null;
  }):[];
  const coilScale=campusDesign.length&&campusDesign.every(r=>r!==null)&&finite(campusCfm)
    ?campusCfm/CEE497_AHU_RATING.supplyCfm:null;
  const campusCapacity=coilScale===null?null:coilScale*CEE497_AHU_RATING.totalBtuHr;
  const campusSensibleCapacity=coilScale===null?null:coilScale*CEE497_AHU_RATING.sensibleBtuHr;
  const campusBoiler=scenario.heating==="gas"&&campus;
  const boilerDeltaF=campusBoiler?campusBoilerWaterDeltaF(scenario):null;
  const campusHeatingGroup=campusHeatPump&&campusCapacity!==null
    ?sizeCampusHeatPump(designRows.flatMap((row,i)=>{
      const need=campusDesign[i]?.heat??0;
      if(need<=0)return [];
      const fan=campusFan(row);
      const entering=fan?mixAir(airContext(row,school),fan.cfm):null;
      return [{need,outdoor:row.temperatureF,entering:entering?.dryF??null}];
    }),scenario):null;
  const heatingGroups=campusHeatingGroup?[campusHeatingGroup]:selection?.groups;
  const heatingRating=campusHeatPump&&heatingGroups?bankRatings(heatingGroups):null;
  const rating=selection?bankRatings(selection.groups):null;
  const ratedFanHeat=rating?.fanHeat??null;
  const ratedFanKw=rating?.fanKw??null;
  // Gas and resistance heater capacity is the largest design-day demand after fan heat.
  const designAir=variableAirflow&&selection?designRows.map(r=>solveVariableAirside(selection.groups,r,school,rangeMode,fanRuns(r),{...airsideOptions,minimumOnMinutes:0})):[];
  const peakHeat=campus?campusCapacity===null?null:Math.max(...campusDesign.map(r=>r?.heat??0)):designRows.some(r=>finite(r.heating))?Math.max(0,...designRows.map((r,i)=>finite(r.heating)?Math.max(0,r.heating-(variableAirflow?designAir[i]?.fanHeat??0:ratedFanHeat??0)):0)):null;
  const reheatCapacityBtuHr=variableAirflow&&selection?Math.max(0,...designAir.map((p,i)=>p?p.reheatNeed+(heatPump&&p.delivered>0&&!(finite(designRows[i].temperatureF)&&finite(scenario.backupSwitchoverF)&&designRows[i].temperatureF!<=scenario.backupSwitchoverF)?p.primaryHeatNeed:0):0)):null;
  const backupError=heatPump?validateBackup(scenario):null;
  const gasEfficiencyPercent=gasHeatingEfficiency(scenario);
  const heatingCapacityBtuHr=campusHeatingGroup
    ?campusHeatingGroup.count*campusHeatingGroup.heatingModel.reference_capacity_Btu_hr
    :heatPump?selection?.referenceHeatingBtuHr??null:campusBoiler
    ?coilScale===null?null:coilScale*CEE497_AHU_RATING.hotWaterBtuHr:peakHeat;
  const configurationError=scenario.heating==="gas"&&!validGasEfficiency(gasEfficiencyPercent)
    ?"Enter natural-gas heating efficiency above 0% and at or below 100%."
    :campusBoiler&&(!finite(boilerDeltaF)||boilerDeltaF<=0)?"Enter a positive boiler hot-water temperature difference in °F."
    :campusHeatPump&&campusCapacity!==null&&!campusHeatingGroup?"No heat-pump bank could be sized at the occupied heating design conditions.":!campus&&selection===null?"No feasible cooling equipment bank was found for the selected compressor control and design loads.":null;
  const error=sizingError||campusError||backupError||configurationError;
  let heatingCyclingCallHours=0,heatingBelowMinimumHours=0,coolingCyclingCallHours=0,coolingBelowMinimumHours=0;
  // Hourly worksheet starts here. issues collects text explaining assumptions or
  // unavailable dependent values; it is exported with the numeric results.
  const annualAirsideOptions={...airsideOptions,economizer:true};
  const output=rows.map((r):EquipmentHour=>{
    const issues:string[]=[];
    let heatingOperation:ReturnType<typeof hourlyOperation>|null=null,coolingOperation:ReturnType<typeof hourlyOperation>|null=null;
    let groupPerformance:string|null=null;
    let heatingGroupPerformance:unknown=null;
    let campusBoilerCoilOutput:number|null=null;
    const runs=fanRuns(r);
    const airside=variableAirflow&&selection?solveVariableAirside(selection.groups,r,school,rangeMode,runs,annualAirsideOptions):null;
    const campusAir=campusFan(r);
    const fanElectricity:number|null=campus?campusAir?.kw??null:variableAirflow?airside?.fanKw??null:runs?ratedFanKw:0,fanHeat:number|null=campus?campusAir?.heat??null:variableAirflow?airside?.fanHeat??null:runs?ratedFanHeat:0;
    const supplyCfm=campus?campusAir?.cfm??null:variableAirflow?airside?.cfm??null:selection?.supplyCfm??null;
    const air=supplyCfm!==null?airContext(r,school):null;
    const mixed=supplyCfm!==null?mixAir(air&&airside?{...air,ventilationCfm:airside.outdoorCfm}:air,supplyCfm):null;
    const unmetVentilationCfm=campusAir?Math.max(0,r.ventilationCfm-campusAir.cfm):variableAirflow?airside?.unmetVentilationCfm??null:selection&&finite(r.ventilationCfm)?Math.max(0,r.ventilationCfm-selection.supplyCfm):null;
    if(unmetVentilationCfm!==null&&unmetVentilationCfm>0)issues.push("Requested ventilation exceeds installed supply airflow. Mixed air is capped at 100% outdoor air; building thermal loads retain the requested ventilation. Equipment is not resized for airflow.");
    const hpLockedOut=heatPump&&finite(scenario.backupSwitchoverF)&&finite(r.temperatureF)&&r.temperatureF<=scenario.backupSwitchoverF;
    let backupHeatingElectricity:number|null=0,backupGasTherms:number|null=0,backupDeliveredHeating:number|null=0;
    const adjusted=fanHeat===null?null:fanAdjustedLoads(r,fanHeat);
    const coolingReheatReplacesHp=heatPump&&!hpLockedOut&&!!airside&&airside.delivered>0&&airside.primaryHeatNeed>0;
    const hpPoint=heatPump&&finite(r.heating)&&r.heating>0&&heatingGroups&&mixed&&finite(r.temperatureF)?bankHeating(heatingGroups,r.temperatureF,mixed.dryF,rangeMode):null;
    const hp=hpLockedOut||coolingReheatReplacesHp?null:hpPoint;
    // Diagnose the full-load limit at the hour's conditions, independent of
    // compressor lockout, minimum runtime and simultaneous cooling.
    const hpOperation=hpPoint&&finite(adjusted?.heat)
      ?dispatchHeating(hpPoint,adjusted.heat,hp?school.minimumCompressorOnMinutes:0):null;
    const heatPumpCapacityShortfall=adjusted?.heat===0&&heatPump&&finite(r.heating)&&r.heating>0?0:hpOperation?.capacityShortfall??null;
    const usesElectricHeat=heatPump||scenario.heating==="resistance";
    let availableHeating:number|null=null,deliveredHeating:number|null=null,unmetHeating:number|null=null,heatingElectricity:number|null=null,gasTherms:number|null=usesElectricHeat?0:null,boilerFuelConsumption:number|null=usesElectricHeat?0:null,boilerFuelUnit:BoilerFuelUnit|null=scenario.heating==="gas"||heatPump&&scenario.backupHeating==="gas"?"therms":null,boilerFuelInputBtu:number|null=usesElectricHeat?0:null,heatingCop:number|null=null,boilerPartLoadRatio:number|null=null,boilerRuntimeFraction:number|null=null;
    if(heatPump&&backupError){
      backupHeatingElectricity=null;backupGasTherms=null;backupDeliveredHeating=null;
      gasTherms=null;boilerFuelConsumption=null;boilerFuelInputBtu=null;
      issues.push(backupError);
    }else if(!finite(r.heating)){
      issues.push("Missing building heating load.");
      if(heatPump){backupHeatingElectricity=null;backupGasTherms=null;backupDeliveredHeating=null;gasTherms=null;boilerFuelConsumption=null;boilerFuelInputBtu=null;}
    }else if(hpLockedOut||coolingReheatReplacesHp){
      if(fanHeat!==null){
        heatingElectricity=0;deliveredHeating=Math.min(r.heating,fanHeat);unmetHeating=Math.max(0,r.heating-deliveredHeating);
      }
      if(coolingReheatReplacesHp)
        issues.push("Heat-pump compressors are cooling for dehumidification. Available MHGRH recovery can also serve the remaining heating demand.");
    }else if(heatPump){
      if(hp){
        const fanRating=campus?heatingRating:variableAirflow?rating:null;
        availableHeating=fanRating&&fanHeat!==null?hp.capacity-fanRating.fanHeat+fanHeat:hp.capacity;
        const power=fanRating&&fanElectricity!==null?hp.powerKw-fanRating.fanKw+fanElectricity:hp.powerKw;
        heatingCop=power>0?availableHeating/(BTU_PER_KWH*power):null;
      }
      if(r.heating===0) {heatingElectricity=0;deliveredHeating=0;unmetHeating=0;}
      else if(!hp&&fanHeat!==null){
        heatingElectricity=0;deliveredHeating=Math.min(r.heating,fanHeat);unmetHeating=Math.max(0,r.heating-deliveredHeating);
        issues.push("Heat-pump heating is off because the operating point is unavailable.");
      }else if(hp&&hpOperation){
        // Each size keeps its own coil capacity, power and compressor stages.
        const operation=hpOperation;
        if(operation.details.some(d=>d.minimumRuntimeLockout))issues.push(`Heating compressors held off when calculated ON-time is below ${school.minimumCompressorOnMinutes} minutes per hour.`);
        if(operation.delivered>0){heatingCyclingCallHours++;if(operation.belowMinimumStage)heatingBelowMinimumHours++;}
        heatingElectricity=operation.electricity;
        if(heatingElectricity!==null)heatingOperation=hourlyOperation(operation.details);
        if(heatingElectricity===null)issues.push("Inferred supply-fan input exceeds catalog heating power; heating electricity unavailable.");
        deliveredHeating=Math.min(r.heating,operation.delivered+fanHeat!);unmetHeating=Math.max(0,r.heating-deliveredHeating);
        heatingGroupPerformance=operation.details;groupPerformance=JSON.stringify({heating:operation.details});
        issues.push(campus?CAMPUS_HEAT_PUMP_BASIS:HEATING_BASIS);
        if(heatingGroups?.some(g=>minimumModulatingCapacity(g.model,"heating")===null&&compressorStages(g.model.efficiency,g.model.nominal_tons).length>1))issues.push("Multi-stage heating input is estimated proportional to catalog stage capacity; cycling degradation applies below minimum stage.");
        if(hp.boundaryEstimate)issues.push("Heating uses estimated performance at the nearest supplied temperature boundary.");
      }else issues.push("Heating electricity requires the selected unit's separate supply-fan estimate.");
    }else if(adjusted&&finite(adjusted.heat)){
      availableHeating=heatingCapacityBtuHr;
      // For gas/resistance, cap heater delivery at its selected output. Gas efficiency
      // converts delivered heater heat to therms; resistance converts it directly to kWh.
      const heaterOutput=Math.min(adjusted.heat,heatingCapacityBtuHr??0);
      if(campusBoiler)campusBoilerCoilOutput=heaterOutput;
      deliveredHeating=Math.min(r.heating,heaterOutput+fanHeat!);unmetHeating=Math.max(0,r.heating-deliveredHeating);
      if(scenario.heating==="resistance"){heatingElectricity=heaterOutput/BTU_PER_KWH;heatingCop=r.heating>0?1:null;}
      else {
        heatingElectricity=0;
        const boiler=calculateNoncondensingOnOffBoilerHour(adjusted.heat,heatingCapacityBtuHr,gasEfficiencyPercent);
        boilerPartLoadRatio=boiler.partLoadRatio;boilerRuntimeFraction=boiler.runtimeFraction;gasTherms=boiler.gasTherms;boilerFuelConsumption=boiler.fuelConsumption;boilerFuelUnit=boiler.fuelUnit;boilerFuelInputBtu=boiler.fuelInputBtu;
        if(boiler.runtimeFraction!==null&&boiler.runtimeFraction>0){heatingCyclingCallHours++;if(boiler.runtimeFraction<1-1e-9)heatingBelowMinimumHours++;}
        issues.push("Natural-gas heat uses a constant hourly efficiency and on/off runtime based on delivered heat and design capacity.");
      }
    }else issues.push("Heating energy requires the selected cooling unit's supply-fan data.");
    let availableCooling:number|null=null,deliveredCooling:number|null=null,unmetCooling:number|null=null,coolingShr:number|null=null,coolingOperatingShr:number|null=null,deliverableCooling:number|null=null,availableSensibleCooling:number|null=null,availableLatentCooling:number|null=null,coolingElectricity:number|null=null,coolingCop:number|null=null,coolingOperatingCop:number|null=null;
    const coolingCall=adjusted&&(adjusted.sensible!>0||adjusted.latent!>0);
    const cold=!variableAirflow&&coolingCall&&mixed&&selection&&finite(r.temperatureF)?bankCooling(selection.groups,r.temperatureF,mixed.wetF,mixed.dryF,rangeMode):null;
    let campusUnmetLatent:number|null=null;
    if(campus){
      if(campusCapacity!==null&&campusSensibleCapacity!==null&&finite(adjusted?.sensible)&&finite(adjusted?.latent)){
        const demand=adjusted.sensible+adjusted.latent;
        availableCooling=campusCapacity;
        const sensibleDelivered=Math.min(adjusted.sensible,campusSensibleCapacity);
        const latentDelivered=Math.min(adjusted.latent,campusCapacity-campusSensibleCapacity);
        deliveredCooling=sensibleDelivered+latentDelivered;
        unmetCooling=demand-deliveredCooling;
        coolingOperatingShr=deliveredCooling>0?sensibleDelivered/deliveredCooling:null;
        campusUnmetLatent=adjusted.latent-latentDelivered;
        coolingElectricity=0;
        issues.push(CAMPUS_COIL_BASIS);
      }
    }else if(variableAirflow){
      if(airside&&rating){
        availableCooling=airside.capacity;deliveredCooling=airside.delivered;unmetCooling=airside.unmet;
        coolingElectricity=airside.electricity;coolingShr=airside.sourceShr;coolingOperatingShr=airside.delivered>0?airside.deliveredSensible/airside.delivered:null;
        deliverableCooling=airside.deliverableCapacity;availableSensibleCooling=airside.availableSensible;availableLatentCooling=airside.availableLatent;
        if(airside.economizerCfm>0)issues.push("Airside economizer supplied additional outdoor air for cooling.");
        coolingOperation=hourlyOperation(airside.details);
        groupPerformance=JSON.stringify({heating:heatingGroupPerformance,cooling:airside.details});
        if(airside.details.some(d=>d.minimumRuntimeLockout))issues.push(`Cooling compressors held off when calculated ON-time is below ${school.minimumCompressorOnMinutes} minutes per hour; suppressed sensible/latent load is reported unmet.`);
        if(airside.delivered>0){coolingCyclingCallHours++;if(airside.belowMinimumStage)coolingBelowMinimumHours++;}
        coolingCop=availableCooling>0?Math.max(0,availableCooling-fanHeat!)/(BTU_PER_KWH*(rating.coolingNonfanKw+fanElectricity!)):null;
        coolingOperatingCop=coolingElectricity+fanElectricity!>0?Math.max(0,deliveredCooling-fanHeat!)/(BTU_PER_KWH*(coolingElectricity+fanElectricity!)):null;
        issues.push(VARIABLE_AIRSIDE_BASIS);
        if(airside.boundaryEstimate)issues.push("Cooling temperatures use bounded source estimates; airflow remains inside the recovered catalog range.");
      }else issues.push("Variable-airflow cooling requires valid weather, heat/moisture loads and supported airflow performance.");
    }
    else if(!validCooling(r))issues.push("Missing building cooling load.");
    else {
      if(cold&&selection){availableCooling=cold.capacity;coolingShr=cold.shr;}
      if(adjusted&&adjusted.sensible===0&&adjusted.latent===0){coolingElectricity=0;deliveredCooling=0;unmetCooling=0;}
      else if(!rating||!adjusted)issues.push("Nominal cooling power or supply-fan rating is unavailable for the selected unit; dependent cooling results unavailable.");
      else if(!cold||!selection)issues.push("Cooling operating point is outside the supplied data or mixed-air inputs are unavailable.");
      else{
        const sensible=adjusted.sensible!,latent=adjusted.latent!;
        const operation=dispatchCooling(cold,sensible,latent,school.minimumCompressorOnMinutes);
        if(operation.details.some(d=>d.minimumRuntimeLockout))issues.push(`Cooling compressors held off when calculated ON-time is below ${school.minimumCompressorOnMinutes} minutes per hour; suppressed sensible/latent load is reported unmet.`);
        if(operation.delivered>0){coolingCyclingCallHours++;if(operation.belowMinimumStage)coolingBelowMinimumHours++;}
        deliveredCooling=operation.delivered;unmetCooling=operation.unmet;coolingElectricity=operation.electricity;
        coolingOperation=hourlyOperation(operation.details);
        groupPerformance=JSON.stringify({heating:heatingGroupPerformance,cooling:operation.details});
        if(selection.groups.some(g=>minimumModulatingCapacity(g.model,"cooling")===null&&compressorStages(g.model.efficiency,g.model.nominal_tons).length>1))issues.push("Multi-stage cooling input is estimated proportional to catalog stage capacity; cycling degradation applies below minimum stage.");
        coolingCop=Math.max(0,availableCooling!-ratedFanHeat!)/(BTU_PER_KWH*rating.coolingSystemKw);
        const modeElectricity=coolingElectricity+fanElectricity!;
        coolingOperatingCop=modeElectricity>0?Math.max(0,deliveredCooling-fanHeat!)/(BTU_PER_KWH*modeElectricity):null;
        issues.push(COOLING_POWER_BASIS);
        if(cold.boundaryEstimate)issues.push("Cooling uses estimated performance at the nearest supplied temperature boundary.");
      }
    }
    const heatingCompressorElectricity=heatPump?heatingElectricity:0;
    let recoveredBuildingHeat=0;
    let reheatNeed:number|null=0,reheatDelivered:number|null=0,reheatElectricity:number|null=0,reheatGasTherms:number|null=0,unmetReheat:number|null=0,supplyDryF:number|null=null;
    if(variableAirflow&&!campus){
      if(airside){
        const recoveryDemand=airside.reheatNeed+(coolingReheatReplacesHp?airside.primaryHeatNeed:0);
        const recoverable=airside.details.reduce((s,d)=>s+Math.min(d.recoveryCapacity,d.reheatNeed+(coolingReheatReplacesHp?d.primaryHeatNeed:0)),0);
        reheatDelivered=Math.min(recoveryDemand,recoverable);
        // Residual building heating demand goes to backup after recovered heat.
        // Keep any remaining dehumidification reheat demand in the reheat balance.
        recoveredBuildingHeat=coolingReheatReplacesHp?Math.max(0,reheatDelivered-airside.reheatNeed):0;
        reheatNeed=airside.reheatNeed+recoveredBuildingHeat;
        unmetReheat=Math.max(0,reheatNeed-reheatDelivered);
        issues.push(MHGRH_BASIS);
        if(airside.details.some(d=>d.recovery?.boundaryEstimate))issues.push("MHGRH uses bounded temperature estimates outside its supplied table range.");
        if(airside.details.some(d=>d.delivered>0&&!d.recovery))issues.push("MHGRH performance unavailable at this operating point; no recovered reheat is credited.");
        if(coolingReheatReplacesHp&&finite(r.heating)&&fanHeat!==null){
          deliveredHeating=Math.min(r.heating,fanHeat+recoveredBuildingHeat);unmetHeating=Math.max(0,r.heating-deliveredHeating);
        }
        if(unmetReheat>1)issues.push("MHGRH recovery cannot meet reheat demand; residual overcooling is reported separately.");
      }else {reheatNeed=null;reheatDelivered=null;reheatElectricity=null;reheatGasTherms=null;unmetReheat=null;}
    }
    if(heatPump&&!backupError&&finite(r.heating)&&r.heating>0){
      if(unmetHeating===null||sizingError){
        backupHeatingElectricity=null;backupGasTherms=null;backupDeliveredHeating=null;gasTherms=null;boilerFuelConsumption=null;boilerFuelInputBtu=null;
        issues.push("Backup heating requires known loads, supply-fan heat and design sizing.");
      }else if(unmetHeating>1e-7){
        // Size the modeled backup bank to this duty if it exceeds the design
        // allowance; no fixed backup nameplate limit is entered by the user.
        backupDeliveredHeating=unmetHeating;
        backupHeatingElectricity=scenario.backupHeating==="resistance"?unmetHeating/BTU_PER_KWH:0;
        backupGasTherms=scenario.backupHeating==="gas"?unmetHeating/(100000*scenario.backupGasEfficiencyPercent!/100):0;
        if(heatingElectricity!==null)heatingElectricity+=backupHeatingElectricity;
        gasTherms=backupGasTherms;boilerFuelConsumption=backupGasTherms;boilerFuelInputBtu=backupGasTherms*100000;
        deliveredHeating=r.heating;unmetHeating=0;
        if(hpLockedOut||!hp)heatingCop=scenario.backupHeating==="resistance"?1:null;
        issues.push(hpLockedOut?"Backup heat serves the heating load at or below the compressor switchover.":"Backup heat serves the remaining hourly heating load.");
      }else if(unmetHeating>0){
        // A roundoff residual should not trigger fuel consumption for the hour.
        deliveredHeating=r.heating;unmetHeating=0;
      }
    }
    const backupActive=(backupDeliveredHeating??0)>0;
    if(airside&&airside.cfm>0&&airside.beforeReheatF!==null&&deliveredHeating!==null&&fanHeat!==null&&reheatDelivered!==null){
      const heaterOutput=Math.max(0,deliveredHeating-fanHeat-recoveredBuildingHeat);
      supplyDryF=airside.beforeReheatF+(heaterOutput+reheatDelivered)/(1.08*airside.cfm);
    }
    if(runs&&rating)issues.push(variableAirflow?VARIABLE_FAN_BASIS:COOLING_POWER_BASIS);
    if(error)issues.push(error);
    // If any required electrical component is unknown, total electricity stays null.
    // Do not replace these nulls with zero to force a complete annual result.
    const electricity=heatingElectricity!==null&&coolingElectricity!==null&&fanElectricity!==null?heatingElectricity+coolingElectricity+fanElectricity+(campusAir?.returnKw??0):null;
    const idle={stage:"Off",onMinutes:"0.0",derate:"1.0000"};
    if(!error){
      if(heatingCompressorElectricity===0&&heatPump)heatingOperation=idle;
      if(!campus&&coolingElectricity===0)coolingOperation=idle;
      if(scenario.heating==="gas"&&boilerRuntimeFraction!==null)heatingOperation={stage:boilerRuntimeFraction>0?"Full firing":"Off",onMinutes:(60*boilerRuntimeFraction).toFixed(1),derate:"1.0000"};
    }else {heatingOperation=null;coolingOperation=null;}
    return {campusBoilerCoilOutput,campusReturnFanElectricity:campusAir?.returnKw??null,mhgrhAvailableBtuHr:variableAirflow?airside?.details.reduce((s,d)=>s+d.recoveryCapacity,0)??null:0,mhgrhBoundaryEstimate:!!airside?.details.some(d=>d.recovery?.boundaryEstimate),returnAirCfm:campusAir?Math.max(0,campusAir.cfm-r.ventilationCfm):variableAirflow?airside?.returnCfm??null:selection?Math.max(0,selection.supplyCfm-r.ventilationCfm):null,
      actualOutdoorAirCfm:campusAir?Math.min(r.ventilationCfm,campusAir.cfm):variableAirflow?airside?.outdoorCfm??null:selection?Math.min(r.ventilationCfm,selection.supplyCfm):null,
      economizerOutdoorAirCfm:variableAirflow?airside?.economizerCfm??null:null,
      economizerSensibleCoolingBtuHr:variableAirflow?airside?.economizerSensibleCooling??null:null,
      coilLeavingDryF:airside?.coilLeavingF??null,supplyDryF,supplyHumidityRatio:airside?.supplyHumidityRatio??null,
      dehumidificationActive:campus?finite(campusUnmetLatent)&&finite(adjusted?.latent)&&adjusted.latent>campusUnmetLatent:airside?.dehumidifying??false,unmetLatentBtuHr:campus?campusUnmetLatent:variableAirflow?airside?.unmetLatent??null:0,
      reheatNeed,reheatDelivered,reheatElectricity,reheatGasTherms,unmetReheat,heatingCompressorElectricity,
      heatPumpCapacityShortfall,heatPumpCapacityBoundaryEstimate:heatPumpCapacityShortfall!==null&&(hpPoint?.boundaryEstimate??false),
      backupActive,backupHeatingElectricity,backupGasTherms,backupDeliveredHeating,heatingStage:heatingOperation?.stage??null,heatingOnMinutes:heatingOperation?.onMinutes??null,heatingDerate:heatingOperation?.derate??null,
      coolingStage:coolingOperation?.stage??null,coolingOnMinutes:coolingOperation?.onMinutes??null,coolingDerate:coolingOperation?.derate??null,fanOnMinutes:fanElectricity===null?null:campus?fanElectricity>0?60:0:runs&&ratedFanKw!==0?60:0,
      electricity,heatingElectricity,coolingElectricity,fanElectricity,fanHeat,gasTherms,boilerFuelConsumption,boilerFuelUnit,boilerFuelInputBtu,boilerPartLoadRatio,boilerRuntimeFraction,availableHeating,availableCooling,deliveredHeating,deliveredCooling,unmetHeating,unmetCooling,heatingCop,coolingCop,coolingOperatingCop,coolingShr,coolingOperatingShr,deliverableCooling,availableSensibleCooling,availableLatentCooling,
      enteringWetBulbF:mixed?.wetF??null,enteringDryBulbF:mixed?.dryF??null,outdoorAirFraction:mixed?.outdoorFraction??null,supplyCfm,unmetVentilationCfm,
      heatingBoundaryEstimate:hp?.boundaryEstimate??false,coolingBoundaryEstimate:variableAirflow?airside?.boundaryEstimate??false:cold?.boundaryEstimate??false,heatingCurveOutdoorF:hp?.curveOutdoorF??null,heatingCurveDryF:hp?.curveDryF??null,
      coolingCurveOutdoorF:variableAirflow?airside?.curveOutdoorF??null:cold?.curveOutdoorF??null,coolingCurveWetF:variableAirflow?airside?.curveWetF??null:cold?.curveWetF??null,coolingCurveDryF:variableAirflow?airside?.curveDryF??null:cold?.curveDryF??null,groupPerformance,status:issues.join(" ")||"Calculated from selected heating/cooling equipment and supply-fan balance."};
  });
  const backupHeatingCapacityBtuHr=heatPump
    ?output.reduce<number|null>((peak,row)=>finite(row.backupDeliveredHeating)&&row.backupDeliveredHeating>0
      ?Math.max(peak??0,row.backupDeliveredHeating):peak,peakHeat):null;
  const heatPumpHeatingLimit:EquipmentResult["heatPumpHeatingLimit"]=heatPump?{outdoorF:null,boundaryEstimate:false,evaluatedHours:0,unknownHours:0}:null;
  output.forEach((row,i)=>{
    if(backupHeatingCapacityBtuHr!==null&&row.backupActive&&row.availableHeating===null)row.availableHeating=backupHeatingCapacityBtuHr;
    const {heating,temperatureF:outdoorF}=rows[i];
    if(!heatPumpHeatingLimit||!finite(heating)||heating<=0)return;
    if(row.heatPumpCapacityShortfall===null||!finite(outdoorF)){
      heatPumpHeatingLimit.unknownHours++;
      return;
    }
    heatPumpHeatingLimit.evaluatedHours++;
    if(row.heatPumpCapacityShortfall>1&&(heatPumpHeatingLimit.outdoorF===null||outdoorF>heatPumpHeatingLimit.outdoorF||
      outdoorF===heatPumpHeatingLimit.outdoorF&&!row.heatPumpCapacityBoundaryEstimate)){
      heatPumpHeatingLimit.outdoorF=outdoorF;
      heatPumpHeatingLimit.boundaryEstimate=row.heatPumpCapacityBoundaryEstimate;
    }
  });
  // Available-hour component sums can have different coverage. Annual totals are
  // allowed only when all required energy records and the calendar are complete.
  const completeHours=output.filter(r=>finite(r.electricity)&&finite(r.gasTherms)&&finite(r.boilerFuelConsumption)&&finite(r.boilerFuelInputBtu)).length;
  const sum=(key:"electricity"|"gasTherms"|"boilerFuelConsumption"|"boilerFuelInputBtu"|"heatingElectricity"|"coolingElectricity"|"fanElectricity"|"unmetHeating"|"unmetCooling"|"reheatElectricity"|"reheatGasTherms"|"reheatDelivered"|"unmetReheat"|"backupDeliveredHeating"|"deliveredCooling"|"campusBoilerCoilOutput")=>output.some(r=>finite(r[key]))?output.reduce((s,r)=>s+(r[key]??0),0):null;
  const purchasedCooling=campus?sum("deliveredCooling"):null;
  const campusCooling=campus?{
    supplyCfm:campusCfm,
    capacityBtuHr:campusCapacity,
    sensibleCapacityBtuHr:campusSensibleCapacity,
    tonHours:purchasedCooling===null?null:purchasedCooling/BTU_PER_TON_HOUR,
    designFlowGpm:waterFlowGpm(campusCapacity,campusDeltaF),
    // Each row represents one hour at the same entered water-side ΔT.
    gallons:waterGallons(purchasedCooling,campusDeltaF),
    returnFanKwh:output.some(r=>finite(r.campusReturnFanElectricity))?output.reduce((total,r)=>total+(r.campusReturnFanElectricity??0),0):null,
  }:undefined;
  const boilerHeat=campusBoiler?sum("campusBoilerCoilOutput"):null;
  const campusBoilerWater=campusBoiler?{deltaF:boilerDeltaF,designFlowGpm:waterFlowGpm(heatingCapacityBtuHr,boilerDeltaF),gallons:waterGallons(boilerHeat,boilerDeltaF),deliveredBtu:boilerHeat}:undefined;
  return {scenario,selection,campusHeatingGroup,campusCooling,campusBoilerWater,sizing:sizing??null,heatingCapacityBtuHr,backupHeatingCapacityBtuHr,heatPumpHeatingLimit,reheatCapacityBtuHr,error,rows:output,summary:{reheatElectricity:sum("reheatElectricity"),reheatGasTherms:sum("reheatGasTherms"),reheatBtu:sum("reheatDelivered"),unmetReheatBtu:sum("unmetReheat"),unmetReheatHours:output.filter(r=>(r.unmetReheat??0)>1).length,backupHeatingBtu:heatPump?sum("backupDeliveredHeating"):null,backupHeatingHours:output.filter(r=>r.backupActive).length,electricity:sum("electricity"),gasTherms:sum("gasTherms"),boilerFuelConsumption:sum("boilerFuelConsumption"),boilerFuelUnit:output.find(r=>r.boilerFuelUnit)?.boilerFuelUnit??null,boilerFuelInputBtu:sum("boilerFuelInputBtu"),heatingElectricity:sum("heatingElectricity"),coolingElectricity:sum("coolingElectricity"),fanElectricity:sum("fanElectricity"),completeHours,fullYear:!error&&completeHours===8760&&completeCalendar(rows),unmetHeatingBtu:sum("unmetHeating"),unmetCoolingBtu:sum("unmetCooling"),unmetHeatingHours:output.filter(r=>(r.unmetHeating??0)>1).length,unmetCoolingHours:output.filter(r=>(r.unmetCooling??0)>1).length,unknownHeatingHours:output.filter(r=>r.unmetHeating===null).length,unknownCoolingHours:output.filter(r=>r.unmetCooling===null).length,estimatedHeatingHours:output.filter(r=>r.heatingBoundaryEstimate).length,estimatedCoolingHours:output.filter(r=>r.coolingBoundaryEstimate).length,heatingCyclingSharePercent:heatingCyclingCallHours?100*heatingBelowMinimumHours/heatingCyclingCallHours:null,coolingCyclingSharePercent:coolingCyclingCallHours?100*coolingBelowMinimumHours/coolingCyclingCallHours:null}};
}
// Require 8760 unique hourly timestamps in one year, with no February 29.
// A matching record count alone would not catch duplicate or invalid timestamps.
export function completeCalendar(rows:SchoolRow[]):boolean {
  return rows.length===8760&&new Set(rows.map(r=>`${r.year}-${r.month}-${r.day}-${r.hour}`)).size===8760&&rows.every(r=>{
    const d=new Date(Date.UTC(r.year,r.month-1,r.day,r.hour));return r.year===rows[0].year&&r.minute===0&&Number.isInteger(r.hour)&&r.hour>=0&&r.hour<24&&d.getUTCMonth()===r.month-1&&d.getUTCDate()===r.day&&!(r.month===2&&r.day===29);
  });
}
const line=(values:unknown[])=>values.map(v=>v==null?"":`"${String(v).replaceAll('"','""')}"`).join(",");
export function equipmentCsvMetadata(school:SchoolAssumptions,result:EquipmentResult):Record<string,string|number|boolean|null|undefined> {
  if(result.campusCooling)return {
    ...result.sizing?.metadata,
    Scenario:scenarioName(result.scenario),
    Heating_equipment:result.scenario.heating==="heat-pump"?"Heat Pump":EQUIPMENT_NAMES[result.scenario.heating],
    Cooling_equipment:coolingEquipmentName(result.scenario),
    Airflow_mode:"variable",
    Campus_coil_basis:CAMPUS_COIL_BASIS,
    Campus_supply_CFM:result.campusCooling.supplyCfm,
    Campus_fan_W_per_CFM:result.scenario.campusFanWattsPerCfm,
    Campus_return_exhaust_fan_design_kW:result.scenario.campusReturnFanKw??0,
    Campus_return_exhaust_fan_kWh_available_hours:result.campusCooling.returnFanKwh,
    Campus_water_delta_T_F:result.scenario.campusWaterDeltaF,
    Campus_design_water_flow_GPM:result.campusCooling.designFlowGpm,
    Campus_water_flow_basis:"Delivered coil load (BTU/hr) divided by 500 times the entered return-minus-supply water temperature difference (°F).",
    Campus_coil_capacity_BTU_hr:result.campusCooling.capacityBtuHr,
    Campus_coil_sensible_capacity_BTU_hr:result.campusCooling.sensibleCapacityBtuHr,
    Campus_chilled_water_ton_hours_available_hours:result.campusCooling.tonHours,
    Campus_chilled_water_gallons_circulated_available_hours:result.campusCooling.gallons,
    Heating_capacity_BTU_hr:result.heatingCapacityBtuHr,
    Campus_heat_pump_heating_model:result.campusHeatingGroup?.heatingModel.id,
    Campus_heat_pump_unit_count:result.campusHeatingGroup?.count,
    Backup_heating:result.campusHeatingGroup?result.scenario.backupHeating:null,
    Backup_switchover_outdoor_F:result.campusHeatingGroup?result.scenario.backupSwitchoverF:null,
    Backup_capacity_BTU_hr:result.backupHeatingCapacityBtuHr,
    Campus_heat_pump_heating_basis:result.scenario.heating==="heat-pump"?CAMPUS_HEAT_PUMP_BASIS:null,
    Boiler_thermal_efficiency_percent:result.scenario.heating==="gas"?gasHeatingEfficiency(result.scenario):null,
    Boiler_capacity_basis:result.scenario.heating==="gas"?CAMPUS_BOILER_CAPACITY_BASIS:null,
    ...(result.campusBoilerWater?{
      Boiler_hot_water_delta_T_F:result.campusBoilerWater.deltaF,
      Boiler_design_hot_water_flow_GPM:result.campusBoilerWater.designFlowGpm,
      Boiler_hot_water_gallons_circulated_available_hours:result.campusBoilerWater.gallons,
      Boiler_hot_water_coil_delivered_BTU_available_hours:result.campusBoilerWater.deliveredBtu,
      Boiler_hot_water_flow_basis:"Coil output excluding fan heat (BTU/hr) divided by 500 times the entered supply-minus-return hot-water temperature difference (°F). Hourly flow is an average.",
    }:{}),
  };
  const s=result.selection,rating=s?bankRatings(s.groups):null;
  const gasHeat=result.scenario.heating==="gas";
  const modelsMhgrh=result.reheatCapacityBtuHr!==null;
  const largeGroups=s?.groups.filter(g=>g.model.intellipak)??[];
  const usesPrecedent=s?.groups.some(g=>!g.model.intellipak);
  return {...result.sizing?.metadata,Airflow_mode:result.scenario.airflowMode??"variable",Variable_airside_basis:VARIABLE_AIRSIDE_BASIS,Variable_fan_basis:result.scenario.airflowMode!=="fixed"?VARIABLE_FAN_BASIS:null,Airflow_curve_source_SHA256:usesPrecedent?AIRFLOW_COOLING_FIT.source.sha256:null,Airflow_capacity_coefficients:usesPrecedent?JSON.stringify(AIRFLOW_COOLING_FIT.capacity_coefficients):null,Airflow_curve_terms:usesPrecedent?AIRFLOW_COOLING_FIT.terms.join(";"):null,Airflow_curve_transforms:usesPrecedent?JSON.stringify(AIRFLOW_COOLING_FIT.transforms):null,Airflow_SHR_coefficients:s&&usesPrecedent?JSON.stringify(AIRFLOW_COOLING_FIT.models.filter(m=>s.groups.some(g=>g.model.efficiency===m.efficiency&&g.model.nominal_tons===m.nominal_tons)).map(m=>({model:m.id,coefficients:m.shr_numerator_coefficients}))):null,Supply_temperature_basis:"Cooling_coil_leaving_DB_F and Final_supply_DB_F are calculated outputs for user analysis. Sensible/latent loads determine cooling, with no fixed supply-temperature target or dew-point trigger. The existing 45 F cooling floor remains a model operating limit.",Reheat_capacity_BTU_hr:result.reheatCapacityBtuHr,Reheat_fuel:modelsMhgrh?"mhgrh":null,MHGRH_basis:modelsMhgrh?MHGRH_BASIS:null,Cooling_SHR_basis:"Cooling_SHR is the gross-capacity-weighted source fit. Operating_cooling_SHR is delivered sensible / delivered total after leaving-air saturation correction. Available source-curve gross capacity is separate from deliverable output at the 45 F floor. Cooling control solves against the final leaving-air state before reporting a shortfall.",Reheat_energy_basis:modelsMhgrh?"MHGRH uses recovered heat without separate fuel or resistance electricity. Reheat capacity reports occupied ASHRAE design demand. Hourly output depends on available recovery.":null,Backup_heating:result.scenario.heating==="heat-pump"?result.scenario.backupHeating:null,Backup_switchover_outdoor_F:result.scenario.heating==="heat-pump"?result.scenario.backupSwitchoverF:null,Backup_gas_efficiency_percent:result.scenario.heating==="heat-pump"&&result.scenario.backupHeating==="gas"?result.scenario.backupGasEfficiencyPercent:null,Backup_capacity_BTU_hr:result.backupHeatingCapacityBtuHr,Heat_pump_warmest_capacity_shortfall_outdoor_F:result.heatPumpHeatingLimit?.outdoorF,Heat_pump_capacity_shortfall_boundary_estimate:result.heatPumpHeatingLimit?.outdoorF!=null?result.heatPumpHeatingLimit.boundaryEstimate:null,Heat_pump_capacity_unknown_hours:result.heatPumpHeatingLimit?.unknownHours,Backup_basis:result.scenario.heating==="heat-pump"?"Backup covers remaining building heating demand after fan heat and heat-pump or recovered heat. It replaces compressor heating at outdoor DB <= switchover. Capacity is the greater of design heating demand after fan credit and peak simulated backup output. The warmest capacity shortfall compares full heat-pump output to zone loads before controls and backup. Heating energy includes backup; compressor stage times exclude backup.":null,Equipment_model:EQUIPMENT_MODEL_VERSION,Scenario:scenarioName(result.scenario),Heating_equipment:EQUIPMENT_NAMES[result.scenario.heating],Cooling_equipment:EQUIPMENT_NAMES["heat-pump"],Boiler_fuel:gasHeat?"natural-gas":null,Boiler_firing_mode:gasHeat?"on-off":null,Boiler_efficiency_metric:gasHeat?"Thermal efficiency":null,Boiler_thermal_efficiency_percent:gasHeat?gasHeatingEfficiency(result.scenario):null,Boiler_capacity_basis:gasHeat?"ASHRAE design heating demand after fan heat credit":null,Scope:result.scenario.heating==="heat-pump"?"Heat pump heating and cooling with catalog fan/power balance":gasHeat?"Natural gas heating with packaged heat-pump cooling":"Electric resistance heating with packaged heat-pump cooling",
    Minimum_compressor_on_minutes:school.minimumCompressorOnMinutes,Compressor_minimum_runtime_basis:"Packaged heating/cooling compressors only; per-unit total ON minutes after stage/cycling PLF calculations. Positive runtime below threshold is OFF; equality runs. Fans retain their schedule; backup covers suppressed heating, while suppressed cooling is reported unmet. Design sizing/reheat capacity exclude this annual cutoff. Hourly totals are not individual cycle lengths. Gas, resistance and backup heaters use their own hourly models.",
    Nominal_cooling_system_kW_per_unit:s?.groups.length===1&&rating?rating.coolingSystemKw/s.count:null,Inferred_supply_fan_kW_per_unit:s?.groups.length===1&&rating?rating.fanKw/s.count:null,Inferred_supply_fan_heat_BTU_hr_per_unit:s?.groups.length===1&&rating?rating.fanHeat/s.count:null,Unit_count:s?.count,Nominal_tons_per_unit:s?.groups.length===1?s.groups[0].model.nominal_tons:null,Total_nominal_tons:s?.totalTons,Supply_CFM:s?.supplyCfm,
    Catalog_model:s?.groups.length===1?s.groups[0].model.id:null,Installed_groups:s?JSON.stringify(s.groups.map(g=>({model:g.model.id,nominalTons:g.model.nominal_tons,count:g.count,supplyCfmEach:g.model.fixed_cfm,rating:unitRatingFor(g.model)}))):null,Selection_objective:result.scenario.airflowMode==="fixed"&&!modelsMhgrh?"Cooling-only sizing: fewest units, then lowest installed nominal tonnage; unavailable cooling checks ignored; heating and ventilation airflow are diagnostic only":"Variable-airflow sizing checks sensible/latent cooling, fan HP/CFM and ventilation. Best feasible evaluated unit count then tons; global optimality is not proven.",Optimization_complete:s?.optimizationComplete,Design_check_loading_JSON:s?JSON.stringify(s.designLoading):null,Zone_load_allocation:"Fixed nominal-tonnage shares of the building loads; no whole-unit lead/lag shedding or transfer of spare capacity across zones. Same-size units have identical assumed profiles. All supply fans run on scheduled calls; compressors stage/cycle locally.",Shared_cooling_capacity_curve:usesPrecedent?JSON.stringify(!modelsMhgrh&&result.scenario.airflowMode==="fixed"?SHARED_COOLING_CAPACITY:{schema:AIRFLOW_COOLING_FIT.schema,terms:AIRFLOW_COOLING_FIT.terms,transforms:AIRFLOW_COOLING_FIT.transforms,capacity_coefficients:AIRFLOW_COOLING_FIT.capacity_coefficients,source:AIRFLOW_COOLING_FIT.source}):null,Large_unit_assumptions:largeGroups.length?LARGE_UNIT_BASIS:null,IntelliPak_catalog_source:largeGroups.length?INTELLIPAK_SOURCE:null,IntelliPak_capacity_tables:largeGroups.length?JSON.stringify(largeGroups.map(g=>({model:g.model.id,coolingTable:g.model.table,heating:result.scenario.heating==="heat-pump"?g.heatingModel.intellipak:undefined}))):null,Cycling_derate_basis:"Below minimum compressor stage: PLF = 1 - 0.15 * (1 - load / minimum-stage capacity); runtime = (load / minimum-stage capacity) / PLF. PLF 1 means no cycling derate. Gas heating uses its entered efficiency. Resistance switching data are unavailable. Boundary estimates use nearest supplied curve conditions, not an additional derate.",Stage_time_basis:"Numeric stage, modulation, ON and OFF minutes are per unit in each hour. Stage or modulation minutes sum to ON minutes and ON + OFF = 60. Modulating capacity percent is the output fraction while running. Mixed-bank columns are separated by installed group order and identify model, count and stage capacity percent. Current zoned units share their group profile; legacy lead/lag groups use unit-count means. Runtime fraction = ON minutes / 60. PLF is dimensionless. Known idle stages are zero; unavailable times are blank. These are hourly totals, not cycle periods or start counts. Supply-fan operation is separate.",Autosizing_basis:s?.basis,Curve_range_mode:curveRangeMode(result.scenario),Curve_range_basis:CURVE_RANGE_BASIS,Source_checked_design_cooling_hours:s?.verifiedCoolingHours,Boundary_estimated_cooling_hours:result.summary.estimatedCoolingHours,Unverified_design_cooling_hours:s?.unverifiedCoolingHours,Cooling_fit_coefficients:s&&usesPrecedent&&!modelsMhgrh&&result.scenario.airflowMode==="fixed"?JSON.stringify(s.groups.filter(g=>!g.model.intellipak).map(({model:m,count})=>({model:m.id,count,capacityCurveId:m.capacityCurveId,capacity:m.capacity_coefficients,shrNumerator:m.shr_numerator_coefficients,shrDenominator:m.shr_capacity_coefficients??m.capacity_coefficients,referenceBtuHr:m.reference_capacity_Btu_hr}))):null,
    Heating_table:result.scenario.heating==="heat-pump"?s?.groups.map(g=>g.heatingModel.table).join(" + "):null,Heating_reference_capacity_BTU_hr:result.scenario.heating==="heat-pump"?s?.referenceHeatingBtuHr:null,Heating_reference_condition:s&&result.scenario.heating==="heat-pump"?"47 F outdoor / 70 F entering dry bulb":null,Source_checked_design_heating_hours:s?.verifiedHeatingHours,Boundary_estimated_heating_hours:result.summary.estimatedHeatingHours,Unverified_design_heating_hours:s?.unverifiedHeatingHours,
    Heating_fit_coefficients:s&&result.scenario.heating==="heat-pump"?JSON.stringify({groups:s.groups.map(({heatingModel:h,count})=>({count,table:h.table,capacity:h.intellipak?undefined:h.capacity_coefficients,power:h.power_coefficients,referenceBtuHr:h.reference_capacity_Btu_hr,referencePowerKw:h.reference_power_kW})),terms:"x=(outdoor_F-47)/40; y=(entering_DB_F-70)/20; [1,x,y,x^2,xy,y^2,x^3,x^2y,xy^2,y^3,x^4,x^3y,x^2y^2,xy^3,y^4]"}):null,
    Heating_basis:s&&result.scenario.heating==="heat-pump"?HEATING_BASIS:null,Heating_energy_basis:gasHeat?"Gas input is delivered heater output divided by the entered efficiency. On/off runtime is delivered output divided by design capacity.":s?"Supply fan runs on heat/cool/ventilation calls. Credit fan heat before heater demand; HP coil capacity/input exclude the inferred fan component before duty scaling. Sum coil heating, non-supply-fan cooling and supply-fan electricity exactly once.":null,
    Economizer_basis:modelsMhgrh?ECONOMIZER_BASIS:null,
    Mixing_basis:"Outdoor-air fraction equals admitted outdoor air (scheduled ventilation plus any economizer flow) divided by operating supply CFM. Report ventilation shortfall separately. Standard-volume dry-air approximation at 101325 Pa. Mix humidity ratio and enthalpy to solve mixed dry bulb and wet bulb. If the mixture supersaturates, solve at the same moist-air enthalpy on the saturation boundary and remove condensed moisture. Infiltration stays in building loads.",
    Return_air_basis:"Zone dry bulb from clamped building free-float temperature; RH from building indoor RH target.",Cooling_power_basis:result.scenario.airflowMode==="fixed"?COOLING_POWER_BASIS:"Full-output compressor/condenser input uses the nominal non-supply-fan rating; compressor staging and cycling scale that input. No airflow-dependent compressor input-power curve is supplied. Supply-fan power varies with operating airflow using the cubic law and standard-motor limits, and is counted separately once.",Fan_operation:"Full-hour fan during scheduled occupied operation or any heating/cooling/ventilation call. Fan heat enters signed sensible balance and reduces heating coil demand. Heating/cooling kWh exclude separately counted supply fan. Fan proxy is inferred from each model family’s supplied ratings.",Pending:"No off-rating compressor input-power curve, heating-coil capacity correction for airflow, or additional defrost term is supplied."};
}

// Equipment headings and hourly keys retain the same order.
export function equipmentResultsCsv(rows:SchoolRow[],school:SchoolAssumptions,result:EquipmentResult,location:string,zone:string,site?:SolarLocation|null):string {
  const original=parseCsv(schoolCsv(rows,school,location,zone,site));
  const metadata=equipmentCsvMetadata(school,result);
  const operation=equipmentOperationCsv(result);
  const keys:(keyof EquipmentHour)[]=["mhgrhAvailableBtuHr","mhgrhBoundaryEstimate","returnAirCfm","actualOutdoorAirCfm","economizerOutdoorAirCfm","economizerSensibleCoolingBtuHr","coilLeavingDryF","supplyDryF","supplyHumidityRatio","dehumidificationActive","unmetLatentBtuHr","reheatNeed","reheatDelivered","reheatElectricity","reheatGasTherms","unmetReheat","heatingCompressorElectricity","backupActive","backupHeatingElectricity","backupGasTherms","backupDeliveredHeating","electricity","heatingElectricity","coolingElectricity","fanElectricity","fanHeat","gasTherms","boilerFuelConsumption","boilerFuelUnit","boilerFuelInputBtu","boilerPartLoadRatio","boilerRuntimeFraction","availableHeating","availableCooling","deliveredHeating","deliveredCooling","unmetHeating","unmetCooling","heatingCop","coolingCop","coolingOperatingCop","coolingShr","coolingOperatingShr","deliverableCooling","availableSensibleCooling","availableLatentCooling","enteringDryBulbF","enteringWetBulbF","outdoorAirFraction","supplyCfm","unmetVentilationCfm","heatingBoundaryEstimate","coolingBoundaryEstimate","heatingCurveOutdoorF","heatingCurveDryF","coolingCurveOutdoorF","coolingCurveWetF","coolingCurveDryF","groupPerformance","fanOnMinutes","status","heatPumpCapacityShortfall","heatPumpCapacityBoundaryEstimate"];
  const headers=["MHGRH_available_reheat_BTU_hr","MHGRH_boundary_estimate","Return_air_CFM","Admitted_outdoor_air_CFM","Economizer_outdoor_air_CFM","Economizer_sensible_cooling_BTU_hr","Cooling_coil_leaving_DB_F","Final_supply_DB_F","Supply_humidity_ratio_lb_lb","Dehumidification_active","Unmet_latent_cooling_BTU_hr","Reheat_required_BTU_hr","Reheat_delivered_BTU_hr","Reheat_electricity_kWh","Reheat_gas_therms","Unmet_reheat_BTU_hr","Heating_compressor_electricity_kWh","Backup_active","Backup_heating_electricity_kWh","Backup_gas_input_therms","Backup_delivered_heat_excluding_fan_BTU_hr","Equipment_electricity_kWh","Heating_coil_electricity_excluding_supply_fan_kWh","Cooling_electricity_excluding_supply_fan_kWh","Supply_fan_electricity_kWh","Supply_fan_heat_BTU_hr","Gas_input_therms","Selected_boiler_fuel_consumption_native_units","Selected_boiler_fuel_unit","Selected_boiler_fuel_input_BTU","Boiler_part_load_ratio","Boiler_runtime_fraction","Available_heating_BTU_hr","Available_gross_cooling_BTU_hr","Delivered_heating_BTU_hr","Delivered_gross_cooling_BTU_hr","Unmet_heating_BTU_hr","Unmet_cooling_BTU_hr","Heating_COP","Full_output_net_cooling_COP","Operating_net_cooling_COP","Cooling_SHR","Operating_cooling_SHR","Deliverable_cooling_at_45F_limit_BTU_hr","Available_sensible_cooling_at_45F_limit_BTU_hr","Available_latent_cooling_at_45F_limit_BTU_hr","Mixed_entering_dry_bulb_F","Mixed_entering_wet_bulb_F","Outdoor_air_fraction","Supply_CFM","Unmet_ventilation_CFM","Heating_boundary_estimate","Cooling_boundary_estimate","Heating_curve_outdoor_F","Heating_curve_entering_DB_F","Cooling_curve_outdoor_F","Cooling_curve_entering_WB_F","Cooling_curve_entering_DB_F","Equipment_group_performance_JSON","Supply_fan_on_minutes","Equipment_status","Heat_pump_capacity_shortfall_BTU_hr","Heat_pump_capacity_boundary_estimate"];
  const boilerHeaders=result.campusBoilerWater?["Boiler_hot_water_coil_output_BTU_hr","Boiler_avg_hot_water_flow_GPM","Boiler_hot_water_gallons_circulated"]:[];
  const boilerDeltaF=result.campusBoilerWater?.deltaF;
  const boilerValues=(row:EquipmentHour)=>result.campusBoilerWater?[row.campusBoilerCoilOutput,waterFlowGpm(row.campusBoilerCoilOutput,boilerDeltaF),waterGallons(row.campusBoilerCoilOutput,boilerDeltaF)]:[];
  const campusHeaders=result.campusCooling?["Campus_return_exhaust_fan_kWh","Campus_chilled_water_gallons_circulated","Campus_chilled_water_flow_GPM","Campus_chilled_water_ton_hours"]:[];
  const campusValues=(row:EquipmentHour)=>result.campusCooling?[
    row.campusReturnFanElectricity,
    waterGallons(row.deliveredCooling,result.scenario.campusWaterDeltaF),
    waterFlowGpm(row.deliveredCooling,result.scenario.campusWaterDeltaF),
    row.deliveredCooling===null?null:row.deliveredCooling/BTU_PER_TON_HOUR,
  ]:[];
  return [line([...original[0],...Object.keys(metadata)]),line([...original[1],...Object.values(metadata)]),"",line([...original[2],...headers,...operation.headers,...boilerHeaders,...campusHeaders]),...rows.map((_,i)=>line([...original[i+3],...keys.map(k=>result.rows[i][k]),...operation.values(result.rows[i]),...boilerValues(result.rows[i]),...campusValues(result.rows[i])]))].join("\r\n");
}
export function equipmentComparisonCsv(results:EquipmentResult[]):string {
  const includeBoiler=results.some(r=>r.campusBoilerWater);
  const includeCampus=results.some(r=>r.campusCooling);
  return [line(["Scenario","Airflow_mode","Reheat_capacity_BTU_hr","Reheat_electricity_kWh_available_hours","Reheat_gas_therms_available_hours","Unmet_reheat_hours","Backup_heating","Backup_switchover_outdoor_F","Backup_gas_efficiency_percent","Backup_capacity_BTU_hr","Heating_equipment","Boiler_fuel","Boiler_firing_mode","Boiler_efficiency_metric","Cooling_scope","Units","Nominal_tons_each","Total_nominal_tons","Heating_capacity_BTU_hr","Heating_capacity_basis","Sizing_provisional","Unverified_design_cooling_hours","Unverified_design_heating_hours","Heating_airflow_approximation","Electricity_kWh_available_hours","Supply_fan_kWh_available_hours","Gas_therms_available_hours","Boiler_fuel_quantity_available_hours","Boiler_fuel_unit","Boiler_fuel_input_BTU_available_hours","Complete_energy_hours","Full_year","Unmet_heating_BTU_available_hours","Unmet_cooling_BTU_available_hours","Curve_range_mode","Boundary_estimated_heating_hours","Boundary_estimated_cooling_hours","Stage_preference","Heating_cycling_share_percent","Cooling_cycling_share_percent","Sizing_basis","Design_station_WMO","ASHRAE_edition","Heating_design_percent","Cooling_design_percent","Installed_groups","Optimization_complete","Heat_pump_warmest_capacity_shortfall_outdoor_F","Heat_pump_capacity_shortfall_boundary_estimate","Heat_pump_capacity_unknown_hours",...(includeBoiler?["Boiler_hot_water_delta_T_F","Boiler_design_hot_water_flow_GPM","Boiler_hot_water_gallons_circulated_available_hours","Boiler_hot_water_coil_delivered_BTU_available_hours"]:[]),...(includeCampus?["Campus_supply_CFM","Campus_coil_capacity_BTU_hr","Campus_heat_pump_heating_bank","Campus_water_delta_T_F","Campus_design_water_flow_GPM","Campus_chilled_water_gallons_circulated_available_hours","Campus_chilled_water_ton_hours_available_hours"]:[])]),
    ...results.map(r=>{const gasHeat=r.scenario.heating==="gas";const packagedHeatPump=r.scenario.heating==="heat-pump";return line([scenarioName(r.scenario),r.campusCooling?"variable":r.scenario.airflowMode??"variable",r.reheatCapacityBtuHr,r.summary.reheatElectricity,r.summary.reheatGasTherms,r.summary.unmetReheatHours,packagedHeatPump?r.scenario.backupHeating:null,packagedHeatPump?r.scenario.backupSwitchoverF:null,packagedHeatPump&&r.scenario.backupHeating==="gas"?r.scenario.backupGasEfficiencyPercent:null,r.backupHeatingCapacityBtuHr,r.campusCooling&&r.scenario.heating==="heat-pump"?"Heat Pump":EQUIPMENT_NAMES[r.scenario.heating],gasHeat?"natural-gas":null,gasHeat?"on-off":null,gasHeat?"Thermal efficiency":null,coolingEquipmentName(r.scenario),r.selection?.count,r.selection?.groups.length===1?r.selection.groups[0].model.nominal_tons:null,r.selection?.totalTons,r.heatingCapacityBtuHr,packagedHeatPump?"47 F outdoor / 70 F entering DB, catalog nominal airflow":r.campusCooling&&gasHeat?CAMPUS_BOILER_CAPACITY_BASIS:"ASHRAE design heater output after fan heat credit",r.selection?.provisional,r.selection?.unverifiedCoolingHours,r.selection?.unverifiedHeatingHours,r.selection?.heatingAirflowApproximation,r.summary.electricity,r.summary.fanElectricity,r.summary.gasTherms,r.summary.boilerFuelConsumption,r.summary.boilerFuelUnit,r.summary.boilerFuelInputBtu,r.summary.completeHours,r.summary.fullYear,r.summary.unmetHeatingBtu,r.summary.unmetCoolingBtu,curveRangeMode(r.scenario),r.summary.estimatedHeatingHours,r.summary.estimatedCoolingHours,r.campusCooling&&!packagedHeatPump?null:r.scenario.stage,r.summary.heatingCyclingSharePercent,r.summary.coolingCyclingSharePercent,r.sizing?.basis,r.sizing?.metadata.Design_station_WMO,r.sizing?.metadata.ASHRAE_edition,r.sizing?.metadata.Heating_design_percent,r.sizing?.metadata.Cooling_design_percent,r.selection?selectionGroupsLabel(r.selection):null,r.selection?.optimizationComplete,r.heatPumpHeatingLimit?.outdoorF,r.heatPumpHeatingLimit?.outdoorF!=null?r.heatPumpHeatingLimit.boundaryEstimate:null,r.heatPumpHeatingLimit?.unknownHours,...(includeBoiler?[r.campusBoilerWater?.deltaF,r.campusBoilerWater?.designFlowGpm,r.campusBoilerWater?.gallons,r.campusBoilerWater?.deliveredBtu]:[]),...(includeCampus?[r.campusCooling?.supplyCfm,r.campusCooling?.capacityBtuHr,r.campusHeatingGroup?selectionGroupsLabel({groups:[r.campusHeatingGroup]}):null,r.campusCooling?r.scenario.campusWaterDeltaF:null,r.campusCooling?.designFlowGpm,r.campusCooling?.gallons,r.campusCooling?.tonHours]:[])]);})].join("\r\n");
}
