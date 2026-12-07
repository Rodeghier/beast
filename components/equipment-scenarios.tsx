"use client";

/**
 * EQUIPMENT INPUTS AND SELECTION DISPLAY. Selects types/family and displays
 * results supplied by the parent. onChange sends user choices back to page.tsx;
 * this component does not independently size units or calculate energy.
 */

import { useId } from "react";
import { CEE497_AHU_SELECTION, MAX_EQUIPMENT_COMPARISONS, campusHeatingCop, gasHeatingEfficiency, heatPumpHeatingLimitLabel, scenarioName, EQUIPMENT_NAMES, type EquipmentScenario, type HeatingEquipment, type BackupHeating } from "@/lib/equipment";
import { BTU_PER_TON_HOUR } from "@/lib/equipment-model";
import { compressorStages, minimumModulatingCapacity } from "@/lib/precedent-stages";
import { selectionGroupsLabel } from "@/lib/packaged-bank";
import type { EquipmentResult } from "@/lib/equipment-model";
function EquipmentEditor({value,onChange}:{value:EquipmentScenario;onChange:(v:EquipmentScenario)=>void}) {
 const id=useId();
 const campus=value.cooling==="campus-chilled-water";
 return <>
  <fieldset className="equipment-fields"><legend className="sr-only">Equipment choices</legend>
  <label htmlFor={`${id}-cooling`}>Cooling equipment<select id={`${id}-cooling`} value={value.cooling??"packaged"} onChange={e=>{
    const cooling=e.target.value as EquipmentScenario["cooling"];
    const defaults=cooling==="campus-chilled-water"&&value.campusSupplyCfm===undefined?CEE497_AHU_SELECTION:{};
    onChange({...defaults,...value,cooling});
  }}><option value="packaged">{EQUIPMENT_NAMES["heat-pump"]}</option><option value="campus-chilled-water">Campus Chilled Water</option></select></label>
  <label htmlFor={`${id}-heating`}>Heating equipment<select id={`${id}-heating`} value={value.heating} onChange={e=>onChange({...value,heating:e.target.value as HeatingEquipment})}>{Object.entries(EQUIPMENT_NAMES).map(([key,name])=><option key={key} value={key}>{campus&&key==="heat-pump"?"Heat Pump":name}</option>)}</select></label>
  {campus?<><label>Maximum supply airflow (CFM)<input type="number" min="1" step="any" required value={value.campusSupplyCfm??""} onChange={e=>onChange({...value,campusSupplyCfm:Number.isFinite(e.target.valueAsNumber)?e.target.valueAsNumber:null})}/></label>
    <label>Design supply fan power (W/CFM)<input type="number" min="0.001" step="any" required value={value.campusFanWattsPerCfm??""} onChange={e=>onChange({...value,campusFanWattsPerCfm:Number.isFinite(e.target.valueAsNumber)?e.target.valueAsNumber:null})}/></label>
    <label>Design return/exhaust fan power (kW)<input type="number" min="0" step="any" value={value.campusReturnFanKw??""} onChange={e=>onChange({...value,campusReturnFanKw:Number.isFinite(e.target.valueAsNumber)?e.target.valueAsNumber:null})}/></label>
    <label>Chilled-water ΔT (°F)<input type="number" min="0.001" step="any" required value={value.campusWaterDeltaF??""} onChange={e=>onChange({...value,campusWaterDeltaF:Number.isFinite(e.target.valueAsNumber)?e.target.valueAsNumber:null})}/><small>Return water temperature minus supply water temperature.</small></label>
    {value.heating==="heat-pump"&&<label>Heat-pump heating COP<input type="number" min="0.001" step="any" required value={campusHeatingCop(value)??""} onChange={e=>onChange({...value,campusHeatingCop:Number.isFinite(e.target.valueAsNumber)?e.target.valueAsNumber:null})}/><small>BEAST uses this constant COP and sizes heating to the occupied design peak after fan heat credit.</small></label>}
    <label>Total chilled-water coil capacity (BTU/hr)<input type="number" min="1" step="any" value={value.campusCoolingCapacityBtuHr??""} onChange={e=>onChange({...value,campusCoolingCapacityBtuHr:Number.isFinite(e.target.valueAsNumber)?e.target.valueAsNumber:null})}/><small>Leave blank to size from the occupied design load.</small></label>
    {value.campusCoolingCapacityBtuHr!=null&&<label>Sensible chilled-water coil capacity (BTU/hr)<input type="number" min="1" max={value.campusCoolingCapacityBtuHr} step="any" value={value.campusSensibleCapacityBtuHr??""} onChange={e=>onChange({...value,campusSensibleCapacityBtuHr:Number.isFinite(e.target.valueAsNumber)?e.target.valueAsNumber:null})}/><small>The remaining capacity serves latent load.</small></label>}
    {value.heating==="gas"&&<label>Boiler-fed hot-water coil capacity (BTU/hr)<input type="number" min="1" step="any" value={value.campusHeatingCapacityBtuHr??""} onChange={e=>onChange({...value,campusHeatingCapacityBtuHr:Number.isFinite(e.target.valueAsNumber)?e.target.valueAsNumber:null})}/><small>Leave blank to size from the occupied design load.</small></label>}
    <p className="scenario-description">Initial equipment values come from the CEE497 AHU-1 selection. The fans vary with load and scheduled ventilation.</p>
  </>:<>
  {value.stage!=="variable"&&<label htmlFor={`${id}-family`}>Heat-pump efficiency family<select id={`${id}-family`} value={value.efficiency} onChange={e=>onChange({...value,efficiency:e.target.value as EquipmentScenario["efficiency"]})}><option value="standard">Standard efficiency</option><option value="high">High efficiency</option></select></label>}
  <label htmlFor={`${id}-stage`}>Stage<select id={`${id}-stage`} value={value.stage} onChange={e=>onChange({...value,stage:e.target.value as EquipmentScenario["stage"]})}><option value="automatic">Automatic</option><option value="single">Single-stage</option><option value="multi">Multi-stage</option><option value="variable">Variable Speed Compressor</option></select><small>BEAST selects the equipment size from the loads. Supply-fan operation follows the selected airflow mode independently of compressor stages.</small></label>
    <label htmlFor={`${id}-airflow`}>Airflow — required<select id={`${id}-airflow`} required value={value.airflowMode??"variable"} onChange={e=>onChange({...value,airflowMode:e.target.value as EquipmentScenario["airflowMode"]})}><option value="variable">Variable airflow</option><option value="fixed">Constant airflow</option></select></label>
    <p className="scenario-description"><strong>Modulating hot gas reheat (MHGRH)</strong> uses heat recovered during cooling. BEAST reports any reheat demand beyond available recovery.</p>
    <p className="scenario-description">The airside economizer admits extra outdoor air for cooling when it is cooler and no more humid than return air by humidity ratio.</p>
  </>}
  </fieldset>
  {!campus&&value.heating==="heat-pump"&&<fieldset className="equipment-fields"><legend>Required backup heat</legend>
    <label htmlFor={`${id}-backup`}>Backup heating source<select id={`${id}-backup`} required value={value.backupHeating??""} onChange={e=>onChange({...value,backupHeating:(e.target.value||null) as BackupHeating|null})}><option value="" disabled>Select backup heat</option><option value="resistance">Electric resistance</option><option value="gas">Natural gas</option></select></label>
    <label htmlFor={`${id}-switchover`}>Switchover outdoor temperature — °F<input id={`${id}-switchover`} required type="number" step="any" placeholder="Enter temperature" value={value.backupSwitchoverF??""} onChange={e=>onChange({...value,backupSwitchoverF:e.target.value===""||!Number.isFinite(e.target.valueAsNumber)?null:e.target.valueAsNumber})}/></label>
    {value.backupHeating==="gas"&&<label htmlFor={`${id}-backup-efficiency`}>Backup natural-gas heating efficiency — %<input id={`${id}-backup-efficiency`} required type="number" min="0.1" max="100" step="any" placeholder="Enter efficiency" value={value.backupGasEfficiencyPercent??""} onChange={e=>onChange({...value,backupGasEfficiencyPercent:e.target.value===""||!Number.isFinite(e.target.valueAsNumber)?null:e.target.valueAsNumber})}/></label>}
    <p className="scenario-description">Backup heat covers the remaining hourly heating load at any outdoor temperature. At or below switchover, the heat pump is off for heating and backup serves the full load after fan heat. Backup energy is included in totals.</p>
  </fieldset>}
  {value.heating==="gas"&&<label htmlFor={`${id}-efficiency`}>Natural-gas heating efficiency (%)<input id={`${id}-efficiency`} required type="number" min="0.1" max="100" step="any" value={gasHeatingEfficiency(value)??""} onChange={e=>onChange({...value,largeBoilerEfficiencyPercent:undefined,gasEfficiencyPercent:Number.isFinite(e.target.valueAsNumber)?e.target.valueAsNumber:null})}/></label>}
 </>;
}
export function EquipmentScenarios({choices,onChange,results=[],active,onActive,onAdd,onRemove,onDownload,showCoolingReferences=false}:{choices:EquipmentScenario[];onChange:(i:number,v:EquipmentScenario)=>void;results?:EquipmentResult[];active:number;onActive:(i:number)=>void;onAdd?:()=>void;onRemove?:(i:number)=>void;onDownload?:()=>void;showCoolingReferences?:boolean;}) {
 return <section className="equipment-scenarios" aria-label="Equipment scenarios"><h3>Equipment comparison</h3><p>Configure one combination to run an analysis. Add alternatives when you want to compare more setups.</p>
 {onAdd&&<button type="button" className="button secondary add-curve" disabled={choices.length>=MAX_EQUIPMENT_COMPARISONS} onClick={onAdd}>Add equipment combination ({choices.length}/{MAX_EQUIPMENT_COMPARISONS})</button>}
 <div className="scenario-grid">{choices.map((choice,i)=>{const result=results[i],s=result?.selection;return <div className="scenario-card equipment-editor" key={i}><div className="scenario-title"><h4>{scenarioName(choice)}</h4>{onRemove&&choices.length>1&&<button type="button" className="button text-button" onClick={()=>onRemove(i)}>Remove</button>}</div>
 <EquipmentEditor value={choice} onChange={v=>onChange(i,v)}/>
 {result?.campusCooling?.capacityBtuHr!=null&&<div className="equipment-selection">
    <strong>{(result.campusCooling.capacityBtuHr/BTU_PER_TON_HOUR).toLocaleString(undefined,{maximumFractionDigits:1})} tons {choice.campusCoolingCapacityBtuHr!=null?"selected":"design"} coil capacity</strong>
    {result.campusCooling.designFlowGpm!==null&&<p>Design chilled-water flow {result.campusCooling.designFlowGpm.toLocaleString(undefined,{maximumFractionDigits:1})} GPM.</p>}
    <p>Campus chilled water {result.campusCooling.tonHours?.toLocaleString(undefined,{maximumFractionDigits:1})??"—"} ton-hours{result.summary.fullYear?" for the year":" across available hours"}.</p>
    {result.campusCooling.gallons!==null&&<p><strong>{result.campusCooling.gallons.toLocaleString(undefined,{maximumFractionDigits:0})} gallons</strong> of chilled water circulated{result.summary.fullYear?" for the year":" across available hours"}.</p>}
    {result.summary.fanElectricity!==null&&<p>Supply fan {result.summary.fanElectricity.toLocaleString(undefined,{maximumFractionDigits:1})} kWh across available hours.</p>}
    {result.campusCooling.returnFanKwh!==null&&result.campusCooling.returnFanKwh>0&&<p>Return/exhaust fan {result.campusCooling.returnFanKwh.toLocaleString(undefined,{maximumFractionDigits:1})} kWh across available hours.</p>}
  </div>}
 {result&&choice.heating==="heat-pump"&&result.backupHeatingCapacityBtuHr!==null&&<div className="equipment-selection">
   <strong>{(result.backupHeatingCapacityBtuHr/1000).toLocaleString(undefined,{maximumFractionDigits:1})} MBh backup heater output</strong>
   <p>Sized to the greater of ASHRAE design heating demand after fan heat and peak simulated backup demand.</p>
   {!result.error&&<p><strong>Warmest heat-pump capacity shortfall</strong><br/>{heatPumpHeatingLimitLabel(result.heatPumpHeatingLimit)}. Based on full heat-pump output and hourly zone loads before backup or compressor controls.</p>}
 </div>}
 {s&&<div className="equipment-selection"><strong>{selectionGroupsLabel(s)} cooling units</strong><p>{s.totalTons.toLocaleString()} nominal tons total · {s.supplyCfm.toLocaleString()} maximum CFM · {s.count} units</p><ul>{s.groups.map(g=><li key={g.model.id}>{g.count} × {g.model.nominal_tons} ton · {minimumModulatingCapacity(g.model,"cooling")!==null?"15–100% cooling modulation":`${compressorStages(g.model.efficiency,g.model.nominal_tons).map(v=>`${Math.round(v*100)}%`).join(" / ")} cooling stages`}{choice.heating==="heat-pump"&&minimumModulatingCapacity(g.model,"heating")!==null&&" · 15–100% heating modulation"}</li>)}</ul>
 {!!s.unverifiedCoolingHours&&<p className="model-error" role="status"><strong>Ignored unavailable cooling design checks:</strong> {s.unverifiedCoolingHours.toLocaleString()} cooling hours were excluded from sizing. Review exported coverage and annual unmet loads.</p>}
 {!!s.unverifiedHeatingHours&&choice.heating==="heat-pump"&&<p role="status">Heating performance could not be evaluated for {s.unverifiedHeatingHours.toLocaleString()} design hours. Heating is diagnostic only.</p>}
 {result&&result.rows.some(r=>(r.unmetVentilationCfm??0)>0)&&<p role="status">Requested ventilation exceeds installed supply airflow during {result.rows.filter(r=>(r.unmetVentilationCfm??0)>0).length.toLocaleString()} simulated hours. Peak airflow shortfall: {Math.max(...result.rows.map(r=>r.unmetVentilationCfm??0)).toLocaleString(undefined,{maximumFractionDigits:0})} CFM. Mixed air is capped at 100% outdoor air; ventilation thermal loads are retained.</p>}
 </div>}
 {result&&(choice.heating!=="heat-pump"||result.campusCooling)&&result.heatingCapacityBtuHr!==null&&<p className="equipment-selection"><strong>{(result.heatingCapacityBtuHr/1000).toLocaleString(undefined,{maximumFractionDigits:1})} MBh heater output</strong><br/>{result.campusCooling&&choice.heating==="gas"&&choice.campusHeatingCapacityBtuHr!=null?"Selected boiler-fed hot-water coil capacity.":"ASHRAE design heating demand after fan heat credit."}</p>}
 {result?.error&&<p className="model-error" role="alert">{result.error}</p>}
 {showCoolingReferences&&choice.cooling!=="campus-chilled-water"&&choice.airflowMode!=="fixed"&&<p className="scenario-description"><a href="/references/packaged-cooling-all-airflows.csv" download>Precedent cooling data - all airflows</a>{" · "}<a href="/references/packaged-cooling-airflow-fits.json" download>Precedent airflow curve coefficients</a></p>}
 <button type="button" className={`button ${active===i?"primary":"secondary"}`} aria-pressed={active===i} onClick={()=>onActive(i)}>Show this combination</button>
 </div>;})}</div>{onDownload&&<button type="button" className="button secondary" disabled={!results.length} onClick={onDownload}>Comparison CSV</button>}
 </section>;
}
