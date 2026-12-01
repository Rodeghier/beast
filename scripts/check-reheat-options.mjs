/** Independent source-fit, fan-law, air/moisture and reheat regression checks. */
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const root=fileURLToPath(new URL('../',import.meta.url)),require=createRequire(import.meta.url),cache=new Map();
function load(path){
  let file=resolve(root,path);if(!existsSync(file))file+=existsSync(file+'.tsx')?'.tsx':'.ts';
  if(file.endsWith('.json'))return JSON.parse(readFileSync(file,'utf8'));
  if(cache.has(file))return cache.get(file).exports;
  const loaded={exports:{}};cache.set(file,loaded);
  const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,esModuleInterop:true}});
  const localRequire=name=>name.startsWith('@/')?load(name.slice(2)):name.startsWith('.')?load(resolve(dirname(file),name)):require(name);
  new Function('require','module','exports',outputText)(localRequire,loaded,loaded.exports);return loaded.exports;
}
const {DEFAULT_SCHOOL,simulateSchool,celsius}=load('lib/school.ts');
const {newScenario}=load('lib/equipment.ts');
const {COOLING_MODELS}=load('lib/packaged-cooling.ts');
const {variableFanModel}=load('lib/variable-fan.ts');
const {solveVariableAirside}=load('lib/variable-airside.ts');
const {heatingModelFor}=load('lib/packaged-heating.ts');
const {simulateEquipment,equipmentResultsCsv}=load('lib/equipment-model.ts');
const {parseCsv}=load('lib/csv.ts');
const {EquipmentScenarios}=load('components/equipment-scenarios.tsx');
const near=(a,b,t=1e-6)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=t,`${a} != ${b}`);
const school={...DEFAULT_SCHOOL,floorAreaFt2:10000,stories:1,people:50,ventilationPerson:10,ventilationArea:.12,lightingW:.9,equipmentW:.6};
const raw=(temperatureF,rh,extra={})=>({year:2025,month:5,day:5,hour:12,minute:0,temperature:celsius(temperatureF),humidity:rh,dhi:0,dni:0,ghi:0,...extra});
const rows=simulateSchool([raw(90,55),raw(72,85),raw(65,85),raw(20,60,{month:1,day:7}),raw(68,20)],school);
const model=COOLING_MODELS.find(m=>m.efficiency==='standard'&&m.nominal_tons===10);
const groups=[{model,heatingModel:heatingModelFor(model),count:3}];

const {mhgrhPoint}=load('lib/mhgrh.ts');
const data=load('lib/data/mhgrh.json');
for(const p of data.points){
  const nominal=p[1],efficiency=p[0]===80?'high':'standard';
  const point=mhgrhPoint({nominal_tons:nominal,efficiency},p[2],p[5],p[4],p[3],'strict');
  assert.ok(point);near(point.maxRiseF,p[9]-p[7],1e-8);near(point.minRiseF,p[8]-p[6],1e-8);
}
assert.equal(mhgrhPoint(model,80,55,70,4000,'strict'),null);
assert.equal(mhgrhPoint(model,65,55,70,2999),null);
assert.ok(mhgrhPoint(model,80,65,80,4000).boundaryEstimate);
const sizing={rows,error:null,metadata:{}},prepared={groups,count:3,totalTons:30,supplyCfm:3*variableFanModel(model).referenceCfm,referenceCoolingBtuHr:360000,referenceHeatingBtuHr:360000,verifiedCoolingHours:5,estimatedCoolingHours:0,unverifiedCoolingHours:0,verifiedHeatingHours:5,unverifiedHeatingHours:0,rangeMode:'bounded',heatingAirflowApproximation:true,includesHeatPumpHeating:true,provisional:true,optimizationComplete:false,basis:'Fixture',designLoading:{heating:0,sensibleCooling:0,latentCooling:0,ventilation:0}};
for(const airflowMode of ['variable','fixed']){
  const scenario={...newScenario(),backupSwitchoverF:30,airflowMode};
  const result=simulateEquipment(rows,school,scenario,prepared,sizing);assert.equal(result.error,null);
  assert.ok(result.rows.some(r=>r.reheatNeed>0));
  for(const h of result.rows){
    assert.ok(h.electricity!==null,h.status);near(h.electricity,h.heatingElectricity+h.coolingElectricity+h.fanElectricity);
    near(h.supplyCfm,h.returnAirCfm+h.actualOutdoorAirCfm);
    near(h.reheatNeed,h.reheatDelivered+h.unmetReheat);
    if(airflowMode==='fixed')near(h.supplyCfm,prepared.supplyCfm);
    near(h.reheatElectricity,0);near(h.reheatGasTherms,0);
    const details=JSON.parse(h.groupPerformance).cooling;
    assert.ok(h.reheatDelivered<=details.reduce((s,d)=>s+d.recoveryCapacity,0)+1e-6);
  }
  const html=renderToStaticMarkup(createElement(EquipmentScenarios,{choices:[scenario],results:[result],active:0,onActive:()=>{},onChange:()=>{}}));
  assert.match(html,/MHGRH/);assert.match(html,/Constant airflow/);assert.doesNotMatch(html,/<select[^>]*-reheat|NG reheat efficiency|Reheat . required/);
  const csv=parseCsv(equipmentResultsCsv(rows,school,result,'Test','Local'));assert.equal(csv[1][csv[0].indexOf('Reheat_fuel')],'mhgrh');
  const humidHeating={...rows[1],heating:100000,coolBalance:-100000,heatTransfer:0,occupants:1000};
  const simultaneous=simulateEquipment([humidHeating],school,scenario,prepared,sizing).rows[0];
  assert.ok(simultaneous.coolingElectricity>0&&simultaneous.backupDeliveredHeating>0,simultaneous.status);
  near(simultaneous.heatingCompressorElectricity,0);
  near(simultaneous.deliveredHeating,humidHeating.heating);near(simultaneous.unmetHeating,0);
  near(simultaneous.reheatNeed,simultaneous.reheatDelivered+simultaneous.unmetReheat);
  const usefulRecovery=humidHeating.heating-simultaneous.fanHeat-simultaneous.backupDeliveredHeating;
  near(simultaneous.supplyDryF,simultaneous.coilLeavingDryF+
    (simultaneous.fanHeat+simultaneous.backupDeliveredHeating+simultaneous.reheatDelivered)/(1.08*simultaneous.supplyCfm));
  assert.ok(usefulRecovery>=0&&usefulRecovery<=simultaneous.reheatDelivered);
}
const full=solveVariableAirside(groups,rows[0],school,'bounded',true,{airflowMode:'fixed'});
for(const d of full.details)if(d.staging.fullUnits>0)assert.ok(d.recoveryCapacity>0);
const overloaded=solveVariableAirside(groups,{...rows[0],occupants:1000000},school,'bounded',true,{airflowMode:'fixed'});
assert.ok(overloaded.details.every(d=>d.staging.fullUnits===d.count&&d.recoveryCapacity>0),'Full compressor output must still provide recovered heat');
const constantSized=simulateEquipment(rows,school,{...newScenario('resistance'),airflowMode:'fixed'},undefined,sizing);
assert.equal(constantSized.error,null);assert.ok(constantSized.selection);
assert.ok(constantSized.rows.every(h=>h.unmetCooling<=1&&h.unmetVentilationCfm===0));
// Obsolete scenario fields cannot override recovered reheat.
const oldScenario={...newScenario(),airflowMode:'fixed',reheatOption:'natural-gas',reheatGasEfficiencyPercent:0};
const oldResult=simulateEquipment(rows,school,oldScenario,prepared,sizing);
assert.equal(oldResult.error,null);
assert.deepEqual(oldResult.rows,simulateEquipment(rows,school,{...newScenario(),airflowMode:'fixed'},prepared,sizing).rows);
assert.equal(newScenario('gas').cooling,'heat-pump');
console.log('PASS: 2340 table knots, range limits, MHGRH in both airflow modes, recovery limits, energy accounting, CSV and fixed reheat display.');
