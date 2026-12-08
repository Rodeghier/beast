"use client";

/**
 * APPLICATION COORDINATOR. This React component connects inputs to the model.
 * State stores user choices and downloaded weather. Memoized values calculate
 * loads, unit selections and equipment results. JSX below return draws the page.
 * Start at schoolRows/packagedSelections/comparisonResults to follow engineering
 * data; startQuery/fetchClimate handle network access. Calculations live in lib/.
 */


import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, CalendarDays, Check, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Download, Droplets, ExternalLink, Globe2, Info, LoaderCircle, MapPin, SlidersHorizontal, Table2, Thermometer, X } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Pagination, PaginationContent, PaginationItem } from "@/components/ui/pagination";
import { STATES, MIN_YEAR, MAX_YEAR, supportsClimate, type Place } from "@/lib/climate";
import { parseClimateCsv, type ClimateData } from "@/lib/csv";
import { solarLocation } from "@/lib/solar";
import { applyEnvelopeDefaults, comstockUsesSchoolSummerSchedule, DEFAULT_SCHOOL, simulateSchool, validateSchool, type SchoolAssumptions } from "@/lib/school";
import { interiorMassDefaults } from "@/lib/thermal-mass";
import { BTU_PER_TON_HOUR, waterFlowGpm, waterGallons, simulateEquipment, equipmentResultsCsv, equipmentComparisonCsv } from "@/lib/equipment-model";
import { curveRangeMode, scenarioName, newScenario, MAX_EQUIPMENT_COMPARISONS, type EquipmentScenario } from "@/lib/equipment";
import { EquipmentScenarios } from "@/components/equipment-scenarios";
import { LoadSummary, formatLoad } from "@/components/load-summary";
import { EquipmentDistributions } from "@/components/equipment-distributions";
import { DesignSizingSummary } from "@/components/design-sizing-summary";
import type { PackagedSelection } from "@/lib/packaged-bank";
import type { SizingResponse } from "@/lib/equipment-sizing.worker";
import EquipmentSizingWorker from "@/lib/equipment-sizing.worker?worker";
import { buildDesignSizing, type DesignConditionResponse } from "@/lib/design-sizing";
import { AnalysisAssumptions } from "@/components/analysis-assumptions";
import { LocationEnergy } from "@/components/location-energy";
import { ComstockInputs } from "@/components/comstock-inputs";

const DOCS = "https://developer.nlr.gov/docs/climate/sup3rcc/sup3rcc-conus-ecearth3cc-ssp245-r1i1p1f1-v0-2-2-download/";
type Result = { place: Place; year: number; data: ClimateData; csv: string; design:DesignConditionResponse };
type LocationQuery = { city: string; state: string };
type Stage = "idle" | "locating" | "choosing" | "located" | "loading" | "ready" | "error" | "unsupported";
const pad = (n: number) => String(n).padStart(2, "0");
const coordinate = (v: number, lat = false) => `${Math.abs(v).toFixed(4)}° ${lat ? (v < 0 ? "S" : "N") : (v < 0 ? "W" : "E")}`;

async function request(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    const problem = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(problem.error || "The request could not be completed. Please try again.");
  }
  return response;
}

function Choice({ id, label, value, onChange, children, disabled = false }: { id: string; label: string; value: string; onChange: (value: string) => void; children: React.ReactNode; disabled?: boolean }) {
  return <Select value={value} onValueChange={onChange} disabled={disabled}><SelectTrigger id={id} aria-label={label} className="field-select"><SelectValue placeholder={`Select ${label.toLowerCase()}`} /></SelectTrigger><SelectContent position="popper">{children}</SelectContent></Select>;
}

export default function Home() {
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [year, setYear] = useState("2025");
  const [tab, setTab] = useState("query");
  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [candidates, setCandidates] = useState<Place[]>([]);
  const [candidate, setCandidate] = useState("");
  const [place, setPlace] = useState<Place | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState("25");
  const [elapsed, setElapsed] = useState(0);
  // React state is the input worksheet. Call its setter to replace values; direct
  // mutation can leave the screen and the calculated results out of sync.
  const [school, setSchool] = useState<SchoolAssumptions>(() => applyEnvelopeDefaults(DEFAULT_SCHOOL, interiorMassDefaults("PrimarySchool")));
  const [comstockType, setComstockType] = useState("");
  const [summerOccupancyEditable, setSummerOccupancyEditable] = useState(true);
  const geometryPanel = useRef<HTMLDetailsElement>(null);
  function applyComstock(buildingType: string, assumptions: Partial<SchoolAssumptions>) {
    setComstockType(buildingType);
    if (!Object.keys(assumptions).length) return;
    const isSchool = comstockUsesSchoolSummerSchedule(buildingType);
    setSummerOccupancyEditable(isSchool);
    const summerPercent = isSchool ? assumptions.summerPercent ?? DEFAULT_SCHOOL.summerPercent : 100;
    const mass = interiorMassDefaults(buildingType, assumptions.construction?.interiorMassAreaRatio);
    setSchool(current => applyEnvelopeDefaults(current, { ...mass, ...assumptions, summerPercent }));
    if (geometryPanel.current) geometryPanel.current.open = true;
  }
  // Engineering pipeline step 1: weather + assumptions -> hourly building loads.
  // useMemo recomputes when the listed input objects change; it is a performance cache.
  const schoolRows = useMemo(() => result && !validateSchool(school) ? simulateSchool(result.data.rows, school, solarLocation(result.data.metadata)) : [], [result, school]);
  const [designStationChoice,setDesignStationChoice]=useState<{placeKey:string;stationId:string}|null>(null);
  const designPlaceKey=result?`${result.place.id}:${result.place.latitude}:${result.place.longitude}`:"";
  const designStation=result?.design.stations.find(station=>designStationChoice?.placeKey===designPlaceKey&&station.id===designStationChoice.stationId)??result?.design.stations[0];
  // Equipment is selected from published design days. The downloaded year is
  // used only after selection, to simulate the fixed installation hour by hour.
  const designSizing=useMemo(()=>result&&!validateSchool(school)?buildDesignSizing(designStation,school,result.design.source,result.place):undefined,[result,school,designStation]);
  const [systems, setSystems] = useState<EquipmentScenario[]>(() => [newScenario("heat-pump")]);
  const [activeSystem, setActiveSystem] = useState(0);
  // Steps 2 and 3: size each distinct equipment request once, then simulate each
  // combination. Gas/resistance may reuse cooling sizing but still have different energy.
  const sizingRequests=systems.map(s=>s.cooling==="campus-chilled-water"?"campus-chilled-water":`${s.heating==="heat-pump"?"heat-pump":"gas"}:${s.efficiency}:${curveRangeMode(s)}:${s.stage}:${s.airflowMode??"variable"}`).join("|");
  const needsPackagedSizing=sizingRequests.split("|").some(request=>request!=="campus-chilled-water");
  const [sizingWork,setSizingWork]=useState<{source:typeof designSizing;school:SchoolAssumptions;requests:string;response:SizingResponse}|null>(null);
  useEffect(()=>{
    if(!needsPackagedSizing||!designSizing?.rows.length||designSizing.error)return;
    // Vite's worker factory emits a browser URL directly. A file-scope
    // import.meta.url can be rewritten to a file URL by the site framework.
    const worker=new EquipmentSizingWorker();
    worker.onmessage=({data}:{data:SizingResponse})=>setSizingWork({source:designSizing,school,requests:sizingRequests,response:data});
    worker.onerror=()=>setSizingWork({source:designSizing,school,requests:sizingRequests,response:{selections:[],error:"Equipment selection could not be completed. Please try again."}});
    worker.postMessage({rows:designSizing.rows,school,requests:sizingRequests});
    return ()=>worker.terminate();
  },[designSizing,school,sizingRequests,needsPackagedSizing]);
  const sizingReady=sizingWork?.source===designSizing&&sizingWork?.school===school&&sizingWork?.requests===sizingRequests;
  const sizingBusy=needsPackagedSizing&&!!designSizing?.rows.length&&!designSizing.error&&!sizingReady;
  const sizingFailure=sizingReady?sizingWork?.response.error:null;
  const packagedSelections:(PackagedSelection|null)[]=sizingReady?sizingWork!.response.selections:[];
  const comparisonResults = useMemo(() => schoolRows.length&&!sizingBusy&&!sizingFailure ? systems.map((system,i) => simulateEquipment(schoolRows, school, system,packagedSelections[i]??null,designSizing)) : [], [schoolRows, school, systems,packagedSelections,designSizing,sizingBusy,sizingFailure]);
  const curveResult = comparisonResults[activeSystem] ?? null;
  function updateSystem(index: number, choice: EquipmentScenario) {
    setSystems(current => current.map((s, i) => i === index ? choice : s));
  }
  function downloadComparison() {
    if (!result) return;
    const csv = equipmentComparisonCsv(comparisonResults);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = `equipment-comparison-${result.place.stateCode}-${result.year}.csv`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const operation = useRef<AbortController | null>(null);
  const busy = stage === "locating" || stage === "loading";

  useEffect(() => {
    if (!busy) return;
    setElapsed(0);
    const timer = setInterval(() => setElapsed(t => t + 1), 1000);
    return () => clearInterval(timer);
  }, [busy, stage]);
  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => { if (tab === "data") window.scrollTo({ top: 0, behavior: "auto" }); }, [tab, stage]);

  // Network step: request weather from our server route, parse it, and store it.
  // AbortSignal prevents a superseded search from overwriting a newer selection.
  const fetchClimate = useCallback(async (selected: Place, requestedYear: number, controller: AbortController) => {
    setPlace(selected);
    if (!supportsClimate(selected.stateCode)) {
      setStage("unsupported");
      return { status: "outside_dataset_coverage", city: selected.name, state: selected.state, latitude: selected.latitude, longitude: selected.longitude };
    }
    setStage("loading");
    const params = new URLSearchParams({ latitude: String(selected.latitude), longitude: String(selected.longitude), state: selected.stateCode, year: String(requestedYear) });
    const [response,designResponse]=await Promise.all([
      request(`/api/climate?${params}`,controller.signal),
      request(`/api/design-conditions?${new URLSearchParams({latitude:String(selected.latitude),longitude:String(selected.longitude)})}`,controller.signal),
    ]);
    const design=await designResponse.json() as DesignConditionResponse;
    const csv = await response.text();
    const data = parseClimateCsv(csv, requestedYear);
    if (controller.signal.aborted) return;
    setResult({ place: selected, year: requestedYear, data, csv, design }); setPage(1); setStage("ready");
    return { city: selected.name, state: selected.state, year: requestedYear, rows: data.rows.length, latitude: selected.latitude, longitude: selected.longitude };
  }, []);

  const continueToResults = useCallback(async (selected = place, requestedYear = Number(year)) => {
    if (!selected) return { status: "error", error: "Resolve a location before loading results." };
    const issue = validateSchool(school);
    if (issue) { setError(issue); return { status: "error", error: issue }; }
    if (result && stage === "ready" && result.place.id === selected.id && result.year === requestedYear) {
      setError(""); setTab("data");
      return { status: "loaded", city: result.place.name, state: result.place.state, year: result.year, rows: result.data.rows.length };
    }
    operation.current?.abort();
    const controller = new AbortController(); operation.current = controller;
    setError(""); setTab("data"); setStage("loading");
    try { return await fetchClimate(selected, requestedYear, controller); }
    catch (cause) {
      if (controller.signal.aborted) return;
      const message = cause instanceof Error ? cause.message : "Something went wrong. Please try again.";
      setError(message); setStage("error"); return { status: "error", error: message };
    }
  }, [place, year, school, result, stage, fetchClimate]);

  // Resolve the city before climate loading so county-specific ComStock options
  // are available on Analysis Inputs. Climate data loads only on explicit continue.
  const resolveLocation = useCallback(async (query: LocationQuery, requestedYear?: number) => {
    if (!query.city.trim() || !Object.hasOwn(STATES, query.state)) {
      setError("Enter a city or town and select a state.");
      return { status: "error", error: "A city and state are required." };
    }
    operation.current?.abort();
    const controller = new AbortController(); operation.current = controller;
    setError(""); setResult(null); setComstockType(""); setCandidates([]); setCandidate(""); setPlace(null); setTab("query"); setStage("locating");
    try {
      const params = new URLSearchParams({ city: query.city.trim(), state: query.state });
      const response = await request(`/api/locations?${params}`, controller.signal);
      const { places, exact } = await response.json() as { places: Place[]; exact: boolean };
      if (controller.signal.aborted) return;
      if (places.length !== 1 || !exact) {
        setCandidates(places); setCandidate(String(places[0]?.id || "")); setStage("choosing");
        operation.current = null;
        return { status: places.length ? "choose_location" : "no_location", places };
      }
      setPlace(places[0]); setStage("located"); setCandidate(String(places[0].id)); operation.current = null;
      if (requestedYear !== undefined) return await continueToResults(places[0], requestedYear);
      return { status: "location_resolved", city: places[0].name, state: places[0].state, county: places[0].county, latitude: places[0].latitude, longitude: places[0].longitude };
    } catch (cause) {
      if (controller.signal.aborted) return;
      operation.current = null;
      const message = cause instanceof Error ? cause.message : "Something went wrong. Please try again.";
      setError(message); setStage("error"); return { status: "error", error: message };
    }
  }, [continueToResults]);

  useEffect(() => {
    type Context = { registerTool: (tool: { name: string; title: string; description: string; inputSchema: object; annotations: object; execute: (input: unknown) => Promise<unknown> }, options: { signal: AbortSignal }) => void | Promise<void> };
    const context = (document as Document & { modelContext?: Context }).modelContext;
    if (!context?.registerTool) return;
    const lifecycle = new AbortController();
    try {
      void Promise.resolve(context.registerTool({
        name: "load_climate_table", title: "Load climate table",
        description: "Resolve a US city and state, fetch a year of Sup3rCC data, display Fahrenheit and wet bulb, simulate hourly building loads, autosize packaged heat-pump units using supplied heating capacity/power and cooling capacity/SHR fits with calculated mixed-air conditions, or pair this cooling with gas or electric resistance heating, including supply-fan energy and heat. Ambiguous matches ask for a location in the page.",
        inputSchema: { type: "object", properties: { city: { type: "string", minLength: 1, maxLength: 100 }, state: { type: "string", enum: Object.keys(STATES) }, year: { type: "integer", minimum: MIN_YEAR, maximum: MAX_YEAR } }, required: ["city", "state", "year"], additionalProperties: false },
        annotations: { readOnlyHint: false, untrustedContentHint: true },
        async execute(input) {
          const q = input as { city: string; state: string; year: number };
          if (!q || typeof q.city !== "string" || q.city.trim().length < 1 || q.city.length > 100 || !Object.hasOwn(STATES, q.state) || !Number.isInteger(q.year) || q.year < MIN_YEAR || q.year > MAX_YEAR) throw new Error("Enter a city, a US state code, and a year from 2015 to 2059.");
          setCity(q.city); setState(q.state); setYear(String(q.year));
          const response = await resolveLocation(q, q.year);
          await new Promise(resolve => setTimeout(resolve, 0)); return response;
        },
      }, { signal: lifecycle.signal })).catch(() => {});
    } catch { /* The regular form remains available. */ }
    return () => lifecycle.abort();
  }, [resolveLocation]);

  function clearResolvedLocation() {
    if (!place && !result && stage === "idle") return;
    operation.current?.abort(); operation.current = null;
    setPlace(null); setResult(null); setCandidates([]); setCandidate("");
    setComstockType("");
    setStage("idle"); setError(""); setTab("query");
  }
  function cancel() { clearResolvedLocation(); }
  function changeWeatherYear(value: string) {
    setYear(value);
    if (place) {
      operation.current?.abort(); operation.current = null;
      setResult(null); setError(""); setStage("located"); setTab("query");
    }
  }
  function confirmPlace() {
    const selected = candidates.find(p => String(p.id) === candidate);
    if (!selected) return;
    setPlace(selected); setStage("located"); setCandidate(String(selected.id)); setError("");
  }
  // Exports use calculated result objects. A Blob is an in-memory file; the
  // temporary object URL lets the browser download it without a database write.
  function download(source = false) {
    if (!result) return;
    const csv = source || !curveResult ? result.csv : equipmentResultsCsv(schoolRows, school, curveResult, `${result.place.name}, ${result.place.state}`, `${timezone}; local standard time`, solarLocation(result.data.metadata));
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url;
    link.download = `${source ? "sup3rcc-source" : `equipment-results-${curveResult?scenarioName(curveResult.scenario).toLowerCase().replace(/[^a-z0-9]+/g,"-"):"equipment"}`}-${result.place.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${result.place.stateCode.toLowerCase()}-${result.year}.csv`;
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const total = result?.data.rows.length || 0;
  const pages = Math.max(1, Math.ceil(total / Number(pageSize)));
  const start = (page - 1) * Number(pageSize);
  const rows = schoolRows.slice(start, start + Number(pageSize));
  const zone = result?.data.metadata["Local Time Zone"] ?? result?.data.metadata["Time Zone"];
  const timezone = zone && Number.isFinite(Number(zone)) ? `UTC${Number(zone) >= 0 ? "+" : "−"}${Math.abs(Number(zone))}` : "Local standard time";

  // Everything below is JSX: a description of the screen, not another load solver.
  // The displayed values come from the calculation objects assembled above.
  return <div className="app-shell">
    <header className="site-header"><div className="header-inner"><a className="brand" href="/" aria-label="BEAST home"><span className="brand-mark"><Table2 size={21}/></span>BEAST</a><span className="header-label">HVAC ENERGY ANALYSIS</span><a className="source-link header-guide" href="/engineering-guide.pdf" target="_blank" rel="noreferrer">Engineering guide <Download size={14}/></a><a className="source-link" href={DOCS} target="_blank" rel="noreferrer">About the data <ExternalLink size={14}/></a></div></header>
    <main>
      <div className="page-intro"><h1>Building Energy Analysis Selection Tool <span>(BEAST)</span></h1><p>Choose your location, review building assumptions, and compare rooftop heat pumps, natural gas, and electric resistance.</p></div>
      <Tabs value={tab} onValueChange={setTab} className="workspace">
        <div className="tabs-bar"><TabsList aria-label="BEAST workspace" variant="line" className="workspace-tabs"><TabsTrigger value="query"><SlidersHorizontal size={17}/>Analysis inputs</TabsTrigger><TabsTrigger value="data" disabled={!(result || stage === "loading" || stage === "ready" || stage === "unsupported" || (stage === "error" && !!place)) || !!validateSchool(school)}><Table2 size={17}/>Results{result && <span className="tab-count">{total.toLocaleString()}</span>}</TabsTrigger></TabsList><span className="coverage"><Globe2 size={15}/>US cities & towns</span></div>
        <TabsContent value="query" className="query-panel"><div className="query-grid">
          <section className="form-section"><div className="section-heading"><span className="section-icon"><MapPin size={22}/></span><div><h2>Location and year</h2></div></div>
            <form onSubmit={e => { e.preventDefault(); void resolveLocation({ city, state }); }}>
              <div className="form-location-row"><div className="form-field"><label htmlFor="city">City or town</label><input id="city" name="city" value={city} onChange={e => { clearResolvedLocation(); setCity(e.target.value); }} placeholder="Enter city or town" required minLength={1} maxLength={100} autoComplete="address-level2" disabled={busy}/></div><div className="form-field"><label htmlFor="state">State</label><Choice id="state" label="State" value={state} onChange={value => { clearResolvedLocation(); setState(value); }} disabled={busy}>{Object.entries(STATES).map(([code, name]) => <SelectItem key={code} value={code}>{name}</SelectItem>)}</Choice></div></div>
              <div className="form-field year-field"><label htmlFor="year">Weather year</label><Choice id="year" label="Year" value={year} onChange={changeWeatherYear} disabled={busy}>{Array.from({ length: MAX_YEAR - MIN_YEAR + 1 }, (_, i) => MIN_YEAR + i).map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</Choice><p className="field-hint">Available years: 2015–2059</p></div>
              {state && !supportsClimate(state) && <div className="coverage-note" role="status"><Info size={17}/><span>We can locate cities in {STATES[state]}, but this Sup3rCC dataset has no climate data there.</span></div>}
              <div className="coordinate-note"><MapPin size={17}/><span>Search cities and towns in all 50 states and Washington, DC.</span></div>
              <div className="location-actions">{error && !place && <p className="model-error" role="alert">{error}</p>}<button className="button primary" type="submit" disabled={busy || !city.trim() || !state}>Find Location<MapPin size={18}/></button></div>
            </form>
          </section><aside className="dataset-section"><div className="eyebrow">WEATHER DATA</div><h3>Hourly climate projections</h3><p className="dataset-description">2-meter temperature, relative humidity, and hourly DHI / DNI / GHI.</p><div className="variable"><span className="variable-icon temperature"><Thermometer size={20}/></span><div><strong>Air temperature</strong><span>Degrees Fahrenheit · °F</span></div></div><div className="variable"><span className="variable-icon humidity"><Droplets size={20}/></span><div><strong>Outdoor wet bulb</strong><span>Derived from temperature + RH · °F</span></div></div><div className="variable"><span className="variable-icon temperature"><Thermometer size={20}/></span><div><strong>Solar irradiance</strong><span>DHI · DNI · GHI in W/m²</span></div></div><dl className="dataset-meta"><div><dt>Climate model</dt><dd>EC-Earth3-CC</dd></div><div><dt>Scenario</dt><dd>SSP2-4.5</dd></div></dl></aside>
        </div>
        {stage === "locating" && <section className="location-resolution" role="status"><LoaderCircle className="spin" size={18}/>Finding your city and county…</section>}
        {stage === "choosing" && <section className="location-resolution"><h3>Confirm your location</h3>{candidates.length ? <><p>Choose the matching place in {STATES[state]}.</p><div className="match-select"><Choice id="location-match" label="Matching location" value={candidate} onChange={setCandidate}>{candidates.map(p => <SelectItem key={p.id} value={String(p.id)}>{p.name}{p.county ? ` · ${p.county}` : ""} · {p.latitude.toFixed(3)}, {p.longitude.toFixed(3)}</SelectItem>)}</Choice></div><button className="button primary" type="button" onClick={confirmPlace} disabled={!candidate}>Confirm location</button></> : <p role="status">No matching places were found. Check the city and state, then search again.</p>}</section>}
        {place && (stage === "located" || stage === "ready" || stage === "error") && <section className="location-resolution" role="status"><strong>Location resolved</strong><span>{place.name}, {place.state}{place.county ? ` · ${place.county}` : ""}</span><span>{coordinate(place.latitude, true)} · {coordinate(place.longitude)}</span></section>}
        {place && (stage === "located" || stage === "ready" || stage === "error") && <ComstockInputs key={`comstock-${place.id}-${place.stateCode}`} place={place} selectedType={comstockType} onSelect={applyComstock}/>}
        <form onSubmit={e => { e.preventDefault(); void continueToResults(); }}>
          <AnalysisAssumptions geometryPanelRef={geometryPanel} school={school} onSchool={setSchool} summerOccupancyEditable={summerOccupancyEditable}/>
          <EquipmentScenarios choices={systems} onChange={updateSystem} results={[]} active={activeSystem} onActive={setActiveSystem} showCoolingReferences onAdd={() => setSystems(current => current.length < MAX_EQUIPMENT_COMPARISONS ? [...current, newScenario()] : current)} onRemove={index => { setSystems(current => current.length > 1 ? current.filter((_, i) => i !== index) : current); setActiveSystem(0); }}/>
          <div className="continue-actions">{error && place && <p className="model-error" role="alert">{error}</p>}{place && (stage === "located" || stage === "ready" || stage === "error") && <button className="button primary" type="submit" disabled={busy}>Continue to Results<ArrowRight size={18}/></button>}</div>
        </form></TabsContent>
        <TabsContent value="data" className="data-panel">
          {busy && <section className="status-panel" aria-live="polite"><span className="loading-icon"><LoaderCircle className="spin" size={28}/></span><h2>{stage === "locating" ? "Finding your location" : "Loading your climate data"}</h2><p>{place ? `${place.name}, ${place.state} · ${year}` : `${city}, ${STATES[state]} · ${year}`}</p><div className="load-steps"><span className={stage === "loading" ? "complete" : "current"}>{stage === "loading" ? <Check size={16}/> : <MapPin size={16}/>}Resolve location</span><span className={stage === "loading" ? "current" : ""}><Table2 size={16}/>Read hourly data</span></div><p className="status-hint">{elapsed > 25 ? "NLR is still preparing this year of data. This can take a couple of minutes." : "Fetching data directly from the source. This may take a moment."}</p><button className="button text-button" onClick={cancel}><X size={16}/>Cancel</button></section>}
          {stage === "unsupported" && place && <section className="status-panel"><span className="loading-icon"><MapPin size={28}/></span><h2>Location found, outside climate coverage</h2><p><strong>{place.name}, {place.state}</strong><br/>{coordinate(place.latitude, true)} · {coordinate(place.longitude)}</p><p>The supplied Sup3rCC dataset covers the contiguous 48 states and Washington, DC. It does not provide climate CSVs for Alaska or Hawaii.</p><div className="center-actions"><button className="button primary" onClick={cancel}>Choose another location</button><a className="button secondary" href={DOCS} target="_blank" rel="noreferrer">Dataset coverage<ExternalLink size={15}/></a></div></section>}
          {stage === "error" && place && <section className="status-panel error-panel" role="alert"><span className="loading-icon"><Info size={28}/></span><h2>We couldn’t load the results</h2><p>{error}</p><div className="center-actions"><button className="button secondary" onClick={() => setTab("query")}>Edit inputs</button><button className="button primary" onClick={() => void continueToResults()}>Try again</button></div></section>}
          {stage === "error" && !place && <section className="status-panel error-panel" role="alert"><span className="loading-icon"><Info size={28}/></span><h2>We couldn’t resolve that location</h2><p>{error}</p><button className="button primary" onClick={cancel}>Edit location</button></section>}
          {result && stage === "ready" && <>
            <LocationEnergy key={`${result.place.id}-${result.place.stateCode}`} place={result.place} year={result.year} results={comparisonResults} rows={schoolRows}/>
            <div className="edit-inputs"><button type="button" className="button secondary" onClick={() => setTab("query")}>Edit analysis inputs</button></div>
            <div className="results-heading"><div><div className="eyebrow">WEATHER & BUILDING LOADS</div><h2>{result.place.name}, {result.place.state}<span className="result-year">{result.year}</span></h2><p><MapPin size={14}/>{coordinate(result.place.latitude, true)}<span>·</span>{coordinate(result.place.longitude)}<span>·</span>{timezone}</p></div><div className="download-actions"><button className="button primary" disabled={sizingBusy||!!sizingFailure||!curveResult} onClick={() => download()}><Download size={17}/>Download results CSV</button><button className="button text-button" onClick={() => download(true)}>Original weather CSV</button></div></div>
            <div className="results-meta"><span><Table2 size={16}/><strong>{total.toLocaleString()}</strong> hourly records</span><span><CalendarDays size={16}/>{result.data.rows[0]?.year}-{pad(result.data.rows[0]?.month)}-{pad(result.data.rows[0]?.day)} to {result.data.rows.at(-1)?.year}-{pad(result.data.rows.at(-1)!.month)}-{pad(result.data.rows.at(-1)!.day)}</span><span>EC-Earth3-CC <span className="meta-separator">/</span> SSP2-4.5</span></div>
            <p role="status" aria-live="polite">{sizingBusy?"Selecting equipment sizes and quantities...":sizingFailure??""}</p><DesignSizingSummary design={result.design} station={designStation} sizing={designSizing} school={school} onStation={stationId=>setDesignStationChoice({placeKey:designPlaceKey,stationId})}/><EquipmentScenarios choices={systems} onChange={updateSystem} results={comparisonResults} active={activeSystem} onActive={setActiveSystem} onDownload={downloadComparison}/><LoadSummary rows={schoolRows}/><EquipmentDistributions results={comparisonResults} active={activeSystem} onActive={setActiveSystem}/>{schoolRows.some(r => r.solarGain === null) && <p className="model-error">Some hours lack valid solar radiation or grid location metadata. Their dependent loads and energy are blank; totals are incomplete.</p>}
            <div className="hourly-heading"><h3>Hourly results · {scenarioName(systems[activeSystem])}</h3><span>Cooling − · Heating + · Electricity in kWh per hour</span></div>
            {curveResult?.campusCooling?<p className="distribution-note">Campus chilled water is reported as thermal ton-hours. The electricity total includes the supply and return/exhaust fans and any electric heating. Coil capacity scales with maximum supply airflow.</p>:<details className="distribution-note"><summary>How fan electricity, stage, on-time, and derate are calculated</summary><p>Packaged supply airflow varies with ventilation, sensible load and moisture demand. Supply CFM = outdoor CFM + return CFM; infiltration remains in building loads. Fan kW uses the rating-derived reference at AHRI airflow, the cubic fan law, and standard-motor HP/CFM limits. All fan power is counted once and its heat is added after cooling. Capacity and SHR use recovered 300–480 CFM/ton data. Sensible and latent loads determine cooling; supply temperature is calculated for analysis, with no fixed temperature target or dew-point trigger. Modulating hot gas reheat uses recovered heat to raise the supply temperature. Coil and reheat capacities are limited; unmet requirements are exported. Stage times exclude reheat and represent hourly totals, not individual cycles. Curve boundary estimates are flagged separately.</p></details>}
            <div className="table-scroll" tabIndex={0} aria-label="Hourly weather, building loads and equipment performance"><Table className="school-table"><TableHeader><TableRow>
              {["#", "Date", "Time (local)", "Outdoor dry bulb (°F)", "Outdoor wet bulb (°F)", "DHI / DNI / GHI (W/m²)", "Solar heat gain (BTU/hr)", "Sensible cooling (BTU/hr · −)", "Total cooling (BTU/hr · −)", "Building heat need (BTU/hr · +)", "Mixed entering dry bulb (°F)", "Mixed entering wet bulb (°F)", "Outdoor-air fraction", "Supply air (CFM)", "Outdoor air (CFM)", "Return air (CFM)", "Coil leaving dry bulb (°F)", "Final supply dry bulb (°F)", "Reheat (BTU/hr)", "Reheat electricity (kWh)", "Reheat gas (therms)", "Available heat (BTU/hr)", "Available cooling (BTU/hr)", "Heating COP · full output", "Cooling COP · full-output net", "Cooling SHR — curve", "Cooling SHR — operating", "Equipment electricity (kWh)", "Supply fan electricity (kWh)", "Supply fan heat (BTU/hr)", "Fan on-time (min/h)", "Heating source", "Heating stage", "Heating on-time (min/h per unit)", "Heating cycling derate (PLF)", "Cooling stage", "Cooling on-time (min/h per unit)", "Cooling cycling derate (PLF)", "Gas input (therms)", "Unmet heat (BTU/hr)", "Unmet cooling (BTU/hr)", ...(curveResult?.campusCooling?["Campus chilled water (ton-hours)", "Campus chilled-water flow (GPM)", "Campus chilled water circulated (gal)"]:[]), ...(curveResult?.campusBoilerWater?["Boiler coil output (BTU/hr)", "Boiler hot-water flow (avg GPM)", "Boiler hot water circulated (gal)"]:[]), "Status"].map(label => <TableHead key={label}>{label}</TableHead>)}
            </TableRow></TableHeader><TableBody>{rows.map((row, index) => { const p = curveResult?.rows[start + index]; return <TableRow key={start + index}>
              <TableCell>{start + index + 1}</TableCell><TableCell className="date-cell">{row.year}-{pad(row.month)}-{pad(row.day)}</TableCell><TableCell>{pad(row.hour)}:{pad(row.minute)}</TableCell>
              <TableCell>{row.temperatureF?.toFixed(2) ?? "—"}</TableCell><TableCell>{row.wetBulbF?.toFixed(2) ?? "—"}</TableCell><TableCell>{[row.dhi, row.dni, row.ghi].map(v => v === null ? "—" : v.toFixed(0)).join(" / ")}</TableCell>
              {[row.solarGain, row.sensibleCooling, row.totalCooling, row.heating].map((v, i) => <TableCell className="numeric" key={i}>{formatLoad(v)}</TableCell>)}
              <TableCell>{p?.enteringDryBulbF?.toFixed(2) ?? "—"}</TableCell><TableCell>{p?.enteringWetBulbF?.toFixed(2) ?? "—"}</TableCell><TableCell>{p?.outdoorAirFraction?.toFixed(3) ?? "—"}</TableCell>{[p?.supplyCfm,p?.actualOutdoorAirCfm,p?.returnAirCfm,p?.coilLeavingDryF,p?.supplyDryF,p?.reheatDelivered,p?.reheatElectricity,p?.reheatGasTherms].map((value,i)=><TableCell key={`airside-${i}`}>{value?.toLocaleString(undefined,{maximumFractionDigits:i<3||i===5?0:2})??"—"}</TableCell>)}<TableCell>{formatLoad(p?.availableHeating ?? null)}</TableCell><TableCell>{formatLoad(p?.availableCooling ?? null)}</TableCell>
              <TableCell>{p?.heatingCop?.toFixed(2) ?? "—"}</TableCell><TableCell>{p?.coolingCop?.toFixed(2) ?? "—"}</TableCell><TableCell>{p?.coolingShr?.toFixed(3) ?? "—"}</TableCell><TableCell>{p?.coolingOperatingShr?.toFixed(3)??"—"}</TableCell>
              <TableCell>{p?.electricity?.toFixed(2) ?? "—"}</TableCell><TableCell>{p?.fanElectricity?.toFixed(2) ?? "—"}</TableCell><TableCell>{formatLoad(p?.fanHeat ?? null)}</TableCell><TableCell>{p?.fanOnMinutes?.toFixed(0) ?? "—"}</TableCell><TableCell>{!p||p.heatingElectricity===null?"—":p.backupActive?systems[activeSystem]?.backupHeating==="gas"?"Natural gas backup":"Electric resistance backup":systems[activeSystem]?.heating==="heat-pump"?"Heat pump":systems[activeSystem]?.heating==="gas"?"Natural gas":"Electric resistance"}</TableCell>{[p?.heatingStage,p?.heatingOnMinutes,p?.heatingDerate,p?.coolingStage,p?.coolingOnMinutes,p?.coolingDerate].map((value,i)=><TableCell key={`operation-${i}`}>{value ?? "—"}</TableCell>)}<TableCell>{p?.gasTherms?.toFixed(4)??"—"}</TableCell><TableCell>{formatLoad(p?.unmetHeating ?? null)}</TableCell><TableCell>{formatLoad(p?.unmetCooling ?? null)}</TableCell>{curveResult?.campusCooling&&<><TableCell>{p?.deliveredCooling==null?null:(p.deliveredCooling/BTU_PER_TON_HOUR).toFixed(2)}</TableCell><TableCell>{waterFlowGpm(p?.deliveredCooling,curveResult.scenario.campusWaterDeltaF)?.toFixed(2)}</TableCell><TableCell>{waterGallons(p?.deliveredCooling,curveResult.scenario.campusWaterDeltaF)?.toFixed(1)}</TableCell></>}{curveResult?.campusBoilerWater&&<><TableCell>{formatLoad(p?.campusBoilerCoilOutput??null)}</TableCell><TableCell>{waterFlowGpm(p?.campusBoilerCoilOutput,curveResult.campusBoilerWater.deltaF)?.toFixed(2)}</TableCell><TableCell>{waterGallons(p?.campusBoilerCoilOutput,curveResult.campusBoilerWater.deltaF)?.toFixed(1)}</TableCell></>}<TableCell>{!p?"Equipment selection pending":p.electricity===null||p.gasTherms===null?"Required data unavailable":(p.unmetHeating??0)>1||(p.unmetCooling??0)>1?"Unmet load":(p.unmetReheat??0)>1?"Reheat shortfall":"Calculated"}</TableCell>
            </TableRow>; })}</TableBody></Table></div>
            <div className="table-pagination"><div className="rows-control"><span>Rows</span><Choice id="page-size" label="Rows per page" value={pageSize} onChange={v => {setPageSize(v); setPage(1);}}>{[25, 50, 100].map(n => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</Choice><span className="record-range" aria-live="polite">{(start + 1).toLocaleString()}–{Math.min(start + Number(pageSize), total).toLocaleString()} of {total.toLocaleString()}</span></div><Pagination className="page-nav"><PaginationContent><PaginationItem><button className="page-button" aria-label="First page" disabled={page === 1} onClick={() => setPage(1)}><ChevronsLeft size={17}/></button></PaginationItem><PaginationItem><button className="page-button" aria-label="Previous page" disabled={page === 1} onClick={() => setPage(p => p - 1)}><ChevronLeft size={17}/></button></PaginationItem><PaginationItem><span className="page-count">{page} / {pages}</span></PaginationItem><PaginationItem><button className="page-button" aria-label="Next page" disabled={page >= pages} onClick={() => setPage(p => p + 1)}><ChevronRight size={17}/></button></PaginationItem><PaginationItem><button className="page-button" aria-label="Last page" disabled={page >= pages} onClick={() => setPage(pages)}><ChevronsRight size={17}/></button></PaginationItem></PaginationContent></Pagination></div>
            <div className="table-notes"><Info size={15}/><p>Equipment energy includes heating, cooling and supply-fan operation. Fan heat is included in the load balance. Values are screening estimates; calculation assumptions are available in the engineering guide and CSV. {result.data.rows.some(r => r.temperature === null || r.humidity === null) ? "Missing inputs leave dependent results blank." : ""}</p></div>
          </>}
        </TabsContent>
      </Tabs>
      <div className="model-note"><Info size={18}/><p><strong>Modeled climate, not observed weather.</strong> Sup3rCC represents a possible climate under the selected scenario.</p></div>
    </main>
    <footer><span>Climate data from <a href={DOCS} target="_blank" rel="noreferrer">NLR’s Sup3rCC</a></span><span>City and town locations: <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">GeoNames</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a></span></footer>
  </div>;
}
