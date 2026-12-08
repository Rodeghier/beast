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

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url), cache = new Map();
function load(path) {
  let file = resolve(root, path);
  if (!existsSync(file)) file += existsSync(file + ".tsx") ? ".tsx" : ".ts";
  if (file.endsWith(".json")) return JSON.parse(readFileSync(file, "utf8"));
  if (cache.has(file)) return cache.get(file).exports;
  const loadedModule = { exports: {} }; cache.set(file, loadedModule);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, esModuleInterop: true } });
  const localRequire = name => name.startsWith("@/") ? load(name.slice(2)) : name.startsWith(".") ? load(resolve(dirname(file), name)) : require(name);
  new Function("require", "module", "exports", outputText)(localRequire, loadedModule, loadedModule.exports);
  return loadedModule.exports;
}

const { DEFAULT_SCHOOL, simulateSchool, celsius }=load('lib/school.ts');
const {newScenario:createScenario,scenarioName }=load('lib/equipment.ts');
// Keep these existing heat-pump fixtures above their explicitly configured backup cutoff.
const newScenario=(heating)=>({...createScenario(heating),backupHeating:'resistance',backupSwitchoverF:-200,airflowMode:'fixed'});
const { UNIT_RATINGS,unitRatingFor }=load('lib/unit-ratings.ts');
const { simulateFixedAirflowReference:simulateEquipmentModel, equipmentResultsCsv, equipmentComparisonCsv, BTU_PER_KWH }=load('lib/equipment-model.ts');
// These component fixtures explicitly serve as their own controlled design days.
const simulateEquipment=(rows,school,scenario,selection)=>simulateEquipmentModel(rows,school,scenario,selection,{rows,basis:'Controlled design fixture',metadata:{Sizing_basis:'Controlled design fixture'},error:null});
const { airContext, mixAir, enthalpy, wetBulbF }=load('lib/mixed-air.ts');
const { coolingPoint, SOURCE_COOLING_MODELS: COOLING_MODELS }=load('lib/packaged-cooling.ts');
const { heatingPoint, heatingModelFor, HEATING_MODELS }=load('lib/packaged-heating.ts');
const { operatingCoolingPoint, operatingHeatingPoint }=load('lib/curve-evaluation.ts');
const { parseCsv }=load('lib/csv.ts');
const near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
for(const reference of load('scripts/fixtures/mixed-air-reference.json').cases) near(wetBulbF(reference.dryF,reference.humidityRatio),reference.wetF,.003);
const base=simulateSchool([{year:2025,month:7,day:7,hour:12,minute:0,temperature:35,humidity:50,dhi:0,dni:0,ghi:0}],DEFAULT_SCHOOL)[0];
const row={...base,freeFloatF:80,heatingSetpointF:70,coolingSetpointF:80,ventilationCfm:400,heating:0,heatBalance:-500000,coolBalance:100000,sensibleCooling:-100000,latentCooling:-30000,totalCooling:-130000};
const context=airContext(row,DEFAULT_SCHOOL),mixed=mixAir(context,4000);
near(mixed.outdoorFraction,.1);
near(mixed.humidityRatio,.9*context.returnW+.1*context.outdoorW);
near(enthalpy(celsius(mixed.dryF),mixed.humidityRatio),.9*context.returnH+.1*context.outdoorH);
assert.ok(mixed.dryF>80&&mixed.dryF<95);assert.ok(mixed.wetF<mixed.dryF);
near(mixAir({...context,ventilationCfm:0},4000).dryF,80);
near(mixAir({...context,ventilationCfm:4000},4000).dryF,95);
near(mixAir(context,300).outdoorFraction,1);near(mixAir(context,300).unmetVentilationCfm,100);near(mixAir(context,300).dryF,95);
assert.equal(mixAir(context,0),null);
assert.equal(wetBulbF(80,.2),null);
const infiltrating=airContext({...row,infiltrationCfm:100000,outdoorAirCfm:100400},DEFAULT_SCHOOL);
near(mixAir(infiltrating,4000).wetF,mixed.wetF);
assert.equal(COOLING_MODELS.length,24);assert.ok(COOLING_MODELS.every(m=>m.equipment==='heat pump'));
assert.equal(HEATING_MODELS.length,16);
for(const m of COOLING_MODELS){const h=heatingModelFor(m);assert.ok(h);near(h.nominal_tons,m.nominal_tons);const p=heatingPoint(h,47,70);near(p.normalized,1);near(p.powerNormalized,1);near(p.capacityBtuHr,h.reference_capacity_Btu_hr);near(p.cop,p.capacityBtuHr/(BTU_PER_KWH*p.powerKw));}
assert.equal(heatingModelFor({nominal_tons:10,efficiency:'standard'}).table,67);
assert.equal(heatingModelFor({nominal_tons:10,efficiency:'high'}).table,68);
assert.equal(heatingModelFor({nominal_tons:6,efficiency:'standard'}).table,64);
assert.equal(heatingModelFor({nominal_tons:6,efficiency:'high'}).table,64);
const heating3=heatingModelFor({nominal_tons:3,efficiency:'standard'});
near(heatingPoint(heating3,47,70).capacityBtuHr,31000);near(heatingPoint(heating3,47,70).powerKw,2.6);
for(const [outdoor,entering] of [[-8.01,70],[72.01,70],[47,39.99],[47,80.01],[NaN,70]])assert.equal(heatingPoint(heating3,outdoor,entering),null);
for(const h of HEATING_MODELS)for(let outdoor=-8;outdoor<=72;outdoor+=2)for(let entering=40;entering<=80;entering+=2){const p=heatingPoint(h,outdoor,entering);assert.ok(p.capacityBtuHr>0&&p.powerKw>0&&p.cop>0);}
const source=parseCsv(readFileSync(resolve(root,'public/references/packaged-heating-source-data.csv'),'utf8'));
assert.equal(source.length,1629);const fields=source[0],at=(row,key)=>row[fields.indexOf(key)];
for(const r of source.slice(1)){const h=HEATING_MODELS.find(m=>m.table===Number(at(r,'table'))),p=heatingPoint(h,Number(at(r,'outdoor_dry_bulb_F')),Number(at(r,'entering_dry_bulb_F')));near(p.capacityBtuHr,Number(at(r,'fitted_net_capacity_Btu_hr')),1e-7);near(p.powerKw,Number(at(r,'fitted_total_power_kW')),1e-9);assert.ok(Math.abs(p.capacityBtuHr/(Number(at(r,'net_capacity_MBh'))*1000)-1)<.05);}
assert.ok(HEATING_MODELS.every(m=>m.warnings.length===0));
const heatingSamples=new Set(source.slice(1).map(r=>[at(r,'table'),Number(at(r,'outdoor_dry_bulb_F')),Number(at(r,'entering_dry_bulb_F'))].join(':')));
for(const key of ['59:7:75','70:7:75','71:7:80','73:72:60'])assert.equal(heatingSamples.has(key),false);
const coolingSource=parseCsv(readFileSync(resolve(root,'public/references/packaged-cooling-source-data.csv'),'utf8'));
const coolingFields=coolingSource[0],cv=(r,k)=>r[coolingFields.indexOf(k)],acceptedCooling=coolingSource.slice(1).filter(r=>cv(r,'gross_capacity_MBh')!=='');
assert.equal(acceptedCooling.length,1432);
assert.ok(COOLING_MODELS.every(m=>m.warnings.length===0));
for(const r of acceptedCooling){
 const m=COOLING_MODELS.find(m=>m.table===Number(cv(r,'table'))),out=Number(cv(r,'outdoor_dry_bulb_F')),wet=Number(cv(r,'entering_wet_bulb_F')),dry=Number(cv(r,'entering_dry_bulb_F'));
 assert.ok(!([19,31].includes(m.table)&&out===115&&wet===61&&dry===85));
 const point=coolingPoint(m,out,wet,dry);assert.ok(point);
 near(point.capacityBtuHr,Number(cv(r,'fitted_gross_capacity_MBh'))*1000,1e-6);near(point.shr,Number(cv(r,'fitted_shr')),1e-9);
 assert.ok(Math.abs(point.capacityBtuHr/(Number(cv(r,'gross_capacity_MBh'))*1000)-1)<.05);
}
// Least-squares stationarity verifies the coefficients use the published fitting
// dataset, independently of the Python solver and its recorded predictions.
function stationary(rows,termValues,coefs,actual){
 const gradient=Array(coefs.length).fill(0);
 for(const r of rows){const terms=termValues(r),error=coefs.reduce((sum,c,i)=>sum+c*terms[i],0)-actual(r);terms.forEach((t,i)=>gradient[i]+=t*error);}
 gradient.slice(1).forEach(g=>near(g,0,1e-8));
}
for(const m of COOLING_MODELS){const rows=acceptedCooling.filter(r=>Number(cv(r,'table'))===m.table);
 stationary(rows,r=>{const x=(Number(cv(r,'outdoor_dry_bulb_F'))-95)/20,y=(Number(cv(r,'entering_wet_bulb_F'))-67)/6,z=(Number(cv(r,'entering_dry_bulb_F'))-80)/10;return [1,x,y,z,x*x,x*y,x*z,y*y,y*z,z*z];},m.capacity_coefficients,r=>Number(cv(r,'gross_capacity_MBh'))*1000/m.reference_capacity_Btu_hr);
}
for(const m of HEATING_MODELS){const rows=source.slice(1).filter(r=>Number(at(r,'table'))===m.table);
 const terms=r=>{const x=(Number(at(r,'outdoor_dry_bulb_F'))-47)/40,y=(Number(at(r,'entering_dry_bulb_F'))-70)/20;return [1,x,y,x*x,x*y,y*y,x**3,x*x*y,x*y*y,y**3,x**4,x**3*y,x*x*y*y,x*y**3,y**4];};
 stationary(rows,terms,m.capacity_coefficients,r=>Number(at(r,'net_capacity_MBh'))*1000/m.reference_capacity_Btu_hr);
 stationary(rows,r=>terms(r).slice(0,6),m.power_coefficients.slice(0,6),r=>Number(at(r,'total_power_kW'))/m.reference_power_kW);
}
const expectedPower=[3.36,4.50,5.32,6.54,8.18,9.27,10.73,14.15,16.79,19.43,25.26,27.37];
assert.equal(UNIT_RATINGS.length,24);
const expectedHighPower=[2.81,3.83,4.69,5.94,7.33,8.76,10.35,12.4,15.21,18.23,22.02,25.74];
UNIT_RATINGS.forEach((r,i)=>{near(r.cooling_system_power_kW,i<12?expectedPower[i]:expectedHighPower[i-12]);near(r.inferred_supply_fan_heat_Btu_hr,r.rated_gross_cooling_Btu_hr-r.rated_net_cooling_Btu_hr);near(r.inferred_supply_fan_power_kW*BTU_PER_KWH,r.inferred_supply_fan_heat_Btu_hr);near(r.cooling_non_supply_fan_power_kW+r.inferred_supply_fan_power_kW,r.cooling_system_power_kW);assert.ok(unitRatingFor({nominal_tons:r.nominal_tons,efficiency:'high'}));});
const gasScenario={...newScenario('gas'),cooling:'heat-pump',gasEfficiencyPercent:80},resistanceScenario={...newScenario('resistance'),cooling:'heat-pump'};
assert.equal('name' in newScenario(),false);
assert.equal(scenarioName(gasScenario),'Heat Pump Cooling + Natural Gas Heating');assert.equal(scenarioName(resistanceScenario),'Heat Pump Cooling + Electric Resistance Heating');
const hp=simulateEquipment([row],DEFAULT_SCHOOL,newScenario());
assert.ok(hp.selection);assert.ok(hp.selection.supplyCfm>=row.ventilationCfm);assert.equal(hp.selection.provisional,true);assert.ok(hp.rows[0].unmetCooling<=1);assert.ok(hp.rows[0].electricity>0);
const operating=hp.rows[0],rating=unitRatingFor(hp.selection.groups[0].model),point=coolingPoint(hp.selection.groups[0].model,95,operating.enteringWetBulbF,operating.enteringDryBulbF);
near(operating.availableCooling,hp.selection.count*point.capacityBtuHr);near(operating.outdoorAirFraction,400/hp.selection.supplyCfm);
near(operating.fanElectricity,hp.selection.count*rating.inferred_supply_fan_power_kW);near(operating.fanHeat,operating.fanElectricity*BTU_PER_KWH);
near(operating.coolingCop,(operating.availableCooling-operating.fanHeat)/(hp.selection.count*rating.cooling_system_power_kW*BTU_PER_KWH));
near(operating.electricity,operating.heatingElectricity+operating.coolingElectricity+operating.fanElectricity);
near(operating.coolingOperatingCop,Math.max(0,operating.deliveredCooling-operating.fanHeat)/(operating.electricity*BTU_PER_KWH));
const fixed=hp.selection,referencePoint=coolingPoint(fixed.groups[0].model,95,operating.enteringWetBulbF,operating.enteringDryBulbF);
const fullRow={...row,sensibleCooling:-(fixed.count*referencePoint.capacityBtuHr*referencePoint.shr-operating.fanHeat),coolBalance:fixed.count*referencePoint.capacityBtuHr*referencePoint.shr-operating.fanHeat,latentCooling:-fixed.count*referencePoint.capacityBtuHr*(1-referencePoint.shr)};
const full=simulateEquipment([fullRow],DEFAULT_SCHOOL,newScenario(),fixed).rows[0];near(full.electricity,fixed.count*rating.cooling_system_power_kW,1e-7);near(full.coolingCop,full.coolingOperatingCop);
const heatRow={...row,temperatureF:47,temperature:celsius(47),freeFloatF:70,heatingSetpointF:70,coolingSetpointF:80,ventilationCfm:0,heating:15500,heatBalance:15500,coolBalance:-300000,sensibleCooling:0,latentCooling:0,totalCooling:0};
const heating=simulateEquipment([heatRow],DEFAULT_SCHOOL,newScenario());
assert.equal(heating.selection.count,1);assert.equal(heating.selection.groups[0].model.nominal_tons,3);assert.equal(heating.selection.verifiedHeatingHours,1);
const fkw=1000/BTU_PER_KWH;
near(heating.rows[0].availableHeating,31000);near(heating.rows[0].deliveredHeating,15500);near(heating.rows[0].fanElectricity,fkw);
near(heating.rows[0].electricity,(2.6-fkw)*(14500/30000)/(.85+.15*(14500/30000))+fkw);near(heating.rows[0].unmetHeating,0);near(heating.rows[0].heatingCop,31000/(BTU_PER_KWH*2.6));
const undersized=simulateEquipment([{...heatRow,heating:62000,heatBalance:62000}],DEFAULT_SCHOOL,newScenario(),heating.selection).rows[0];
near(undersized.deliveredHeating,62000);near(undersized.backupDeliveredHeating,31000);near(undersized.unmetHeating,0);
near(undersized.electricity,2.6+31000/BTU_PER_KWH);
const gas=simulateEquipment([heatRow],DEFAULT_SCHOOL,gasScenario),resistance=simulateEquipment([heatRow],DEFAULT_SCHOOL,resistanceScenario);
for(const r of [gas,resistance]){assert.ok(r.selection);near(r.heatingCapacityBtuHr,14500);near(r.rows[0].fanHeat,1000);near(r.rows[0].fanElectricity,fkw);near(r.rows[0].unmetHeating,0);near(r.rows[0].unmetCooling,0);assert.ok(r.rows[0].enteringWetBulbF!==null);}
near(gas.rows[0].gasTherms,14500/80000);near(gas.rows[0].electricity,fkw);near(resistance.rows[0].electricity,15500/BTU_PER_KWH);
for(const percent of [null,0,101,NaN]){const invalid=simulateEquipment([heatRow],DEFAULT_SCHOOL,{...gasScenario,gasEfficiencyPercent:percent});assert.ok(invalid.error);assert.equal(invalid.rows[0].gasTherms,null);}
const noRh=simulateEquipment([{...heatRow,humidity:null,latentCooling:null,totalCooling:null}],DEFAULT_SCHOOL,gasScenario);near(noRh.rows[0].gasTherms,14500/80000);assert.equal(noRh.rows[0].electricity,null);
const fanOnly={...heatRow,heating:0,heatBalance:-10000,coolBalance:-5000,ventilationCfm:100};
const ventilation=simulateEquipment([fanOnly],DEFAULT_SCHOOL,gasScenario).rows[0];near(ventilation.electricity,fkw);near(ventilation.heatingElectricity,0);near(ventilation.coolingElectricity,0);near(ventilation.gasTherms,0);
const fanInducedRow={...row,heating:0,sensibleCooling:0,latentCooling:0,totalCooling:0,coolBalance:-100,ventilationCfm:100};
const inducedWithCutoff=simulateEquipment([fanInducedRow],DEFAULT_SCHOOL,gasScenario).rows[0];
near(inducedWithCutoff.fanHeat,1000);
assert.equal(inducedWithCutoff.coolingElectricity,0);
near(inducedWithCutoff.unmetCooling,900);
const inducedWithoutCutoff=simulateEquipment([fanInducedRow],{...DEFAULT_SCHOOL,minimumCompressorOnMinutes:0},gasScenario).rows[0];
near(inducedWithoutCutoff.fanHeat,1000);
assert.ok(inducedWithoutCutoff.coolingElectricity>0);
assert.ok(Number.isFinite(inducedWithoutCutoff.unmetCooling));
near(inducedWithoutCutoff.unmetCooling,0);
const scheduled=simulateEquipment([{...fanOnly,occupied:true,ventilationCfm:0}],DEFAULT_SCHOOL,resistanceScenario).rows[0];near(scheduled.electricity,fkw);near(scheduled.fanElectricity,fkw);near(scheduled.coolingElectricity,0);
const offResult=simulateEquipmentModel([{...fanOnly,occupied:false,ventilationCfm:0}],DEFAULT_SCHOOL,resistanceScenario,resistance.selection,{rows:[heatRow],basis:'Occupied design, unoccupied annual hour',metadata:{},error:null});assert.equal(offResult.error,null);const off=offResult.rows[0];near(off.electricity,0);near(off.fanElectricity,0);near(off.fanHeat,0);
const high=simulateEquipment([row],DEFAULT_SCHOOL,{...newScenario(),efficiency:'high'});assert.ok(high.rows[0].coolingElectricity>0);assert.ok(high.rows[0].fanElectricity>0);near(high.rows[0].electricity,high.rows[0].heatingElectricity+high.rows[0].coolingElectricity+high.rows[0].fanElectricity);assert.equal(unitRatingFor({nominal_tons:30,efficiency:'high'}).scaledFromNominalTons,25);
const highHeat=simulateEquipment([heatRow],DEFAULT_SCHOOL,{...newScenario(),efficiency:'high'});assert.ok(highHeat.rows[0].electricity>0);assert.ok(highHeat.rows[0].fanElectricity>0);
const strictScenario={...newScenario(),rangeMode:'strict'};
const coldGap=simulateEquipment([{...heatRow,temperatureF:-9,temperature:celsius(-9)}],DEFAULT_SCHOOL,strictScenario);
near(coldGap.rows[0].electricity,15500/BTU_PER_KWH);near(coldGap.rows[0].unmetHeating,0);near(coldGap.rows[0].heatingCompressorElectricity,0);
assert.equal(coldGap.rows[0].heatPumpCapacityShortfall,null);assert.equal(coldGap.selection.unverifiedHeatingHours,1);assert.equal(coldGap.selection.unverifiedCoolingHours,0);
const coolGap=simulateEquipment([{...row,temperatureF:70,temperature:celsius(70)}],DEFAULT_SCHOOL,strictScenario);assert.equal(coolGap.rows[0].electricity,null);assert.equal(coolGap.selection.provisional,true);
for(const m of COOLING_MODELS){
  const bounded=operatingCoolingPoint(m,70,55,70,'bounded'),boundary=coolingPoint(m,85,61,75);
  assert.ok(bounded.boundaryEstimate);near(bounded.capacityBtuHr,boundary.capacityBtuHr);near(bounded.shr,boundary.shr);
  assert.equal(operatingCoolingPoint(m,70,55,70,'strict'),null);
  assert.equal(operatingCoolingPoint(m,NaN,67,80,'bounded'),null);
  const sourcePoint=operatingCoolingPoint(m,95,67,80,'bounded');assert.equal(sourcePoint.boundaryEstimate,false);near(sourcePoint.normalized,1);
  if(m.nominal_tons===25){
    const diagonal=operatingCoolingPoint(m,125,73,90,'bounded');assert.ok(diagonal.boundaryEstimate);
    near(diagonal.curveOutdoorF,120,1e-7);near(diagonal.curveDryF,87.5,1e-7);
    for(const out of [-40,70,110,140,180])for(const wet of [30,61,67,73,90])for(const dry of [40,75,80,90,120]){
      const p=operatingCoolingPoint(m,out,wet,dry,'bounded');assert.ok(p);assert.ok(coolingPoint(m,p.curveOutdoorF,p.curveWetF,p.curveDryF));
    }
  }
}
for(const h of HEATING_MODELS){const p=operatingHeatingPoint(h,-20,30,'bounded'),edge=heatingPoint(h,-8,40);assert.ok(p.boundaryEstimate);near(p.capacityBtuHr,edge.capacityBtuHr);near(p.powerKw,edge.powerKw);assert.equal(operatingHeatingPoint(h,NaN,70,'bounded'),null);}
const year=Array.from({length:8760},(_,i)=>{const d=new Date(Date.UTC(2025,0,1,i));return {...heatRow,year:2025,month:d.getUTCMonth()+1,day:d.getUTCDate(),hour:d.getUTCHours()};});
const annualGas=simulateEquipment(year,DEFAULT_SCHOOL,gasScenario);assert.equal(annualGas.summary.fullYear,true);near(annualGas.summary.electricity,8760*fkw,1e-5);near(annualGas.summary.gasTherms,8760*14500/80000,1e-5);
const annualCool=simulateEquipment(year.map(r=>({...row,year:r.year,month:r.month,day:r.day,hour:r.hour})),DEFAULT_SCHOOL,newScenario());assert.equal(annualCool.summary.fullYear,true);near(annualCool.summary.electricity,8760*operating.electricity,1e-4);
// Reproduce the reported missing-hour counts without depending on a weather API.
const coverageYear=year.map((r,i)=>({...i<23?{...heatRow,temperatureF:-20,temperature:celsius(-20)}:i<4591?{...row,temperatureF:70,temperature:celsius(70)}:{...fanOnly,ventilationCfm:0},year:r.year,month:r.month,day:r.day,hour:r.hour}));
const strictYear=simulateEquipment(coverageYear,DEFAULT_SCHOOL,strictScenario);
assert.equal(strictYear.summary.unknownHeatingHours,0);assert.equal(strictYear.heatPumpHeatingLimit.unknownHours,23);
assert.equal(strictYear.summary.unknownCoolingHours,4568);assert.equal(strictYear.summary.fullYear,false);
const boundedYear=simulateEquipment(coverageYear,DEFAULT_SCHOOL,newScenario());
assert.equal(boundedYear.summary.fullYear,true);assert.equal(boundedYear.summary.completeHours,8760);assert.equal(boundedYear.summary.unknownHeatingHours,0);assert.equal(boundedYear.summary.unknownCoolingHours,0);
assert.equal(boundedYear.summary.estimatedHeatingHours,23);assert.equal(boundedYear.summary.estimatedCoolingHours,4568);assert.equal(boundedYear.selection.estimatedHeatingHours,23);assert.equal(boundedYear.selection.estimatedCoolingHours,4568);
near(boundedYear.rows[23].coolingCurveOutdoorF,85);assert.notEqual(boundedYear.rows[23].enteringDryBulbF,null);
assert.equal(boundedYear.summary.unmetHeatingHours,0);assert.equal(boundedYear.summary.unmetCoolingHours,0);
const duplicate=[...year];duplicate[1]=duplicate[0];assert.equal(simulateEquipment(duplicate,DEFAULT_SCHOOL,gasScenario).summary.fullYear,false);
for(const result of [hp,gas,resistance]){const exported=parseCsv(equipmentResultsCsv([result===hp?row:heatRow],DEFAULT_SCHOOL,result,'Test','UTC'));assert.equal(exported[0].length,exported[1].length);assert.equal(exported[2].length,exported[3].length);assert.match(exported[1].join(','),/Heat Pump Cooling/);assert.match(exported[2].join(','),/Supply_fan_electricity/);}
const comparison=parseCsv(equipmentComparisonCsv([hp,gas,resistance]));comparison.slice(1).forEach(r=>assert.equal(r.length,comparison[0].length));
const {EquipmentScenarios}=load('components/equipment-scenarios.tsx');
const html=renderToStaticMarkup(createElement(EquipmentScenarios,{choices:[hp.scenario,gasScenario,resistanceScenario],results:[hp,gas,resistance],active:0,onActive:()=>{},onChange:()=>{}}));
assert.match(html,/<option value="campus-chilled-water">Campus Chilled Water<\/option>/);assert.match(html,/required/);assert.match(html,/Heat Pump Cooling \+ Natural Gas Heating/);assert.doesNotMatch(html,/Scenario name|Heating only|COP is still awaiting|type="file"/);assert.match(html,/Supply-fan|supply.fan/);
assert.match(html,/Natural-gas heating efficiency/);assert.doesNotMatch(html,/Air-cooled chiller|Boiler size class|CBLE-4D|Boiler AFUE/);
assert.doesNotMatch(html,/<details|Use defaults|Modify values|flagged source/i);assert.doesNotMatch(html,/Outside supplied|Trane|Precedent|Cooling power and COP available|Boundary estimates included/i);
console.log('Equipment checks passed: source heating fits and nominal power, inferred fans, no double counting, gas/resistance fan heat credit, fan-only ventilation and induced cooling, packaged cooling, derived names, COP, domains, both efficiency families, annual energy, CSVs and rendered controls.');

const campusScenario={...resistanceScenario,cooling:'campus-chilled-water',campusFanWattsPerCfm:1,campusWaterDeltaF:12};
const campusRows=[
  row,
  {...row,sensibleCooling:-50000,coolBalance:50000,latentCooling:-15000,totalCooling:-65000},
  {...row,sensibleCooling:0,coolBalance:0,latentCooling:0,totalCooling:0},
  {...row,sensibleCooling:-200000,coolBalance:200000,latentCooling:-60000,totalCooling:-260000},
  {...row,latentCooling:null,totalCooling:null},
];
const campus=load('lib/equipment-model.ts').simulateEquipment(campusRows,DEFAULT_SCHOOL,campusScenario,undefined,{rows:[{...row,ventilationCfm:4000},heatRow],basis:'Campus design fixture',metadata:{},error:null});
assert.equal(campus.error,null);
assert.equal(campus.selection,null);
const scaledCampusCapacity=530217*4000/14500;
const scaledCampusSensible=414633*4000/14500;
near(campus.campusCooling.capacityBtuHr,scaledCampusCapacity);
near(campus.campusCooling.sensibleCapacityBtuHr,scaledCampusSensible);
const automaticCampusAirflow=load('lib/equipment-model.ts').simulateEquipment(
  [row],DEFAULT_SCHOOL,campusScenario,undefined,{rows:[row,heatRow],basis:'Load-driven airflow fixture',metadata:{},error:null},
);
const sensibleRequiredCfm=Math.ceil(100000/(414633/14500-BTU_PER_KWH/1000));
near(automaticCampusAirflow.campusCooling.supplyCfm,sensibleRequiredCfm);
near(automaticCampusAirflow.rows[0].unmetCooling,0);
const latentDesignRow={...row,latentCooling:-60000};
const latentDrivenAirflow=load('lib/equipment-model.ts').simulateEquipment(
  [latentDesignRow],DEFAULT_SCHOOL,campusScenario,undefined,{rows:[latentDesignRow,heatRow],basis:'Latent airflow fixture',metadata:{},error:null},
);
near(latentDrivenAirflow.campusCooling.supplyCfm,Math.ceil(60000/((530217-414633)/14500)));
near(latentDrivenAirflow.rows[0].unmetCooling,0);
near(campus.campusCooling.designFlowGpm,scaledCampusCapacity/6000);
assert.deepEqual(campus.rows.map(r=>r.supplyCfm),[4000,2000,400,4000,null]);
near(campus.rows[1].fanElectricity,0.5);
near(campus.rows[2].fanElectricity,0.004);
near(campus.rows[2].deliveredCooling,0.004*BTU_PER_KWH);
near(campus.rows[3].unmetCooling,260000+4*BTU_PER_KWH-scaledCampusCapacity);
near(campus.rows[3].unmetLatentBtuHr,60000-(scaledCampusCapacity-scaledCampusSensible));
near(campus.rows[0].electricity,4);
assert.equal(campus.rows[0].coolingStage,null);
assert.equal(campus.rows[4].electricity,null);
assert.equal(campus.summary.completeHours,4);
near(campus.campusCooling.tonHours,campus.rows.slice(0,4).reduce((sum,r)=>sum+r.deliveredCooling,0)/12000);
const campusCsv=parseCsv(equipmentResultsCsv(campusRows,DEFAULT_SCHOOL,campus,'Test','UTC'));
assert.equal(campusCsv[2].at(-1),'Campus_chilled_water_ton_hours');
assert.equal(campusCsv[2].at(-2),'Campus_chilled_water_flow_GPM');
assert.equal(campusCsv[2].at(-3),'Campus_chilled_water_gallons_circulated');
near(Number(campusCsv[3].at(-3)),campus.rows[0].deliveredCooling/100);
assert.equal(campusCsv.at(-1).at(-3),'');
near(campus.campusCooling.gallons,campus.rows.slice(0,4).reduce((sum,r)=>sum+r.deliveredCooling/100,0));
near(Number(campusCsv[3].at(-2)),campus.rows[0].deliveredCooling/6000);
assert.equal(campusCsv.at(-1).at(-2),'');
near(Number(campusCsv[3].at(-1)),campus.rows[0].deliveredCooling/12000);
assert.equal(campusCsv.at(-1).at(-1),'');
const mixedCampusCsv=parseCsv(equipmentComparisonCsv([hp,campus]));
mixedCampusCsv.slice(1).forEach(r=>assert.equal(r.length,mixedCampusCsv[0].length));
near(Number(mixedCampusCsv[2].at(-1)),campus.campusCooling.tonHours);
near(Number(mixedCampusCsv[2].at(-2)),campus.campusCooling.gallons);
const campusHpScenario={...campusScenario,heating:'heat-pump',backupHeating:'resistance',backupSwitchoverF:0};
const campusHpRows=[heatRow,{...heatRow,temperatureF:22,temperature:celsius(22)},{...heatRow,temperatureF:0,temperature:celsius(0)},row];
const campusHpSizing={rows:[row,heatRow],basis:'Campus design fixture',metadata:{},error:null};
const simulateCampusHp=scenario=>load('lib/equipment-model.ts').simulateEquipment(campusHpRows,DEFAULT_SCHOOL,scenario,undefined,campusHpSizing);
const campusHp=simulateCampusHp(campusHpScenario);
assert.equal(campusHp.error,null);
assert.match(scenarioName(campusHpScenario),/^Campus Chilled Water \+ Heat Pump Heating/);
assert.equal(campusHp.selection,null);
assert.ok(campusHp.campusHeatingGroup);
const {bankHeating,dispatchHeating}=load('lib/packaged-bank.ts');
for(const [i,loadRow] of campusHpRows.slice(0,2).entries()){
  const hour=campusHp.rows[i];
  const point=bankHeating([campusHp.campusHeatingGroup],loadRow.temperatureF,hour.enteringDryBulbF,'bounded');
  const operation=dispatchHeating(point,loadRow.heating-hour.fanHeat,DEFAULT_SCHOOL.minimumCompressorOnMinutes);
  near(hour.heatingCompressorElectricity,operation.electricity);
  near(hour.electricity,hour.fanElectricity+hour.heatingElectricity);
  assert.ok(hour.heatingStage);
}
assert.notEqual(campusHp.rows[0].heatingCop,campusHp.rows[1].heatingCop);
near(campusHp.rows[2].heatingCompressorElectricity,0);
near(campusHp.rows[2].backupDeliveredHeating,15500-campusHp.rows[2].fanHeat);
near(campusHp.rows[2].unmetHeating,0);
near(campusHp.rows[3].deliveredCooling,130000+campusHp.rows[3].fanHeat);
const campusHpHtml=renderToStaticMarkup(createElement(EquipmentScenarios,{choices:[campusHpScenario],results:[campusHp],active:0,onActive:()=>{},onChange:()=>{}}));
assert.doesNotMatch(campusHpHtml,/Heat-pump heating COP/);
assert.match(campusHpHtml,/Required backup heat/);
assert.doesNotMatch(campusHpHtml,/chilled-water coil capacity \(BTU\/hr\)/i);
const campusHpExport=parseCsv(equipmentResultsCsv(campusHpRows,DEFAULT_SCHOOL,campusHp,'Test','UTC'));
assert.equal(campusHpExport[3][campusHpExport[2].indexOf('Heating_model')],campusHp.campusHeatingGroup.model.id);
const {CEE497_AHU_SELECTION}=load('lib/equipment.ts');
const selectedCampusScenario={...campusScenario,...CEE497_AHU_SELECTION,heating:'gas'};
const selectedCampusRows=[row,{...heatRow,heating:65000},{...row,latentCooling:-130000,totalCooling:-230000}];
const selectedCampusSizing={...campusHpSizing,rows:[{...row,ventilationCfm:14500},heatRow]};
const selectedCampus=load('lib/equipment-model.ts').simulateEquipment(selectedCampusRows,DEFAULT_SCHOOL,selectedCampusScenario,undefined,selectedCampusSizing);
assert.equal(selectedCampus.error,null);
near(selectedCampus.heatingCapacityBtuHr,211851);
near(selectedCampus.campusCooling.supplyCfm,14500);
near(selectedCampus.campusBoilerWater.deltaF,20.8);
near(selectedCampus.campusBoilerWater.designFlowGpm,211851/(500*20.8));
assert.ok(selectedCampus.campusBoilerWater.gallons>0);
const boilerWaterExport=parseCsv(equipmentResultsCsv(selectedCampusRows,DEFAULT_SCHOOL,selectedCampus,'Test','UTC'));
near(Number(boilerWaterExport[4][boilerWaterExport[2].indexOf('Boiler_avg_hot_water_flow_GPM')]),selectedCampus.rows[1].campusBoilerCoilOutput/(500*20.8));
const doubledDeltaBoiler=load('lib/equipment-model.ts').simulateEquipment(
  selectedCampusRows,DEFAULT_SCHOOL,{...selectedCampusScenario,campusBoilerWaterDeltaF:41.6},undefined,selectedCampusSizing,
);
near(doubledDeltaBoiler.campusBoilerWater.designFlowGpm,selectedCampus.campusBoilerWater.designFlowGpm/2);
near(doubledDeltaBoiler.campusBoilerWater.gallons,selectedCampus.campusBoilerWater.gallons/2);
near(doubledDeltaBoiler.summary.gasTherms,selectedCampus.summary.gasTherms);
const halfAirflowBoiler=load('lib/equipment-model.ts').simulateEquipment(
  [{...heatRow,heating:200000}],DEFAULT_SCHOOL,selectedCampusScenario,undefined,{...campusHpSizing,rows:[{...row,ventilationCfm:7250},heatRow]},
);
near(halfAirflowBoiler.heatingCapacityBtuHr,105925.5);
near(halfAirflowBoiler.campusCooling.supplyCfm,7250);
near(halfAirflowBoiler.rows[0].deliveredHeating-halfAirflowBoiler.rows[0].fanHeat,105925.5);
const selectedBoilerHtml=renderToStaticMarkup(createElement(EquipmentScenarios,{choices:[selectedCampusScenario],results:[selectedCampus],active:0,onActive:()=>{},onChange:()=>{}}));
assert.doesNotMatch(selectedBoilerHtml,/Boiler-fed hot-water coil capacity \(BTU\/hr\)/i);
assert.match(selectedBoilerHtml,/Boiler hot-water ΔT/);
assert.doesNotMatch(selectedBoilerHtml,/Maximum supply airflow \(CFM\)/i);
near(selectedCampus.campusCooling.capacityBtuHr,530217);
near(selectedCampus.campusCooling.designFlowGpm,530217/6000);
near(selectedCampus.rows[0].supplyCfm,14500);
near(selectedCampus.rows[0].fanElectricity,10.8);
near(selectedCampus.rows[0].campusReturnFanElectricity,7.8);
near(selectedCampus.rows[0].electricity,18.6);
near(selectedCampus.rows[0].fanHeat,10.8*BTU_PER_KWH);
near(selectedCampus.rows[2].unmetLatentBtuHr,130000-(530217-414633));
const selectedHp=simulateCampusHp({...campusHpScenario,...CEE497_AHU_SELECTION});
assert.ok(selectedHp.campusHeatingGroup);
assert.equal(selectedHp.error,null);
console.log('Campus chilled water checks passed: variable airflow, cubic fan power, fan heat, design coil limits, missing loads, water flow and CSVs.');

const {AnalysisAssumptions}=load('components/analysis-assumptions.tsx');
const buildingHtml=renderToStaticMarkup(createElement(AnalysisAssumptions,{school:DEFAULT_SCHOOL,onSchool:()=>{}}));
assert.match(buildingHtml,/<section class="analysis-assumptions"/);
assert.match(buildingHtml,/<details class="assumption-section"><summary>Indoor conditions<\/summary>/);
assert.match(buildingHtml,/id="input-thermostatDeadbandF"[^>]*value="2"/);
assert.match(buildingHtml,/id="input-unoccupiedDeadbandF"[^>]*value="5"/);
assert.doesNotMatch(buildingHtml,/Use defaults|Modify values|class="assumptions-values" disabled/);
// Geometry is editable through the existing building panel and carried into
// equipment sizing and exported metadata, rather than being display-only.
for(const key of ['floorAreaFt2','stories','ceilingFt']) assert.equal((buildingHtml.match(new RegExp(`id="input-${key}"`,'g'))||[]).length,1);
assert.match(buildingHtml,/Total conditioned floor area/); assert.match(buildingHtml,/Number of floors/);
const customAreaHtml=renderToStaticMarkup(createElement(AnalysisAssumptions,{school:{...DEFAULT_SCHOOL,floorAreaFt2:10000,stories:1},onSchool:()=>{}}));
assert.doesNotMatch(customAreaHtml,/class="assumptions-values" disabled/);
assert.match(customAreaHtml,/id="input-floorAreaFt2"[^>]*value="10000"/);
const smallBuilding={...DEFAULT_SCHOOL,floorAreaFt2:1000,stories:1,people:0,infiltrationAch:0,ventilationArea:0,ventilationPerson:0,lightingW:0,equipmentW:0};
const smallWeather=[{year:2025,month:1,day:7,hour:12,minute:0,temperature:celsius(20),humidity:0,dhi:0,dni:0,ghi:0}];
const smallLoads=simulateSchool(smallWeather,smallBuilding),largerBuilding={...smallBuilding,floorAreaFt2:2000};
const largerLoads=simulateSchool(smallWeather,largerBuilding);
const smallGas=simulateEquipment(smallLoads,smallBuilding,gasScenario);
const largerGas=simulateEquipment(largerLoads,largerBuilding,gasScenario);
assert.ok(largerLoads[0].heating>smallLoads[0].heating);
near(largerGas.heatingCapacityBtuHr-smallGas.heatingCapacityBtuHr,largerLoads[0].heating-smallLoads[0].heating);
const sizeExport=parseCsv(equipmentResultsCsv(smallLoads,smallBuilding,smallGas,'Test','UTC'));
assert.equal(sizeExport[1][sizeExport[0].indexOf('Floor_area_ft2')],'1000');
assert.equal(sizeExport[1][sizeExport[0].indexOf('Number_of_floors')],'1');

// Hourly readouts expose the same operating profile used for energy, and survive CSV export.
const { hourlyOperation }=load('lib/hourly-operation.ts');
const { zonedSystemOperation }=load('lib/equipment-staging.ts');
const cyclingReadout=hourlyOperation([{model:'test',count:2,staging:zonedSystemOperation(25,100,2,[.5,1])}]);
assert.equal(cyclingReadout.onMinutes,'16.9');
assert.equal(cyclingReadout.derate,'0.8875');
assert.match(cyclingReadout.stage,/Stage 1 .*16.9 min/);
const sharedReadout=hourlyOperation([{model:'test',count:2,staging:zonedSystemOperation(150,100,2,[.5,1])}]);
assert.equal(sharedReadout.onMinutes,'60.0');
assert.equal(sharedReadout.derate,'1.0000');
assert.match(sharedReadout.stage,/Stage 1 .*30.0 min.*Stage 2 .*30.0 min/);
const mixedReadout=hourlyOperation([
 {model:'small',count:2,staging:zonedSystemOperation(25,100,2,[.5,1])},
 {model:'large',count:1,staging:zonedSystemOperation(100,100,1,[1])}
]);
assert.match(mixedReadout.onMinutes,/2 × small: 16.9; 1 × large: 60.0/);
assert.equal(operating.fanOnMinutes,60);
assert.equal(ventilation.fanOnMinutes,60);
assert.equal(scheduled.fanOnMinutes,60);
assert.equal(off.fanOnMinutes,0);
assert.equal(ventilation.coolingStage,'Off');
assert.equal(gas.rows[0].heatingDerate,'1.0000');
assert.equal(gas.rows[0].heatingOnMinutes,(gas.rows[0].boilerRuntimeFraction*60).toFixed(1));
assert.equal(resistance.rows[0].heatingStage,null);
assert.equal(operating.heatingStage,'Off');
assert.ok(operating.coolingStage);

for(const result of [hp,gas,resistance]){
 const exported=parseCsv(equipmentResultsCsv([result===hp?row:heatRow],DEFAULT_SCHOOL,result,'Test','UTC'));
 const header=exported[2],data=exported[3],cell=name=>data[header.indexOf(name)];
 assert.equal(header.length,data.length);
 assert.equal(new Set(header).size,header.length);
 assert.ok(!header.includes('Heating_stage_and_minutes'));
 assert.ok(!header.includes('Cooling_stage_and_minutes'));
 assert.equal(cell('Supply_fan_on_minutes'),String(result.rows[0].fanOnMinutes??''));
 for(const name of header.filter(h=>/_(stage_\d+_minutes_per_unit|on_minutes_per_unit|off_minutes_per_unit|runtime_fraction|cycling_PLF)$/.test(h))){
  const value=cell(name);assert.ok(value===''||Number.isFinite(Number(value)),`${name}: ${value}`);
 }
 if(result===gas){near(Number(cell('Heating_stage_1_minutes_per_unit')),60*result.rows[0].boilerRuntimeFraction);near(Number(cell('Heating_cycling_PLF')),1);}
 if(result===resistance)assert.equal(cell('Heating_on_minutes_per_unit'),'');
}

// Exercise the full CSV with a mixed bank whose stages and duty profiles differ.
const smallModel=COOLING_MODELS.find(m=>m.efficiency==='standard'&&m.nominal_tons===3);
const largeModel=COOLING_MODELS.find(m=>m.efficiency==='standard'&&m.nominal_tons===6);
const mixedGroups=[{model:smallModel,heatingModel:heatingModelFor(smallModel),count:2},{model:largeModel,heatingModel:heatingModelFor(largeModel),count:1}];
const mixedResult={...hp,error:null,selection:{...hp.selection,groups:mixedGroups,count:3},rows:[{...hp.rows[0],heatingElectricity:0,coolingElectricity:1,groupPerformance:JSON.stringify({cooling:[
 {model:smallModel.id,staging:zonedSystemOperation(50,100,2,[1])},
 {model:largeModel.id,staging:zonedSystemOperation(50,100,1,[.34,.66,1])}
]})}]};
const mixedCsv=parseCsv(equipmentResultsCsv([row],DEFAULT_SCHOOL,mixedResult,'Test','UTC'));
const mixedHeader=mixedCsv[2],mixedData=mixedCsv[3],mixedCell=name=>mixedData[mixedHeader.indexOf(name)];
assert.equal(mixedHeader.length,mixedData.length);
assert.equal(mixedCell('Cooling_group_1_model'),smallModel.id);
assert.equal(mixedCell('Cooling_group_2_model'),largeModel.id);
near(Number(mixedCell('Cooling_group_1_unit_count')),2);
near(Number(mixedCell('Cooling_group_1_stage_1_capacity_percent')),100);
near(Number(mixedCell('Cooling_group_1_stage_1_minutes_per_unit')),60*.25/.8875);
near(Number(mixedCell('Cooling_group_1_cycling_PLF')),.8875);
near(Number(mixedCell('Cooling_group_2_stage_1_minutes_per_unit')),30);
near(Number(mixedCell('Cooling_group_2_stage_2_minutes_per_unit')),30);
near(Number(mixedCell('Cooling_group_2_stage_3_minutes_per_unit')),0);
near(Number(mixedCell('Cooling_group_2_cycling_PLF')),1);
for(const [mode,stageCounts] of [['Heating',[1,3]],['Cooling',[1,3]]])for(let i=0;i<stageCounts.length;i++){
 const prefix=`${mode}_group_${i+1}`,on=Number(mixedCell(`${prefix}_on_minutes_per_unit`)),off=Number(mixedCell(`${prefix}_off_minutes_per_unit`));
 near(on+off,60);
 near(on,Array.from({length:stageCounts[i]},(_,j)=>Number(mixedCell(`${prefix}_stage_${j+1}_minutes_per_unit`))).reduce((a,b)=>a+b,0));
 near(Number(mixedCell(`${prefix}_runtime_fraction`)),on/60);
 if(mode==='Heating'){near(on,0);near(off,60);}
}
// Missing operation and scenario errors leave numeric times blank, not zero.
for(const changes of [{coolingElectricity:null},{groupPerformance:'invalid JSON'}]){
 const invalid={...mixedResult,rows:[{...mixedResult.rows[0],...changes}]};
 const csv=parseCsv(equipmentResultsCsv([row],DEFAULT_SCHOOL,invalid,'Test','UTC'));
 assert.equal(csv[3][csv[2].indexOf('Cooling_group_1_stage_1_minutes_per_unit')],'');
 assert.equal(csv[3][csv[2].indexOf('Cooling_group_2_cycling_PLF')],'');
}
const failedCsv=parseCsv(equipmentResultsCsv([row],DEFAULT_SCHOOL,{...mixedResult,error:'Unavailable selection'},'Test','UTC'));
assert.equal(failedCsv[3][failedCsv[2].indexOf('Heating_group_1_off_minutes_per_unit')],'');
// Full-output four-stage units spend all 60 minutes in their highest stage.
const fourStageModel=COOLING_MODELS.find(m=>m.efficiency==='standard'&&m.nominal_tons===20);
const fourStageResult={...mixedResult,selection:{...mixedResult.selection,groups:[{model:fourStageModel,heatingModel:heatingModelFor(fourStageModel),count:1}],count:1},rows:[{...mixedResult.rows[0],groupPerformance:JSON.stringify({cooling:[{model:fourStageModel.id,staging:zonedSystemOperation(100,100,1,[.24,.36,.64,1])}]})}]};
const fourCsv=parseCsv(equipmentResultsCsv([row],DEFAULT_SCHOOL,fourStageResult,'Test','UTC'));
for(let stage=1;stage<=4;stage++)near(Number(fourCsv[3][fourCsv[2].indexOf(`Cooling_stage_${stage}_minutes_per_unit`)]),stage===4?60:0);
console.log('Hourly operation checks passed: numeric CSV stage times, unrounded cycling, mixed groups, time conservation, idle/unknown/error states, four stages, boiler and fan runtime.');
