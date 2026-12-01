"use client";

/**
 * EQUIPMENT INPUTS AND SELECTION DISPLAY. Selects types/family and displays
 * results supplied by the parent. onChange sends user choices back to page.tsx;
 * this component does not independently size units or calculate energy.
 */

import { useId } from "react";
import { MAX_EQUIPMENT_COMPARISONS, coolingFor, heatPumpHeatingLimitLabel, scenarioName, EQUIPMENT_NAMES, COOLING_NAMES, BOILER_FUEL_NAMES, type EquipmentScenario, type HeatingEquipment, type CoolingEquipment, type BackupHeating } from "@/lib/equipment";
import { compressorStages, minimumModulatingCapacity } from "@/lib/precedent-stages";
import { bankRatings, selectionGroupsLabel } from "@/lib/packaged-bank";
import { AIR_COOLED_CHILLER_KW_PER_TON, type EquipmentResult } from "@/lib/equipment-model";
import { cble4dRatingForPeakLoad, cble4dFuelRatingFor } from "@/lib/boiler-model";
function EquipmentEditor({value,onChange}:{value:EquipmentScenario;onChange:(v:EquipmentScenario)=>void}) {
 const id=useId(),cooling=coolingFor(value);
 return <>
  <fieldset className="equipment-fields"><legend className="sr-only">Equipment choices</legend>
  <label htmlFor={`${id}-heating`}>Heating equipment<select id={`${id}-heating`} value={value.heating} onChange={e=>{const heating=e.target.value as HeatingEquipment;onChange({...value,heating,cooling:heating==="heat-pump"?"heat-pump":value.cooling??"heat-pump"});}}>{Object.entries(EQUIPMENT_NAMES).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>
  {value.heating!=="heat-pump"?<label htmlFor={`${id}-cooling`}>Cooling equipment · required<select id={`${id}-cooling`} required value={cooling??"heat-pump"} onChange={e=>onChange({...value,cooling:(e.target.value||null) as CoolingEquipment|null})}>{Object.entries(COOLING_NAMES).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>:<p><strong>Cooling:</strong> Rooftop Packaged Heat Pump</p>}
  {cooling==="air-cooled-chiller"&&<p className="scenario-description">Placeholder: flat {AIR_COOLED_CHILLER_KW_PER_TON.toFixed(1)} kW/ton. Nominal capacity is autosized to ASHRAE design-day cooling load. Separate air-handler fan and pump electricity are excluded.</p>}
  {cooling==="heat-pump"&&value.stage!=="variable"&&<label htmlFor={`${id}-family`}>Heat-pump efficiency family<select id={`${id}-family`} value={value.efficiency} onChange={e=>onChange({...value,efficiency:e.target.value as EquipmentScenario["efficiency"]})}><option value="standard">Standard efficiency</option><option value="high">High efficiency</option></select></label>}
  {cooling==="heat-pump"&&<label htmlFor={`${id}-stage`}>Stage<select id={`${id}-stage`} value={value.stage} onChange={e=>onChange({...value,stage:e.target.value as EquipmentScenario["stage"]})}><option value="automatic">Automatic</option><option value="single">Single-stage</option><option value="multi">Multi-stage</option><option value="variable">eFlex variable-speed</option></select><small>BEAST selects the equipment size from the loads. Supply-fan operation follows the selected airflow mode independently of compressor stages.</small></label>}
  {cooling==="heat-pump"&&<>
    <label htmlFor={`${id}-airflow`}>Airflow — required<select id={`${id}-airflow`} required value={value.airflowMode??"variable"} onChange={e=>onChange({...value,airflowMode:e.target.value as EquipmentScenario["airflowMode"]})}><option value="variable">Variable airflow</option><option value="fixed">Constant airflow</option></select></label>
    <p className="scenario-description"><strong>Modulating hot gas reheat (MHGRH)</strong> uses heat recovered during cooling. BEAST reports any reheat demand beyond available recovery.</p>
    <p className="scenario-description">The airside economizer admits extra outdoor air for cooling when it is cooler and no more humid than return air by humidity ratio.</p>
  </>}
  </fieldset>
  {value.heating==="heat-pump"&&<fieldset className="equipment-fields"><legend>Required backup heat</legend>
    <label htmlFor={`${id}-backup`}>Backup heating source<select id={`${id}-backup`} required value={value.backupHeating??""} onChange={e=>onChange({...value,backupHeating:(e.target.value||null) as BackupHeating|null})}><option value="" disabled>Select backup heat</option><option value="resistance">Electric resistance</option><option value="gas">Natural gas</option></select></label>
    <label htmlFor={`${id}-switchover`}>Switchover outdoor temperature — °F<input id={`${id}-switchover`} required type="number" step="any" placeholder="Enter temperature" value={value.backupSwitchoverF??""} onChange={e=>onChange({...value,backupSwitchoverF:e.target.value===""||!Number.isFinite(e.target.valueAsNumber)?null:e.target.valueAsNumber})}/></label>
    {value.backupHeating==="gas"&&<label htmlFor={`${id}-backup-efficiency`}>Backup natural-gas heating efficiency — %<input id={`${id}-backup-efficiency`} required type="number" min="0.1" max="100" step="any" placeholder="Enter efficiency" value={value.backupGasEfficiencyPercent??""} onChange={e=>onChange({...value,backupGasEfficiencyPercent:e.target.value===""||!Number.isFinite(e.target.valueAsNumber)?null:e.target.valueAsNumber})}/></label>}
    <p className="scenario-description">Backup heat covers the remaining hourly heating load at any outdoor temperature. At or below switchover, the heat pump is off for heating and backup serves the full load after fan heat. Backup energy is included in totals.</p>
  </fieldset>}
  {value.heating==="gas"&&<>
    <label htmlFor={`${id}-boiler-size`}>Boiler size class<select id={`${id}-boiler-size`} value={value.boilerSizeClass??"small"} onChange={e=>onChange({...value,boilerSizeClass:e.target.value as EquipmentScenario["boilerSizeClass"]})}><option value="small">Small non-condensing boiler &middot; AFUE</option><option value="large">Large non-condensing commercial &middot; CBLE-4D ratings</option></select></label>
    {value.boilerSizeClass==="large"?<>
      <p className="scenario-description">BEAST selects the smallest CBLE-4D rated output that meets ASHRAE design heating demand. The ratings cover 50 to 800 HP. At higher demand, BEAST selects the 800 HP model and reports excess demand as unmet. Hourly gas use is based on the thermal efficiency below.</p>
      <label htmlFor={`${id}-boiler-mode`}>Firing mode<select id={`${id}-boiler-mode`} value={value.boilerFiringMode??"on-off"} onChange={e=>onChange({...value,boilerFiringMode:e.target.value as EquipmentScenario["boilerFiringMode"]})}><option value="on-off">On/off</option><option value="modulating" disabled>Modulating &middot; data not available</option></select></label>
      <label htmlFor={`${id}-thermal-efficiency`}>Boiler thermal efficiency (%)<input id={`${id}-thermal-efficiency`} required type="number" min="0.1" max="100" step="any" value={value.largeBoilerEfficiencyPercent??""} onChange={e=>onChange({...value,largeBoilerEfficiencyPercent:Number.isFinite(e.target.valueAsNumber)?e.target.valueAsNumber:null})}/></label>
    </>:<>
      <p className="scenario-description">BEAST applies AFUE as the effective hourly efficiency.</p>
      <label htmlFor={`${id}-efficiency`}>Boiler AFUE (%)<input id={`${id}-efficiency`} required type="number" min="0.1" max="100" step="any" value={value.gasEfficiencyPercent??""} onChange={e=>onChange({...value,gasEfficiencyPercent:Number.isFinite(e.target.valueAsNumber)?e.target.valueAsNumber:null})}/></label>
    </>}
  </>}
 </>;
}
export function EquipmentScenarios({choices,onChange,results=[],active,onActive,onAdd,onRemove,onDownload}:{choices:EquipmentScenario[];onChange:(i:number,v:EquipmentScenario)=>void;results?:EquipmentResult[];active:number;onActive:(i:number)=>void;onAdd?:()=>void;onRemove?:(i:number)=>void;onDownload?:()=>void;}) {
 return <section className="equipment-scenarios" aria-label="Equipment scenarios"><h3>Equipment comparison</h3><p>Configure one combination to run an analysis. Add alternatives when you want to compare more setups.</p>
 {onAdd&&<button type="button" className="button secondary add-curve" disabled={choices.length>=MAX_EQUIPMENT_COMPARISONS} onClick={onAdd}>Add equipment combination ({choices.length}/{MAX_EQUIPMENT_COMPARISONS})</button>}
 <div className="scenario-grid">{choices.map((choice,i)=>{const result=results[i],s=result?.selection,rating=s?bankRatings(s.groups):null;return <div className="scenario-card equipment-editor" key={i}><div className="scenario-title"><h4>{scenarioName(choice)}</h4>{onRemove&&choices.length>1&&<button type="button" className="button text-button" onClick={()=>onRemove(i)}>Remove</button>}</div>
 <EquipmentEditor value={choice} onChange={v=>onChange(i,v)}/>
 {result&&choice.heating==="heat-pump"&&result.backupHeatingCapacityBtuHr!==null&&<div className="equipment-selection">
   <strong>{(result.backupHeatingCapacityBtuHr/1000).toLocaleString(undefined,{maximumFractionDigits:1})} MBh backup heater output</strong>
   <p>Sized to the greater of ASHRAE design heating demand after fan heat and peak simulated backup demand.</p>
   {!result.error&&<p><strong>Warmest heat-pump capacity shortfall</strong><br/>{heatPumpHeatingLimitLabel(result.heatPumpHeatingLimit)}. Based on full heat-pump output and hourly zone loads before backup or compressor controls.</p>}
 </div>}
 {result?.coolingCapacityTons!==null&&result?.coolingCapacityTons!==undefined&&coolingFor(choice)==="air-cooled-chiller"&&<div className="equipment-selection"><strong>{result.coolingCapacityTons.toFixed(1)} ton placeholder chiller</strong><p>Flat {AIR_COOLED_CHILLER_KW_PER_TON.toFixed(1)} kW/ton of delivered cooling. Separate air-handler fan and pump electricity are excluded.</p></div>}
 {s&&<div className="equipment-selection"><strong>{selectionGroupsLabel(s)} cooling units</strong><p>{s.totalTons.toLocaleString()} nominal tons total · {s.supplyCfm.toLocaleString()} maximum CFM · {s.count} units</p><ul>{s.groups.map(g=><li key={g.model.id}>{g.count} × {g.model.nominal_tons} ton · {minimumModulatingCapacity(g.model,"cooling")!==null?"eFlex 15–100% cooling modulation":`${compressorStages(g.model.efficiency,g.model.nominal_tons).map(v=>`${Math.round(v*100)}%`).join(" / ")} cooling stages`}{choice.heating==="heat-pump"&&minimumModulatingCapacity(g.model,"heating")!==null&&" · 15–100% heating modulation"}</li>)}</ul><p>{(s.referenceCoolingBtuHr/1000).toLocaleString(undefined,{maximumFractionDigits:1})} MBh gross cooling at reference conditions.</p>
 {rating&&<p>{(rating.coolingSystemKw).toFixed(2)} kW nominal total cooling input; {(rating.fanKw).toFixed(2)} kW supply-fan reference at AHRI airflow, already included in that nominal total. Hourly fan input follows the selected airflow mode.</p>}
 {choice.heating==="heat-pump"&&<p>{(s.referenceHeatingBtuHr/1000).toLocaleString(undefined,{maximumFractionDigits:1})} MBh net heating at 47°F outdoor / 70°F entering dry bulb.</p>}
 <p>Occupied design hours within the modeled curve domain: {s.verifiedCoolingHours.toLocaleString()} cooling hours{choice.heating==="heat-pump"&&` · ${s.verifiedHeatingHours.toLocaleString()} heating hours`}.</p>
 <p>Sized for sensible and latent cooling and ventilation airflow using the selected airflow mode. Supply temperature is a calculated result. Heating capacity remains diagnostic.</p>
 <p>Units serve fixed zone shares proportional to nominal tonnage; compressors stage, modulate or cycle within each unit. {choice.airflowMode!=="fixed"&&"Airflow varies within source limits. Fan power follows a provisional cubic law bounded by standard-motor maximum HP; high-static motors are excluded."}</p>
 {!!s.unverifiedCoolingHours&&<p className="model-error" role="status"><strong>Ignored unavailable cooling design checks:</strong> {s.unverifiedCoolingHours.toLocaleString()} cooling hours were excluded from sizing. Review exported coverage and annual unmet loads.</p>}
 {!!s.unverifiedHeatingHours&&choice.heating==="heat-pump"&&<p role="status">Heating performance could not be evaluated for {s.unverifiedHeatingHours.toLocaleString()} design hours. Heating is diagnostic only.</p>}
 {result&&result.rows.some(r=>(r.unmetVentilationCfm??0)>0)&&<p role="status">Requested ventilation exceeds installed supply airflow during {result.rows.filter(r=>(r.unmetVentilationCfm??0)>0).length.toLocaleString()} simulated hours. Peak airflow shortfall: {Math.max(...result.rows.map(r=>r.unmetVentilationCfm??0)).toLocaleString(undefined,{maximumFractionDigits:0})} CFM. Mixed air is capped at 100% outdoor air; ventilation thermal loads are retained.</p>}
 {!s.optimizationComplete&&<p role="status">{choice.airflowMode==="fixed"?"Selection search reached its limit. This is the best feasible combination found; the minimum unit count is not proven.":"Selection meets the evaluated design checks; the minimum unit count is not proven."}</p>}
 </div>}
 {result&&choice.heating!=="heat-pump"&&result.heatingCapacityBtuHr!==null&&choice.heating==="gas"&&choice.boilerSizeClass==="large"&&(()=>{const rating=cble4dRatingForPeakLoad(result.heatingCapacityBtuHr),fuel=choice.boilerFuel??"natural-gas",fuelRating=rating&&cble4dFuelRatingFor(rating,fuel);return rating&&fuelRating&&<p className="equipment-selection"><strong>CBLE-4D · {rating.horsepower} HP · {(rating.ratedOutputBtuHr/1000).toLocaleString()} MBh rated hot-water output</strong><br/>{fuelRating.consumptionPerHour} {fuelRating.unit}/h {BOILER_FUEL_NAMES[fuel]} at rated output per the manufacturer. Selected using ASHRAE design heating demand after fan-heat credit.</p>;})()}
 {result&&choice.heating!=="heat-pump"&&result.heatingCapacityBtuHr!==null&&!(choice.heating==="gas"&&choice.boilerSizeClass==="large")&&<p className="equipment-selection"><strong>{(result.heatingCapacityBtuHr/1000).toLocaleString(undefined,{maximumFractionDigits:1})} MBh heater output</strong><br/>ASHRAE design heating demand after fan heat credit.</p>}
 {result?.error&&<p className="model-error" role="alert">{result.error}</p>}
 {result&&result.summary.completeHours>0&&<p>{result.summary.completeHours.toLocaleString()} complete energy hours. Electricity: {result.summary.electricity?.toLocaleString(undefined,{maximumFractionDigits:1})??"Unavailable"} kWh; supply fan: {result.summary.fanElectricity?.toLocaleString(undefined,{maximumFractionDigits:1})??"Unavailable"} kWh across hours with fan data. Corresponding fan use is counted once in complete-hour electricity. {result.summary.boilerFuelUnit&&choice.heating==="gas"?`${result.summary.boilerFuelConsumption?.toLocaleString(undefined,{maximumFractionDigits:1})??"Unavailable"} ${result.summary.boilerFuelUnit} ${BOILER_FUEL_NAMES[choice.boilerFuel??"natural-gas"]}.`:`Gas: ${result.summary.gasTherms?.toLocaleString(undefined,{maximumFractionDigits:1})??"Unavailable"} therms.`}</p>}
 {choice.airflowMode!=="fixed"&&coolingFor(choice)==="heat-pump"&&<p className="scenario-description"><a href="/references/packaged-cooling-all-airflows.csv" download>Precedent cooling data - all airflows</a>{" · "}<a href="/references/packaged-cooling-airflow-fits.json" download>Precedent airflow curve coefficients</a></p>}
 {result?.reheatCapacityBtuHr!=null&&<p className="equipment-selection"><strong>{(result.reheatCapacityBtuHr/1000).toLocaleString(undefined,{maximumFractionDigits:1})} MBh design reheat demand</strong><br/>MHGRH output is limited by the recovery tables and compressor runtime.</p>}
 <button type="button" className={`button ${active===i?"primary":"secondary"}`} aria-pressed={active===i} onClick={()=>onActive(i)}>Show this combination</button>
 </div>;})}</div>{onDownload&&<button type="button" className="button secondary" disabled={!results.length} onClick={onDownload}>Comparison CSV</button>}
 </section>;
}
