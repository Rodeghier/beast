# BEAST Repository Reading Guide

An engineering handbook for readers with basic Python experience


## 1 What this guide helps you do

Read this repository as a set of connected engineering worksheets. The website collects inputs and obtains weather and price data. The building model calculates thermal demands. The equipment model selects units and converts delivered loads into equipment energy. Billing and emissions calculations use that energy afterward.

The central distinction is between **building demand**, **equipment delivery**, and **purchased energy**. These quantities live in different objects and different files. Following those boundaries makes the program much easier to understand than reading every file from the top of the folder tree.

You already know load calculations and equipment selection. This guide explains how the program represents those ideas, where to find them, how its TypeScript resembles Python, and what must be checked when making a change. It describes the implementation that is present in this checkout; it is not a claim of field-calibrated equipment performance.

The companion code annotations explain the purpose of functions, the units crossing a boundary, and the reason for important branches. They are source comments, so they do not appear on the website. The guide and annotations describe the existing calculation behavior.

Keep this Markdown document with the source. The Word handbook contains the same main material in a format suitable for reading or printing. The website's `public/engineering-guide.pdf` is a separate engineering reference about the equations; this handbook explains how the repository implements and connects them.

### A useful reading order

1. Read `lib/equipment.ts` to learn what an equipment combination means.
2. Read `lib/school.ts`, starting with the assumptions and `simulateSchool`.
3. Read `lib/solar.ts` and `lib/mixed-air.ts` for the two supporting physical calculations.
4. Read the cooling and heating evaluators, then `lib/equipment-model.ts`.
5. Read `lib/utility-billing.ts` and `lib/emissions.ts`.
6. Read `app/page.tsx` to see how the website connects those calculations.
7. Read the API routes and Python data-preparation scripts when you need to change a source or troubleshoot a connection.

Do not start by reading installed packages, generated place records, or every reusable visual component. They matter to the application, but they do not explain its heat balance.

## 2 The repository as an engineering system

The program has three operating areas. The **browser** holds the current user inputs and runs the load, mixed-air, equipment, billing and display calculations. The **server routes** locate places and obtain provider data while keeping credentials on the server. The **offline Python tools** prepare equipment datasets, place records and reference documents before the website runs.

The ordinary simulation path is:

```text
City and state
  -> locations API -> selected coordinates
  -> climate API -> weather CSV
  -> parseClimateCsv -> ClimateRow[]
  -> simulateSchool -> SchoolRow[]
  -> simulateEquipment (fixed design-day selection) -> EquipmentResult
  -> annualPerformance -> annual and monthly metrics
  -> result cards, graphs and CSV downloads
```

Sizing runs alongside that annual path:

```text
Selected coordinates
  -> design-conditions API -> nearby ASHRAE station choices
  -> buildDesignSizing -> design-day SchoolRow[]
  -> autosizePackaged -> PackagedSelection
  -> simulateEquipment with annual SchoolRow[] -> EquipmentResult
```

`[]` means a list or array. The same hourly position is retained through the weather, building and equipment arrays. For example, weather row 100, building row 100 and equipment row 100 refer to the same hour. Several exports combine them by array position, so changing row ordering in only one stage is unsafe.

The equipment fitting path is separate:

```text
Supplied equipment PDF
  -> Python extraction and fitting
  -> reviewed JSON coefficients and CSV records
  -> application data in lib/data
  -> TypeScript curve evaluation during a simulation
```

The browser does not run Python or fit a fresh curve for each simulation. It evaluates coefficients that have already been prepared.

## 3 How the folders are organized

| Folder or file | What it contains | How to approach it |
| --- | --- | --- |
| `app/page.tsx` | Main screen and calculation coordination | Read after the physical models |
| `app/api/` | Server endpoints for places, weather and location energy data | Read for connection problems |
| `components/` | Building and equipment forms, result cards and charts | Read when changing the interface |
| `components/ui/` | Reusable visual building blocks | Usually leave alone for engineering changes |
| `lib/` | Physical models, curve evaluators, parsing and billing logic | Main engineering reading area |
| `lib/data/` | Equipment JSON, EPA data and generated place records | Inspect schemas and a few records rather than every line |
| `public/` | Files served directly to visitors, including reference PDFs and CSVs | Refresh when associated data change |
| `scripts/` | Python preparation tools, JavaScript checks and launch helpers | Read the relevant tool before running it |
| `wrangler.jsonc` | Direct Cloudflare Worker configuration | Hosting name entry point and runtime compatibility |
| `docs/HOSTING.md` | Local setup secrets and deployment instructions | Read before running or publishing |
| `db/`, `drizzle/`, `examples/d1/` | Optional database scaffold and examples | Not part of the current analysis path |
| `docs/` | This repository handbook | Start here and keep it with the code |
| `package.json` | JavaScript dependencies and named commands | Read before installing or launching |
| `tsconfig.json` | TypeScript/compiler configuration and import aliases | Consult when an import or type check fails |

Folders such as `node_modules`, `dist`, `.wrangler`, `.sites-runtime`, `work` and `outputs` have different roles. `node_modules` contains installed dependencies. `dist` is a generated build. `.wrangler` holds current local runtime state. An older ignored `.sites-runtime` cache may remain on an existing machine, but no project command reads it. `work` and `outputs` are ignored working areas that may exist on this machine but are not guaranteed to exist in a fresh clone.

The original equipment PDFs are not bundled with the public website. A fresh clone therefore has the application datasets but may not have the PDFs or scientific-Python dependencies needed to reproduce those datasets.

## 4 Reading TypeScript with Python knowledge

Most application files end in `.ts` or `.tsx`. TypeScript is JavaScript with declarations that let a compiler check the kinds of values passed around. `.tsx` also permits JSX, the HTML-like screen descriptions used by React. Python remains the language of the extraction and fitting scripts.

### Syntax you will encounter frequently

| TypeScript expression | Python comparison | Meaning in this repository |
| --- | --- | --- |
| `const x = value` | `x = value` | Create a binding that cannot be reassigned |
| `let x = value` | `x = value` | Create a binding that may be reassigned |
| `number` | `float` or `int` | Numeric value; units still need comments or field names |
| `SchoolRow[]` | `list[SchoolRow]` | Array of hourly building records |
| `{ heating: 70 }` | `{"heating": 70}` | Object with named fields |
| `row.heating` | `row["heating"]` | Read a named field |
| `number \| null` | `float \| None` | A number or an explicitly unavailable value |
| `===`, `!==` | `==`, `!=` | Equality or inequality without coercing types |
| `&&`, `\|\|`, `!condition` | `and`, `or`, `not condition` | Boolean logic, with short-circuit evaluation |
| `x ** 2` | `x ** 2` | Exponentiation |
| `Math.max(0, x)` | `max(0, x)` | Limit a load to zero or greater |
| `test ? a : b` | `a if test else b` | Conditional expression |
| `value ?? fallback` | Explicit check for `None` | Use fallback only for null or undefined |
| `object?.field` | Check object before field access | Return undefined when the object is absent |
| `value!` | No direct runtime equivalent | Tell TypeScript that the value is present |

The last expression is especially important. In `r.sensibleCooling!`, the exclamation mark is a compiler assertion and does not change the number. In `!validCooling(r)`, it is a Boolean negation. They look similar but do different jobs.

`const` does not make an object immutable. The code normally replaces React input objects with copies so that changes are visible to React. The spread expression below copies the old fields and replaces one value:

```typescript
onSchool({ ...school, heatingF: 68 });
```

A Python comparison is:

```python
new_school = {**school, "heatingF": 68}
on_school(new_school)
```

### Mapping filtering and summing

`map` transforms every array item, `filter` keeps selected items, and `reduce` combines items into one result. They are familiar operations written with a different syntax:

```typescript
const temperatures = rows.map(row => row.temperatureF);
const heatHours = rows.filter(
  row => row.heating !== null && row.heating > 0
);
const total = values.reduce((sum, value) => sum + value, 0);
```

```python
temperatures = [row["temperatureF"] for row in rows]
heat_hours = [row for row in rows
              if row["heating"] is not None and row["heating"] > 0]
total = sum(values)
```

An arrow function such as `row => row.heating` is a short function. Destructuring such as `const { count, model } = selection` extracts named fields. An `export` makes a function available to other files; an `import` brings it into the current file. The `@/` import prefix resolves from the repository root through the TypeScript configuration.

### Asynchronous code

`async` functions return a Promise, which represents a result that will be available later. `await fetch(...)` waits for a network response without treating it as an immediate local value. Provider failures must be handled with `try/catch` or a settled result.

In the location-energy route, `Promise.allSettled` starts independent provider operations and records whether each succeeded. This is why an unavailable gas-price connection does not automatically erase electricity tariff or EPA region information.

## 5 The three main hourly records

Follow the objects before following the screen. Their type declarations are a compact description of the calculation inputs and outputs.

| Record | Defined in | Main contents |
| --- | --- | --- |
| `ClimateRow` | `lib/csv.ts` | Timestamp, Celsius dry bulb, percent RH and irradiance |
| `SchoolRow` | `lib/school.ts` | Climate fields plus building heat/moisture demands and zone conditions |
| `EquipmentHour` | `lib/equipment-model.ts` | Delivered/unmet loads, available capacity, COP, fan quantities and energy |
| `PackagedSelection` | `lib/equipment-model.ts` | Catalog model, count, supply airflow, reference capacity and coverage |
| `EquipmentResult` | `lib/equipment-model.ts` | Scenario, selection, hourly array, error and summary |
| `AnnualPerformance` | `lib/utility-billing.ts` | Monthly and annual energy, cost, emissions and availability reasons |

An `EquipmentScenario` is an input choice, not a calculated result. It identifies heating type, required cooling choice, efficiency family, boiler size class, fuel and firing mode, and the internal curve-range policy. `newScenario` creates these choices and `scenarioName` derives the display name. The large commercial boiler path uses CBLE-4D hot-water rating data; see the equipment model section below.

### Units and signs to keep beside you

| Quantity | Representation |
| --- | --- |
| Imported weather temperature | Celsius in `ClimateRow.temperature` |
| Outdoor and entering curve temperatures | Fahrenheit in fields ending in `F` |
| Solar irradiance | W/m² |
| Building heating demand | Positive BTU/hr |
| Stored sensible and latent cooling demands | Zero or negative BTU/hr |
| Equipment cooling demand used internally | Positive BTU/hr after sign conversion |
| Available delivered and unmet capacities | BTU/hr |
| Hourly equipment electricity | kWh for one hour |
| Hourly gas input | Therms for one hour |
| Humidity ratio | kg/kg or lb/lb dry air, numerically equivalent ratios |
| Annual site energy | MMBtu |
| Emissions helper output | kg CO₂e |
| Annual emissions display | Metric tonnes CO₂e |

`null` is an engineering availability statement. A valid zero means no use or no load. An unavailable value means the program cannot establish the quantity from the available inputs. Replacing null with zero can produce an apparently complete but incorrect annual result.

## 6 Reading the building load model

Open `lib/school.ts` and locate these symbols in order: `DEFAULT_SCHOOL`, `SCHOOL_FIELDS`, `validateSchool`, `simulateSchool`, `summarizeLoads` and `schoolCsv`.

The total conditioned floor area is `floorAreaFt2` in `DEFAULT_SCHOOL`, initially 150,000 ft². It is editable alongside `stories` (number of floors) and `ceilingFt` (conditioned height per floor). Area includes all floors combined. The footprint is area divided by floors, and conditioned volume is area times height per floor. Do not multiply that volume by floors again. The internal filename reflects an earlier building use; it is the active single-zone building model.

`DEFAULT_SCHOOL` contains thermostat, occupancy, outdoor-air, internal-gain and solar-geometry assumptions. `SCHOOL_FIELDS` provides form labels, units, limits and input increments. If you add an editable assumption, you need its model field and its form definition, not just a new textbox.

Annual loads use separate editable thermostat deadbands in Indoor conditions. The occupied default is ±2 °F. The unoccupied default is ±5 °F, applied to the setback temperatures. With the default 60 °F heating and 85 °F cooling setbacks, the effective unoccupied thresholds are 55 °F and 90 °F. Design sizing uses the entered setpoints directly.

`validateSchool` checks individual ranges and relationships. Heating setpoints must be below cooling setpoints. Unoccupied conditions must represent setbacks in the expected direction. Occupied start time must precede the end time. A returned string is the reason an input set cannot be used; a returned null means the assumptions passed these checks.

### One hour through simulateSchool

1. Determine weekday and whether the hour is occupied. The model uses the weather calendar, weekday and weekend occupied periods, and a June–August factor for school types. An overnight period can extend into the next day.
2. Calculate occupants, scheduled ventilation, infiltration and active thermostat setpoints.
3. Convert outdoor temperature to Fahrenheit and calculate the overall heat-transfer coefficient.
4. Calculate solar gain, lighting gain, equipment gain and occupant sensible gain.
5. Solve the hourly sensible balance with heat storage in the enabled interior and envelope mass nodes.
6. Limit the free-float temperature to the active setpoints and carry the resulting mass temperatures into the next hour.
7. Calculate latent cooling from outdoor-air moisture and occupant moisture.
8. Store cooling demands with negative signs and heating with a positive sign.

This steady-state conductance calculation provides the starting point for the hourly model and is also used for design-day loads.

```python
infiltration_cfm = ach * floor_area * height / 60
ventilation_cfm = people * cfm_per_person + floor_area * cfm_per_ft2
outdoor_cfm = infiltration_cfm + ventilation_cfm
envelope_ua = roof_u * roof_area + wall_u * opaque_wall_area + window_u * window_area
slab_ua = slab_f2 * exposed_slab_perimeter
K = envelope_ua + slab_ua + 1.08 * outdoor_cfm
```

The slab term implements the perimeter method: `Q_loss = F2 × perimeter × (T_indoor − T_outdoor)`. The modeled slab perimeter is the rectangular ground-floor footprint perimeter; the selected F2 is in BTU/hr·ft·°F. Its conductance is included in `K`, so it contributes to the hourly heating and sensible-cooling balances.

Scheduled ventilation is off outside occupied hours; infiltration remains in all hours. The code also applies fractional summer occupancy, so do not copy the example as an unconditional all-hour ventilation instruction.

The internal gain schedules retain 10% of full lighting and 25% of full equipment power when unoccupied. Their watts become sensible heat in the load balance. The equipment-energy result does not separately bill those lighting and plug-load watts.

### Hourly heat storage

The annual calculation uses an implicit hourly heat balance in `lib/thermal-mass.ts`. Each shell node has half the assembly's thermal resistance on either side. The model carries the old zone-air temperature with a sensible capacity of 0.018 BTU/(ft³·°F) times conditioned volume. This is enabled with any active solid mass node. The interior node represents partitions, elevated floors and furnishings. Window solar and the radiant portions of lighting, plug loads and people enter the interior and ground slab nodes in proportion to their air-side conductances. The slab uses 25% of its entered areal capacity. Convective gains enter the air balance immediately, and latent gains follow the separate humidity calculation. Air and mass states initialize at the start of the weather series and after missing weather.

Cooling design uses `lib/radiant-time-series.ts`. It applies ASHRAE Handbook—Fundamentals (2025), Chapter 18, equations 30–33 and exterior-zone radiant factors in Tables 22–23. For each repeating 24-hour profile at the occupied cooling setpoint:

1. Form wall and roof heat inputs from outdoor temperature and sol-air gains. Use the Chapter 18 horizontal sky loss approximation of 20 BTU/(hr·ft²) at unit emittance on the roof. Form wall and roof periodic conduction factors from each editable U-value and the capacitance of a single midpoint node.
2. Split heat gains into radiant and convective portions using Table 17 and the entered lighting and equipment fractions. Defaults are 55% radiant for lighting, 30% for equipment and 60% for occupant sensible gains. Outdoor-air and latent loads receive no radiant delay.
3. Convolve direct beam solar with the solar factors. Convolve diffuse solar, radiant conduction and radiant internal gains with the nonsolar factors. Add the convective components for each design hour.

Window solar uses the entered SHGC and solar multiplier with no specific interior shade model. RTS factors interpolate glazing between the table's 10%, 50% and 90% entries and interpolate between carpeted and bare-floor entries. The automatic construction class is a BEAST estimate from interior capacity plus active slab capacity per conditioned floor area. Light is below 75 kJ/(m²·K), medium is 75 to below 150, and heavy starts at 150. The user can select an explicit construction class and carpet coverage. Design CSV metadata records the interpolated factors and the selected class. The model represents a single zone, with lumped envelope conduction and no room-by-room surface heat balance.

### A numerical load example

For a steady-state hour with `K = 10,000 BTU/hr/F`, outdoor DB 90°F, cooling setpoint 75°F and total sensible gains of 100,000 BTU/hr, sensible cooling demand is 250,000 BTU/hr. The stored `sensibleCooling` field is −250,000. If the heating setpoint is 70°F, heating demand is zero for that same example.

The signed cooling balance is retained before clipping. It is used later when fan heat is added. This matters during ventilation-only operation: enough fan heat can create a cooling requirement, but the thermostat deadband must be respected.

For latent demand, outdoor and indoor humidity ratios are converted to grains/lb for the `0.68 × CFM × Δgrains` expression. Occupant latent heat is added. A negative net moisture contribution is limited so the model does not invent humidification demand.

## 7 Solar gain and psychrometrics

`lib/solar.ts` reads the weather grid coordinates and UTC offset with `solarLocation`. These may differ from the searched city-center coordinates. It estimates solar position at the hourly midpoint, then resolves irradiance onto four rotated vertical faces and a horizontal roof.

The rectangular footprint comes from floor area divided by stories and the entered plan aspect ratio. Window gains use glazing area, SHGC and the solar multiplier. Opaque wall gains use wall absorptance; roof gains use roof absorptance. Each uses its corresponding U-value, irradiance, opaque area and exterior film coefficient in the sol-air correction.

The roof and wall U-values are shared with `school.ts`. The school model calculates conductive envelope UA from roof, opaque-wall and window area using the rectangular geometry, floor area, stories and ceiling height. The window U-value applies to the glazed fraction of gross façade area. Window solar gains are calculated with SHGC. Those same U-values also affect the added opaque solar term. Slab edge UA is F2 multiplied by the ground-floor footprint perimeter and is added to envelope UA for the hourly heat balance.

`school.ts` also contains saturation-pressure, dew-point and humidity-ratio functions. They use Celsius internally. `mixed-air.ts` uses those relations and an enthalpy equation to obtain entering wet bulb. These functions return null for invalid or unsupported physical states rather than guessing a replacement.

A zero-irradiance hour can have a valid zero solar gain without solar-position metadata. A positive-irradiance hour requires usable coordinates and time-zone metadata. Missing radiation is different from nighttime zero radiation.

## 8 Mixed entering air

Read `airContext`, then `mixAir` in `lib/mixed-air.ts`. `airContext` prepares outdoor and return humidity ratio and enthalpy. Return DB is the free-float zone estimate limited by active setpoints; return RH is the entered indoor target.

`mixAir` uses outdoor fraction `min(1, scheduled ventilation / installed supply CFM)`. Requests above supply produce 100% outdoor air and `unmetVentilationCfm`, not extra units. Building heat/moisture loads retain the full requested ventilation for a conservative thermal check. Invalid psychrometrics or nonpositive supply still return null. Equipment CSVs export `Unmet_ventilation_CFM`; equipment cards show affected hours and peak airflow deficit.

For a hypothetical supply of 4,000 CFM and scheduled ventilation of 400 CFM, the outdoor fraction is 0.10. The mixed humidity ratio is 90% return plus 10% outdoor, and mixed enthalpy is blended with the same fractions. The program then solves mixed dry bulb from enthalpy and humidity ratio and inverts the wet-bulb relation by bisection.

Wet bulbs and relative humidities are not directly averaged. CFM fractions approximate dry-air mass fractions at standard conditions. Infiltration remains in the building-load calculation but is excluded from this rooftop mixer.

Installed airflow equals unit count multiplied by the catalog's fixed maximum cooling airflow per unit. This explains why sizing and mixed-air calculation interact: a different count changes outdoor-air fraction and coil entering conditions. A capacity check made before updating that airflow would use the wrong entering state.

Supply-fan heat is applied later in the sensible/heating balances. It is not added to entering air again in this mixer.

### Current packaged-airside path

The website defaults to variable airflow. Packaged cooling uses modulating hot gas reheat (MHGRH). Both the variable and constant dropdown choices use the physical airside model in `lib/variable-airside.ts`. Constant mode holds running fans at each unit's AHRI reference airflow, capped by the standard-motor limit. It does not hold airflow at 480 CFM/ton. That maximum catalog airflow is the normalization basis of the cooling-capacity data, a different quantity from AHRI reference airflow.

`solveVariableAirside` solves each installed group's nominal-tonnage share. It removes scheduled mechanical-ventilation heat and moisture from the zone demand before conditioning mixed outdoor and return air, preventing double counting. Infiltration remains a zone load and is excluded from the mixer. Airflow candidates are ranked by service before purchased input energy. The model uses sensible and latent demand rather than a fixed supply-temperature target or dew-point trigger.

The controller conserves modeled sensible-plus-latent cooling while correcting coil-leaving air for nonnegative humidity and saturation consistency. It solves duty against this corrected state, checks full available output before reporting a shortfall, and enforces a provisional 45 F minimum coil-leaving temperature. Fan heat enters downstream; primary heat and reheat then establish final supply temperature. Reheat changes dry bulb without adding moisture. Source-curve SHR and final operating SHR can therefore differ.

The `simulateFixedAirflowReference` entry point preserves the `mixAir` and fixed-rating fan worksheet for reference calculations. Sections below label the older arithmetic where it remains useful for tracing ratings and stages. See `docs/VARIABLE_AIRFLOW.md` and `docs/MHGRH.md` for focused technical notes.

## 9 Equipment curves and ratings

The equipment JSON datasets have different jobs. Keep those jobs distinct when adding or replacing data.

| Application dataset | Runtime reader | Role |
| --- | --- | --- |
| `lib/data/precedent-airflow-cooling.json` | `airflow-cooling.ts` | Current shared temperature/airflow capacity surface and per-source-unit SHR numerators |
| `lib/data/mhgrh.json` | `mhgrh.ts` | Interpolated hot-gas reheat temperature-rise limits |
| `lib/data/shared-cooling-capacity.json` | `packaged-cooling.ts` | Maximum-airflow reference curve used by legacy checks and sizing seeds |
| `lib/data/precedent-cooling.json` | `packaged-cooling.ts` | Source reference capacities, SHR fits and domains; original capacity fits retained as provenance |
| `lib/data/precedent-heating.json` | `packaged-heating.ts` | Per-unit net heating capacity and total kW fits |
| `lib/data/precedent-unit-ratings.json` | `unit-ratings.ts` | Nominal cooling system kW and inferred fan component |

The internal dataset filenames are retained source identifiers. The user-facing reference downloads use generic `packaged-` filenames. Do not rename data files without also updating their imports and preparation tools.

### Current airflow-dependent cooling evaluator

`lib/airflow-cooling.ts` evaluates one anchored quadratic capacity surface using outdoor DB, entering WB, entering DB and CFM per nominal ton. Source airflows are 300, 360, 400, 440 and 480 CFM/ton. The reference is each unit's actual catalog capacity at 95 F outdoor, 67 F entering WB, 80 F entering DB and 480 CFM/ton; nominal tons times 12,000 is not substituted. Individual SHR numerator fits divided by the shared normalized capacity give source SHR, clipped to 0-1.

The data preserve 7,260 source slots, with 7,192 accepted samples after the two existing 17.5-ton exclusions. Capacity relative RMS error is 1.983%, and whole-unit holdout RMS is 2.046%. SHR RMS is 0.002256; holding out 400 CFM/ton gives 0.002125 RMS. These are catalog-fit errors, not estimates of building simulation accuracy. The Precedent fit covers 24 size and efficiency combinations. IntelliPak adds 30 models that interpolate individual cooling tables, including seven eFlex cooling tables and four eFlex heat-pump cooling tables. Temperature boundaries follow source coverage; airflow is never extrapolated.

### Maximum-airflow reference evaluator

`coolingPoint` takes outdoor DB, entering WB and entering DB in Fahrenheit. It checks the valid domain, creates normalized temperature variables and forms polynomial terms. A coefficient/term dot product gives normalized capacity. Multiplication by the unit's reference capacity gives gross BTU/hr.

The normalized reference is outdoor 95°F, entering WB 67°F and entering DB 80°F. The reference capacity is supplied for each model at its fixed airflow; it is not simply nominal tons times 12,000. Runtime `COOLING_MODELS` applies one common capacity polynomial to the 24 Precedent size and efficiency combinations. `SOURCE_COOLING_MODELS` preserves the original fits for verification. The SHR numerator is divided by its original source denominator (`shr_capacity_coefficients`), not the new pooled capacity polynomial, preserving the supplied SHR relationship. SHR remains limited to zero through one.

### Shared curve and added sizes

`fit-shared-cooling-capacity.py` reads the accepted maximum-airflow CSV, normalizes by each source reference, and fits the same anchored quadratic terms with equal total weight per source model. It writes `shared-cooling-capacity.json`; `--check` verifies reproducibility. The current relative RMS fit error is 1.75%; leave-one-size-out error is 1.87%. That validation covers original source sizes, not the added large sizes.

`lib/intellipak-performance.ts` interpolates Trane IntelliPak RT-PRC121H-EN cooling tables 36–65 for 30, 40, 50, 55, 60, 70, 75, 90, 105, 115 and 130 tons. Standard and high-efficiency tables are available through 90 tons. The 105, 115 and 130 ton entries are standard efficiency. `lib/data/intellipak-performance.json` stores cooling points in CFM, entering DB, outdoor DB and entering WB order, with each point pairing gross total and sensible MBh. Sensible capacity divided by total capacity gives SHR. Fixed-reference sizing uses each table’s maximum CFM. Airside calculations evaluate the table at modeled flow. The standard/high cooling steps come from General Data tables 21, 22 and 24. eFlex cooling uses 15–100% variable capacity, as does IntelliPak heat-pump heating. For eFlex heat-pump scenarios, sizing uses the reversible model's cooling table at 30, 40, 50 and 60 tons. The remaining eFlex sizes use the cooling-only table with the modeled eFlex heating curve. Electrical input and fan power retain the 25-ton Precedent proxy, with the high-efficiency cooling proxy used for eFlex. The CSV identifies the installed catalog tables and the heating extrapolation.

### Heating evaluator

`heatingModelFor` matches nominal size and efficiency family, permitting a shared heating table where the source uses one. `heatingPoint` evaluates fourth-degree normalized capacity and second-degree normalized power terms. Both are anchored at outdoor 47°F and entering DB 70°F.

Precedent heating follows the catalog basis for integrated net capacity and total power, including its fan and defrost treatment. IntelliPak heating capacities come from eFlex tables 68–71 at 70% outdoor RH and include fan heat. The grid stores MBh in CFM, entering DB and outdoor DB order. Heating uses each cooling table’s maximum published CFM as reference airflow. At 55 tons it blends the 50- and 60-ton tables at equivalent CFM/ton. Above 60 tons it scales the 60-ton surface by nominal tons/60 at equivalent CFM/ton. Electrical input uses 25-ton Precedent power scaled by nominal tons/25 and held at the proxy’s 72 °F upper outdoor limit through the rest of the IntelliPak heating range. The equipment model separates its inferred fan contribution before applying hourly coil duty. The heating COP is calculated from fitted net capacity divided by fitted total power after the BTU/hr-to-kW conversion.

### Nominal cooling input and fan lookup

`unitRatingFor` matches size and efficiency family. Nominal total cooling kW is held constant at full output because no operating-temperature power correction is supplied. The inferred supply-fan heat is rated gross capacity minus rated net capacity. Inferred fan kW is that heat divided by 3412.141633.

The source is the supplied Trane catalog PKGP-PRC023F-EN extract `Unit_data_full.pdf`, general-data tables 6 and 7, printed pages 24–29. Table 6 supplies standard-efficiency ratings; table 7 supplies high-efficiency ratings. `scripts/extract-unit-data.py` reads the rows labeled “Gross Cooling Capacity,” “AHRI Net Cooling Capacity” and “System Power (kW)” into `lib/data/precedent-unit-ratings.json` and `public/references/packaged-unit-ratings.csv`. The source PDF is not bundled. These fixed nominal/AHRI ratings are separate from hourly gross cooling capacity evaluated at actual mixed-air conditions and selected airflow.

For the standard 3-ton WSK036, gross cooling is 38,000 BTU/hr and AHRI net cooling is 37,000 BTU/hr. The inferred fan heat is 1,000 BTU/hr and fan input is approximately 0.2931 kW. Net cooling accounts for fan motor heat; gross cooling excludes that heat. `bankRatings` sums each group's per-unit fan value times its installed count. Extended sizes scale the selected family's 25-ton rating as described above. The rating estimate anchors fan input at AHRI airflow; current operation scales it with actual flow as described below. Legacy reference operation holds this rating estimate constant.

`lib/variable-fan.ts` applies `fan kW = reference kW * (actual CFM / AHRI CFM)^3`. Standard-motor shaft HP limits are converted to electrical ceilings using provisional 90% motor and 97% drive efficiency. If the cubic curve reaches the ceiling before 480 CFM/ton, attainable maximum CFM is reduced. RPM limits do not constitute an operating RPM curve. High-static motors are excluded; larger proxies scale the 25-ton assembly.

All fan electricity is assumed to heat the supply air. A provisional 20% maximum-flow floor applies without compressors, while compressor airflow stays within catalog coverage. The cubic law assumes a fixed resistance curve; static-pressure reset and part-load motor/drive efficiency maps are unavailable. No airflow-dependent compressor input map was recovered. Heating retains its nominal-airflow capacity/power basis, removing the original rating fan before adding actual fan input; no heating-capacity airflow correction is invented.

## 10 Temperature range policy

The strict curve evaluators and the operating evaluators are separate on purpose. `coolingPoint` and `heatingPoint` accept only covered inputs. `operatingCoolingPoint` and `operatingHeatingPoint` apply the selected internal range policy.

Bounded screening is the scenario default. It first tries actual conditions. If necessary, it evaluates at covered boundary conditions. Strict mode instead returns null. The policy is represented in `EquipmentScenario.rangeMode`; the current interface does not expose a separate range-mode input panel.

Heating coverage is rectangular, so bounding individual axes is enough. Cooling includes a more restrictive sloping face for the 25-ton models. `closestCoolingInput` projects onto the full covered domain in normalized fit coordinates; a simple rectangular limit could still leave a point outside that domain.

The variables `curveOutdoorF`, `curveWetF` and `curveDryF` record where the equipment curve was evaluated. Actual weather and mixed entering conditions are retained separately. Changing a curve input for screening does not change the physical weather used to calculate the building load.

Cooling source coverage is generally outdoor 85–125°F, entering WB 61–73°F and entering DB 75–90°F. Standard 10-ton outdoor coverage ends at 120°F. Heating source coverage is outdoor −8–72°F and entering DB 40–80°F. Boundary-held performance beyond those limits is an estimate; cold-weather heating performance can be overstated.

## 11 How automatic selection works

### Current selection and legacy seed search

The page runs `optimizeVariablePackagedBank` in `lib/equipment-sizing.worker.ts` and passes the selected bank to `simulateEquipment`. The worker request key includes heating mode, efficiency, packaged cooling, curve range, stage preference and airflow mode. The search rechecks cooling and ventilation feasibility under the selected airflow mode.

`simulateEquipment` calls `optimizeVariablePackagedBank` in `lib/variable-sizing.ts` only when its prepared-selection argument is omitted (`undefined`) for a physical-airside scenario. Explicit `null` does not request sizing. This distinction matters when comparing direct-call checks with the browser path.

The nonlinear helper starts with a legacy seed, expands seed groups if necessary and examines homogeneous alternatives. It checks selected airflow mode, fan limits, ventilation and sensible/latent cooling at occupied design hours. Ventilation can reject a candidate here; heating remains diagnostic. Among evaluated feasible banks it prefers fewest units, then lowest nominal tons. It always reports `optimizationComplete=false`, so a global minimum is not proven. Unknown curve checks remain flagged and excluded. It uses default electric-reheat ranking rather than optimizing annual energy or guaranteeing every reheat demand. These checks describe the helper, not the prepared selections currently supplied by the page.

The linear optimizer described below is both the current page's selection path and the nonlinear helper's seed search.

Start with `lib/design-sizing.ts`. Annual `schoolRows` calculate energy and unmet loads; a separate `designSizing.rows` supplies equipment sizes. The server route `/api/design-conditions` calls `nearestDesignStations` in `lib/ashrae-design-stations.ts`, returning the ten nearest complete stations within 250 km. The catalog stays on the server. Results initially select the nearest station, with an engineer override for nearby climate/elevation differences.

The local catalog contains 1,724 complete U.S. stations from the EnergyPlus team's public ASHRAE 2017 design-condition distribution. The source URL and ZIP SHA-256 are embedded in `lib/data/ashrae-design-2017-us.json`. This is the 2017 edition. `scripts/build-ashrae-design-data.py --source PATH_TO_ZIP` reproduces it. Incomplete source records are excluded. No annual-weather percentile or annual maximum substitutes for missing published conditions.

Building assumptions select 1% cooling and 99% heating by default; published 0.4%/2% cooling and 99.6% heating alternatives are available. `buildDesignSizing` first generates 96 hourly load rows, then retains only scheduled occupied hours: one winter day and three summer days checking dry-bulb/mean-coincident-wet-bulb, wet-bulb/mean-coincident-dry-bulb and dew-point/mean-coincident-dry-bulb conditions. The published daily range and default ASHRAE/EnergyPlus hourly temperature multipliers form each summer profile. Humidity ratio is constant with a saturation cap, and clear-sky solar uses the 2017 tau equations and station optical depths. The fixed 2001 calendar keeps sizing independent of the selected weather year.

Cooling uses the existing June-August occupancy reduction for people, person-based ventilation and scheduled gains. Zero-occupancy scheduled hours do not size any equipment. Winter uses occupied heating temperature during occupied hours and takes no credit for internal or solar gains; ventilation follows occupied hours. Infiltration remains active. Psychrometrics retain the existing standard-pressure basis; station elevation is disclosed but does not change air-density coefficients. Heating design is steady-state with no morning warm-up allowance. Cooling design includes thermal lag through periodic RTS and CTS factors.

`simulateEquipment` receives annual rows and a separate `DesignSizing` context. Heat-pump selection, boiler/resistance output and chiller capacity use only the context's design rows. Sizes remain fixed throughout the annual simulation. Annual extreme hours can exceed installed capacity and produce unmet loads; they do not trigger resizing. Equipment CSVs include station ID, edition, probabilities, design temperatures, design loads and source provenance.

`autosizePackaged` in `lib/equipment-model.ts` delegates to `optimizePackagedBank` in `lib/packaged-optimizer.ts`. The installed bank contains `groups`, each with its own catalog cooling model, heating model and integer unit count. The objective is lexicographic: fewest total units, then lowest installed nominal tonnage. Missing design checks are excluded and do not add a ranking penalty. Coverage records remain available so missing performance is not mistaken for a passed check.

For each attainable installed supply airflow, `mixAir` calculates one shared entering state for the single-zone model. Each catalog size then has known per-unit sensible, latent and heating output at that airflow, so its count becomes an integer variable in a linear problem. Sizes unable to meet their assigned cooling share are pruned where possible; final bank validation checks each group with the actual selected fan heat. If an aggregate solver candidate fails this zonal validation, the best feasible bank remains available with the minimum unproven. The YALPS solver selects counts subject only to available sensible and latent cooling checks. Heating is evaluated for coverage and diagnostic loading but never rejects a bank. There is no ventilation minimum airflow constraint: enumeration starts at the smallest catalog supply airflow, independent of ventilation demand. The airflow grid is the greatest common divisor of catalog unit airflows (240 CFM in the current catalog). This ensures that mixed air is evaluated for the actual selected bank rather than frozen at a different selection's airflow.

The search starts with feasible homogeneous banks, then tests mixed banks. Continuous relaxations prune airflows that cannot improve the incumbent. Every returned integer bank is checked again with the actual component capacities and inferred fan heat. The main search has a 15-second budget, each integer solve has a 150 ms budget, and seed banks have a 10,000-unit ceiling. A search limit leaves the best feasible bank found with `optimizationComplete=false`; the UI and CSV identify that the minimum is unproven. No sizing percentage margin is added; the component tolerance is 1 BTU/hr.

`lib/packaged-bank.ts` sums group capacities, fan heat and rating power. Sensible output is the sum of each group's gross capacity times its SHR; latent output is the sum times one minus that group's SHR. Annual dispatch assigns loads by `group count * nominal tons / total nominal tons`. Every unit in the group stages/cycles locally; no unit is shed to concentrate demand in lead units, and spare capacity is not transferred to another zone. It tracks remaining sensible and latent demand separately. Full-hour bank fan operation is retained. A capacity-weighted bank SHR is suitable for reporting full-output availability; it is not substituted for individual SHR values during dispatch.

`lib/equipment-sizing.worker.ts` performs optimization outside the UI thread. The page terminates a superseded worker and accepts only results for the current design loads, school assumptions and sizing request. The annual simulation begins after selection completes. CSV metadata include all installed groups, while hourly `Equipment_group_performance_JSON` records each evaluated group and its power-equivalent operating count. Single-value curve temperatures are blank when group evaluation temperatures differ; group detail preserves the individual conditions.

In the legacy seed search, all heating selections use cooling-only packaged-bank sizing, with heating and ventilation airflow diagnostic. The optional nonlinear recheck additionally constrains ventilation as described above; the current page does not invoke it. Small-boiler and resistance output are sized from the maximum design-day heating demand remaining after fan-heat credit. The large commercial boiler path selects a CBLE-4D rated output from the same fan-adjusted design demand.

## 12 One hour through the equipment model

### Current airflow, reheat and backup dispatch

`simulateEquipment` uses the physical airside balance and MHGRH for packaged cooling in both airflow modes. The equipment model version is `equipment-intellipak-economizer-21.7`.

Fans run through occupied hours and other heating/cooling/ventilation calls, with airflow and power established by the selected controller. Full-hour fan operation does not mean full reference fan power in variable mode. Each group's fixed nominal-tonnage zone share retains its own cooling duty, fan heat and stage records. Spare capacity is not transferred between assigned zones.

Packaged cooling uses modulating hot gas reheat (MHGRH). The occupied ASHRAE design airside calculation reports design reheat demand. Hourly delivery is limited by the recovery tables, compressor runtime and estimated heat rejection. The model reports unmet reheat and residual overcooling. When the heat-pump compressors are cooling for dehumidification, the airside calculation can use recovered heat to serve the remaining heating demand.

Heat-pump heating requires resistance or natural-gas backup and an explicit outdoor switchover temperature. At or below that temperature, backup replaces compressor heating. Above it, backup covers the remaining building heating load after fan heat and heat-pump or recovered heat. Backup capacity is the greater of design heating demand after fan heat and peak simulated backup output. The warmest capacity shortfall compares full-output heating capacity with hourly zone loads before backup or compressor controls. Natural-gas backup has its own efficiency input.

MHGRH uses 2,340 points from catalog tables 74-86, pages 96-119, interpolating ambient DB, entering DB, entering WB and airflow. Recovery is limited by `1.08 * CFM * (maximum reheat leaving DB - maximum evaporator leaving DB)`, compressor runtime and estimated heat rejection. Recovery serves only the same group's reheat demand; compressors off means no recovery. There is no automatic electric or gas supplement. MHGRH adds no separate purchased reheat energy, while compressor input stays in cooling electricity.

The MHGRH temperature-rise lookup is an approximate recovery limit rather than a coupled refrigerant-cycle model. Bounded mode flags estimates outside 60-70 F ambient, 51-59 F entering WB and 60-75 F entering DB; strict mode credits no out-of-range recovery. Airflow is never extrapolated. Valve bypass/duty modulation below minimum output and 25-ton proxies for larger assemblies remain assumptions.

Reheat kWh/therms are included in heating energy and total purchased energy. Separate reheat fields are subsets, not additional energy to add to totals. Compressor stage/runtime excludes reheat. Inspect `Coil_leaving`/supply state fields, unmet latent demand, unmet reheat, source and operating SHR, and group JSON together. Raw curve capacity differs from cooling deliverable at the 45 F limit.

### Legacy reference arithmetic

The following fan-adjusted examples describe the retained fixed-rating worksheet and explain gross/net bookkeeping and staging. Current constant-airflow operation uses the physical airside branch above, so these examples do not substitute for its final-state cooling solution.


`simulateEquipment` obtains a selection, its unit rating and installed fan quantities. It calculates each hour using `rows.map`, keeping the result aligned with the building row.

The fan runs for the full hour during scheduled occupied operation or a building heating, sensible/latent cooling or ventilation call. It is off otherwise. Coil duty is allowed to be less than one while the fan remains on for the entire call hour.

`fanAdjustedLoads` credits operating fan heat against heating and adds it to the signed sensible cooling balance. Latent demand is unchanged. The signed balance matters because adding heat to an already negative cooling balance may still leave no cooling demand.

### Cooling duty example

Consider a hypothetical unit with gross cooling capacity of 100,000 BTU/hr, SHR 0.75, nominal system input 10 kW, and inferred fan input 1 kW. Assume 50% and 100% capacity stages. Fan heat is 3,412.141633 BTU/hr. Suppose sensible demand after fan heat is 45,000 BTU/hr and latent demand is 10,000 BTU/hr.

Sensible availability is 75,000 BTU/hr and latent availability is 25,000 BTU/hr. The two required duty fractions are 0.60 and 0.40, so duty is 0.60. Gross cooling delivered is 60,000 BTU for that one-hour record. Cooling electricity excluding the supply fan is `(10 - 1) * 0.60 = 5.4 kWh`. Adding the full-hour fan gives 6.4 kWh total cooling-mode electricity.

The hourly readout shows 48 minutes at the 50% stage and 12 minutes at the 100% stage, total ON time 60 minutes and PLF 1.0000. A single-stage unit at the same load would cycle with degradation and require a different electricity calculation.

Full-output net COP is approximately 2.83. Operating net COP is approximately 2.59 because delivered net cooling is 60,000 minus fan heat, while fan input is not reduced with coil duty. The two COP fields answer different questions; they should not be expected to match at part duty.

### Heating duty example

For a hypothetical unit with net catalog heating capacity 31,000 BTU/hr, total catalog power 2.6 kW and inferred fan heat 1,000 BTU/hr, fan input is about 0.2931 kW. At a building heating load of 15,500 BTU/hr, the coil must supply 14,500 BTU/hr and its available capacity is 30,000 BTU/hr.

Heating coil duty is `14500 / 30000`. The program duty-scales the nonfan heating input, then adds the full-hour fan once. For a single-stage unit, Cd = 0.15 gives PLF = 1 - 0.15 x (1 - 14500/30000), and runtime is duty / PLF. Total electricity is about 1.50 kWh for the hour. Delivered building heat is 15,500 BTU and unmet heat is zero. The reported full-output heating COP still uses the catalog net heat and total power, approximately 3.49 for these illustrative values.

For gas at 80% entered heating efficiency, 14,500 BTU/hr of heater output uses 0.18125 therm for that hour, plus fan electricity. For resistance, element electricity plus the fan electricity equals the 15,500 BTU delivered divided by 3412.141633, approximately 4.543 kWh.

For a large commercial boiler, the program selects the smallest CBLE-4D table output that meets the ASHRAE design heating demand after fan-heat credit. On each hour, delivered output is capped at the selected rating, runtime fraction is delivered output divided by rated output, and gas input is delivered boiler output divided by the entered thermal efficiency, which defaults to 90%. Legacy scenarios without that field use manufacturer therms per hour multiplied by runtime fraction. If peak demand exceeds the largest 800 HP output, the largest rating is used and excess demand is recorded as unmet. The building load rows are unchanged. Only on/off firing is modeled; modulating is disabled because firing-rate performance data are not available.

Duty is limited to one. Backup heat serves an overloaded heat pump's remaining heating load. Equipment capacity still limits primary gas and resistance heating and each component of cooling. Review unmet hours alongside energy totals: a low-energy case that does not meet the load is not an equivalent service comparison.

### Read the stage and cycling charts

`lib/equipment-staging.ts` returns `StageOperation` alongside the existing power-equivalent count. The runtime calls `zonedSystemOperation`, which records full, idle and `partialUnits` counts plus the identical per-unit stage-time profile of partial units. Every unit receives a fixed nominal-tonnage share of the load. The older `stagedSystemOperation` helper remains only for legacy-record compatibility checks; annual dispatch does not use it. Below the minimum stage, `stageTimeFractions` uses the same Cd = 0.15 runtime already used by the energy calculation. Between two stages, their time fractions sum to one, so the unit stays ON for the full hour even though stage capacity changes. A multi-compressor unit is ON when at least one compressor runs; individual compressor switching is not resolved.

`dispatchHeating` and `dispatchCooling` retain those stage records in each group's exported `staging` field. The histogram module `lib/equipment-operation.ts` reads them, multiplying the per-unit profile by `partialUnits` (or one for older records). It can select a size group, include only called units or all installed units, or inspect one numbered unit. It aggregates compressed counts instead of constructing one array entry for every physical unit. A unit-hour means one unit observed for one hour. Stage bars contain fractional unit-hours; the ON/OFF histogram counts unit-hours with each total-minute value. ON and OFF totals sum to 60 for each included unit-hour. Missing stage data remain unavailable, while known zero compressor use is idle.

These charts report hourly time totals. They cannot determine whether 30 ON minutes occurred in one run or several starts. The model does not resolve thermostat cycle periods or actual zone diversity. Same-size units have identical assumed loads and profiles. Boiler firing uses its existing runtime fraction; resistance and the chiller placeholder do not have stage switching data and therefore do not receive invented stage or runtime distributions. Their bank-average capacity and power view remains available.

Low bank demand is distributed across all assigned zones, so local compressor cycling may increase instead of concentrating the load in a few full-stage units. Sensible and latent cooling requirements are checked separately. Heating remains diagnostic. Ventilation is also diagnostic in the legacy seed search, while the optional nonlinear sizing helper enforces it. The page currently uses the legacy worker selection. `PackagedSelection.designLoading` records the maximum available design load/capacity ratios for heating, sensible cooling, latent cooling and ventilation. The UI displays these ratios; CSV metadata exports them as `Design_check_loading_JSON`. This helps distinguish a lightly loaded installed bank from a cycling individual unit.

### Hourly stage on time and cycling derate columns

The hourly results table retains readable stage and cycling descriptions. `equipmentResultsCsv` exports separate numeric columns for each stage's time, total ON and OFF minutes, runtime fraction and cycling part-load factor (PLF). `lib/equipment-operation.ts` uses the same validated group `StageOperation` records as the operation histograms. It does not resize equipment, recalculate energy or add another cycling penalty. `lib/hourly-operation.ts` continues formatting the table readouts.

For a single equipment group, the column prefix is `Heating` or `Cooling`. Mixed banks use `Heating_group_1`, `Heating_group_2`, `Cooling_group_1`, etc., in installed selection order. Each group identifies its model and unit count. Group stage numbers are local to that model; their capacity percentages can differ across models.

| Hourly CSV column (single-group example) | Meaning |
| --- | --- |
| `Heating_model`, `Heating_unit_count` | Equipment model identifier and installed count; cooling has equivalent columns |
| `Heating_stage_1_capacity_percent` | Stage 1 capacity as a percentage of that model's full output |
| `Heating_stage_1_minutes_per_unit` | Numeric minutes spent at stage 1 per unit in the hour; repeats for every installed stage and for cooling |
| `Heating_on_minutes_per_unit` | Sum of the heating stage minutes |
| `Heating_off_minutes_per_unit` | 60 minus heating ON minutes |
| `Heating_runtime_fraction` | Heating ON minutes divided by 60 |
| `Heating_cycling_PLF` | Dimensionless heating cycling efficiency factor; 1 means no additional cycling derate |
| `Cooling_on_minutes_per_unit`, `Cooling_off_minutes_per_unit` | Equivalent cooling compressor ON and OFF minutes |
| `Cooling_runtime_fraction`, `Cooling_cycling_PLF` | Equivalent cooling runtime fraction and cycling factor |
| `Supply_fan_on_minutes` | 60 while the modeled supply fan runs, otherwise 0; unknown fan energy leaves it unavailable |

These numeric CSV columns replace the combined `Heating_stage_and_minutes` and `Cooling_stage_and_minutes` strings. Numeric values retain calculation precision rather than the table's one-decimal display rounding. Stage columns are present even when that stage is unused during the hour. Known idle equipment has zero stage/ON minutes, 60 OFF minutes, runtime fraction 0 and PLF 1. Unknown operation or a scenario error leaves time, runtime and PLF cells blank. Resistance heating and the provisional chiller have no modeled switching times; their numeric operation values stay blank.

Minutes are per unit, not summed across the bank. Current zoned units share their group's profile, so each unit in a group has the exported times. For legacy lead/lag records with different profiles inside one group, stage times and PLF are unit-count-weighted group means. Multiply minutes by the exported unit count to obtain total unit-minutes. Separate mixed-group columns preserve different stage capacities and duty profiles.

Below minimum stage, let `r` be the assigned unit load divided by minimum-stage capacity. The model uses `PLF = 1 - 0.15 * (1 - r)` and `ON minutes = 60 * r / PLF`. A factor of 0.8875 represents an 11.25% reduction in cycling efficiency, not an 11.25% reduction in catalog capacity. For example, at 12.5% full-capacity load with a 50% minimum stage, `r = 0.25`, PLF is 0.8875 and ON time is about 16.9 minutes. Between 50% and 100% stages at 75% load, each stage runs 30 minutes, total ON time is 60 minutes and PLF is 1.0000. These hourly totals do not establish individual run lengths or starts per hour.

For a boiler, CSV stage 1 represents full firing at 100% rated output; stage-1 and ON minutes equal `60 * boilerRuntimeFraction`. The table labels this `Full firing` or `Off`, and PLF is 1.0000 because no extra cycling derate is applied. Resistance heating and the provisional chiller have no switching model, so their stage, ON-time and PLF cells remain unavailable. Chiller air-handler fans are excluded, so their supply-fan ON-time is 0. Packaged supply fans run independently of compressor cycling. Current variable mode computes fan power from airflow; constant mode holds AHRI reference airflow subject to the motor ceiling. The legacy worksheet retains its full-hour rating estimate. Fan electricity and heat are counted once in the shared energy and load balance.

CSV metadata `Cycling_derate_basis` explains the factor and `Stage_time_basis` explains the unit/hour basis. `Equipment_group_performance_JSON` retains unrounded group stage fractions for analysis. Boundary estimates evaluate performance at covered curve conditions; they do not apply an additional derate. Existing boundary flags and evaluated curve temperatures identify those estimates separately. The expandable explanation above the hourly table covers the same interpretation.

## 13 Annual energy cost and emissions

`completeCalendar` and `annualPerformance` protect the annual calculation. A complete non-leap analysis requires 8,760 unique valid hourly timestamps, correct row alignment and complete required electricity/gas values. The program does not establish completeness merely by counting rows.

Available-hour component subtotals are not necessarily annual totals, and different subtotals can cover different hours. The fan subtotal is already included in complete-hour total electricity. Adding it again would double count energy.

`annualPerformance` converts complete equipment energy to site MMBtu, applies electricity billing, calculates monthly gas cost, and calls the emissions functions. A complete annual record can include explicitly recorded boundary estimates. Completeness of the record is different from validation of manufacturer performance at every actual condition.

### Heating, cooling and supply-fan comparison

`annualPerformance.endUses` provides separate heating, cooling and supply-fan purchased energy and emissions for `components/end-use-breakdown.tsx`. Component annual totals require complete hourly inputs but do not depend on utility prices. Fans are already included in total equipment electricity; do not add them again. Reheat energy is included in heating, and explicit backup energy is retained in heating totals. Compare unmet service alongside energy so undersupplied cases are not treated as equivalent.

### Electricity billing

`tierCharge` applies cumulative tier limits. For a hypothetical first tier of 100 kWh at $0.10/kWh and an unlimited second tier at $0.20/kWh, 150 kWh costs $20. A tier's maximum is a cumulative limit, not the width of the tier.

`electricityBill` groups consumption by month and time-of-use period. It sums kWh for energy charges and takes peak hourly-average kW for demand charges. Fixed charges and minimum-bill top-ups are separate. Unsupported tariff terms can prevent a total estimate. Actual short-interval utility billing demand can differ from an hourly-average model.

An entered manual rate replaces API electricity pricing. It does not receive extra demand, fixed or minimum charges from the selected API tariff. A valid zero manual rate is allowed; a blank rate is unavailable.

### Gas prices and emissions

The EIA connection supplies state commercial delivered prices in dollars/Mcf, not a full utility tariff. The billing code converts modeled therms to Mcf using the configured heat-content conversion. For each calendar month it selects the newest available supplied price for that month; the source period can differ from the weather year.

Electricity emissions use a bundled EPA region factor resolved from the selected coordinates. Gas emissions use the configured combustion factors. `energyEmissions` returns kilograms; annual display converts to metric tonnes. Emissions include the configured CO₂-equivalent treatment but do not add refrigerant leakage or upstream fuel impacts.

Cost and emissions depend on different inputs. Missing gas prices can block gas cost without blocking fuel energy. Missing electricity factors can block emissions without blocking equipment kWh. Follow the returned reason fields rather than replacing unavailable outputs with zero.

## 14 How the screen connects the calculations

`app/page.tsx` is the coordinator. A React component is a function that describes a screen. `useState` holds values between renders. A setter such as `setSchool` requests a state change and a new render. `useMemo` caches a derived value until its listed inputs change. It does not make the cached result permanent.

The engineering path is concentrated in three named values: `schoolRows`, `packagedSelections` and `comparisonResults`. A fourth value, `designSizing`, creates the published design-day load rows before selection. They call the building, sizing and equipment functions you have already read. The sizing-request key avoids repeating the expensive selection search for combinations with equivalent cooling/heating sizing requirements.

The `stage` value controls the search/loading screen: idle, locating, choosing, loading, ready, error or unsupported. `startQuery` validates inputs and asks the locations API for matches. `fetchClimate` retrieves and parses the selected weather CSV. The `AbortController` cancels obsolete requests so an older response cannot overwrite a newer search.

Below the component's `return`, JSX describes headings, forms, tables and result components. An expression inside braces inserts a calculated value. A component such as `<EquipmentScenarios ... />` is a function-like visual building block supplied with arguments called props.

Building characteristics and assumptions is an editable, collapsible input panel. Its onSchool callback replaces the parent assumptions object. A ComStock import merges the matched fields into the same object. The county-weighted floor-area mean rounds to the nearest 100 ft². Other mapped numeric values are limited to two significant figures, and occupied periods are set in whole hours. Primary and secondary school types default to 10% June–August occupancy. Other building types use full occupancy within their scheduled hours. Find Location only submits the city and state, and Continue to Results submits the analysis form.

`components/location-energy.tsx` fetches location pricing/EPA context. It waits for the user to apply selections with Load results before producing the annual performance objects. `annual-scorecard.tsx` and `performance-graphs.tsx` format those objects. Changing a chart label there should not change a capacity or energy equation.

`components/school-model.tsx` is a retained alternative editor. The active page imports `AnalysisAssumptions`, not that component. Search for imports before assuming a similarly named file controls the current interface.

## 15 Server routes and connection settings

| Route | Main input | Main output |
| --- | --- | --- |
| `/api/locations` | City and state | Candidate places with coordinates |
| `/api/climate` | Coordinates state and year | Hourly weather CSV |
| `/api/location-energy` | Coordinates state and optional ZIP query value | Tariff gas-price and EPA context |

The place route searches bundled state records. It does not need a weather API key. Weather coverage is checked separately, so a place can be found without a supported climate dataset for that location.

The climate route reads NLR credentials from server bindings or process environment, validates requested coordinates/year, and requests the provider CSV. It permits only a specific trusted CSV download redirect. It checks size and header shape before returning the response. Error responses intentionally do not expose credential-bearing provider URLs.

`parseClimateCsv` then finds the hourly header after metadata lines, checks timestamps and converts weather readings into numeric/null fields. This parsing occurs before the building calculation.

The location-energy route obtains current electricity tariffs and recent state gas prices, while resolving EPA region data from bundled files. The current ZIP input triggers a context request but the route's actual EPA resolution uses coordinates; do not assume that typing a ZIP changes the polygon-selection algorithm. Verify route logic before describing or extending that behavior.

### Environment variable names

The routes look for `NLR_API_KEY` and `NLR_EMAIL` for the weather connection. `NLR_FULL_NAME` and `NLR_AFFILIATION` supply request metadata. `OPENEI_API_KEY` and `EIA_API_KEY` configure the tariff and gas-price connections. The EPA region data used by the route are bundled rather than fetched per analysis.

Configure these values through the local runtime's supported server environment or the hosting platform's secret settings. `.env*` files are ignored by Git. The safe `.env.example` file lists the expected variable names. Copy it to `.env` for local use and enter your own values. Never put real API keys into browser components or this handbook.

## 16 Reading and reproducing the Python preparation tools

The Python scripts are useful entry points because their mathematics will look familiar. Read the module description, input arguments and output paths first. Running a preparation script can replace data files; it is different from running an offline check.

### Current airflow and reheat data preparation

`scripts/build-airflow-cooling.py` reproduces all-airflow cooling data from the supplied PDF or a hash-matched extraction cache. It uses NumPy/SciPy, plus pypdf for PDF extraction. Its runtime JSON and matching public coefficient download must stay synchronized. `node scripts/build-mhgrh.mjs` rebuilds `lib/data/mhgrh.json` from `public/references/mhgrh-source.txt`. Inspect arguments and output locations before running preparation tools.

### Maximum-airflow reference cooling fitting

`scripts/fit-precedent-cooling.py` extracts the supplied PDF, selects the accepted maximum-airflow dataset, constructs the three-temperature design matrix, fits anchored capacity and the SHR numerator, evaluates holdout performance, and creates JSON/CSV/report outputs.

Its main numerical functions are `design`, `solve`, `predict` and `metrics`. The matrix has one row per fitting sample and one column per polynomial term. Capacity has a fixed reference coefficient of one. The SHR solve uses the capacity normalization as its denominator. Interior-temperature-plane validation refits using the remaining samples; it is not measured field validation.

### Heating fitting

`scripts/fit-precedent-heating.py` builds two-temperature terms through total degree four. Capacity uses that degree, while power uses terms through degree two with remaining coefficients zero. It calculates per-point results, validation metrics and dense-domain positivity checks.

The order of `POWERS` and `TERMS` must agree with `packaged-heating.ts`. A reordered coefficient list can produce incorrect results without a type error because every coefficient is still just a number.

### Nominal ratings and other preparation tools

`scripts/extract-unit-data.py` reads the supplied rating table, derives the fan component, and writes application JSON plus its public CSV directly. It is different from the fitting scripts, whose output directory must be promoted into application locations explicitly.

`scripts/build-city-index.py` reads a GeoNames US archive and writes state-partitioned records plus a loader/manifest. `scripts/build-engineering-guide.py` creates the public equation reference PDF. Neither is called during a visitor's simulation.

### Reproducing equipment data

The following commands are patterns. Replace the source paths with PDFs you actually possess. Run from the repository root in a Python environment with the required packages:

```text
python scripts/fit-precedent-cooling.py --source PATH_TO_COOLING_PDF
python scripts/fit-precedent-heating.py --source PATH_TO_HEATING_PDF
python scripts/extract-unit-data.py --source PATH_TO_FULL_RATING_PDF
```

The fitting scripts use ignored output folders by default. After reviewing their outputs, copy their `curve-fits.json` into the corresponding application JSON path and their coefficient/source/report files into the matching `public/references/packaged-...` paths. Refresh the public report and engineering guide when their stated metrics or equations depend on the new data. The runtime never automatically searches `outputs/` for the newest fit.

Python dependencies are separate from `package.json`. Fitting uses NumPy, SciPy where required, pypdf, and report/plot libraries. Installing JavaScript packages does not install those Python packages. Local ignored scientific packages used by a previous run may be absent in a new checkout.

## 17 Configuration hosting and generated files

`package.json` defines commands and dependencies. The source currently requires Node at least 22.13 and specifies pnpm 11.25.0. `pnpm dev` and `pnpm build` invoke Vinext directly. `pnpm start` previews the production build locally. `pnpm run deploy` builds and publishes to your own Cloudflare account when you explicitly run it.

`vite.config.ts` is the active build configuration. It combines Vinext and Cloudflare's runtime plugin, using the root `wrangler.jsonc` file. `next.config.ts` remains a minimal framework configuration; changing it is not the same as changing the Vite/Worker setup used by the project commands.

`wrangler.jsonc` declares the Worker name, entry point, compatibility date and Node compatibility flag. The build generates `dist/server/wrangler.json` for preview and deployment. `scripts/runtime-env.mjs` keeps local logs and registries under `.wrangler/`. No Sites plugin, hosting manifest or site-builder service is required. See `docs/HOSTING.md` for local credentials and direct deployment instructions.

`db/`, `drizzle/` and `examples/d1/` are optional database scaffolds. The active building analysis is not stored through that database code. A future use of `getDb` requires a real D1 binding named `DB` in `wrangler.jsonc`. The application does not require a sign-in service.

`dist` is generated output. Edit source, rebuild, and review the resulting output; changes made directly in `dist` will be overwritten. Generated place records and equipment JSON also need their corresponding preparation process when changing data, even though they are committed source assets rather than an ordinary build cache.

Uploading a repository to GitHub stores source. It does not configure hosting credentials or run the Worker API routes. A static file host alone does not implement the server routes in this application.

## 18 Running and checking a change

From a terminal in the repository root, use the project package manager to install dependencies if needed, start development, or build:

```text
pnpm install --frozen-lockfile
pnpm dev
pnpm build
```

The development command requests port 5173. Dependency installation and server startup are environment operations, not simulation steps. API-backed analyses still require the appropriate server environment settings. If the local toolchain is already installed and working, a comment-only edit does not require reinstalling it.

### Offline verification commands

| Command | What it checks |
| --- | --- |
| `node node_modules/typescript/bin/tsc --noEmit` | Types imports and compiler consistency |
| `node scripts/check-variable-airflow.mjs` | All accepted airflow source samples, 46 size/family combinations, cubic fans, motor limits, balances, sizing, reheat and annual exports |
| `node scripts/check-air-state-control.mjs` | Corrected leaving-air state, sensible/moisture targets, capacity limits and humid-weather regressions |
| `node scripts/check-reheat-options.mjs` | MHGRH source knots, boundary rules, six airflow/reheat combinations, energy accounting and controls |
| `node scripts/check-backup-heating.mjs` | Required backup inputs, switchover dispatch, capacity and energy accounting |
| `node scripts/check-school-model.mjs` | Building balance psychrometrics schedule signs and missing data |
| `node scripts/check-mixed-equipment.mjs` | Mixed integer objective against exhaustive counts, occupancy reductions, ignored checks, group energy, worker contract and exports |
| `node scripts/check-design-sizing.mjs` | Published station conditions, daily profiles, design schedules, sizing independence, API and exports |
| `node scripts/check-equipment-model.mjs` | Curve evaluation, sizing, fans, COP, hourly stage/on-time/PLF readouts, mixed profiles, unavailable values, CSV alignment and controls |
| `node scripts/check-equipment-operation.mjs` | Unit stage/runtime arithmetic, histogram conservation, idle/missing records and boiler firing |
| `node scripts/check-equipment-utilization.mjs` | Bank-average capacity and power distributions and available-hour coverage |
| `node scripts/check-beast-scorecard.mjs` | Tariffs annual completeness costs emissions and result displays |
| `node scripts/check-location-energy.mjs` | Provider parsing region resolution and source-data conventions |
| `pnpm build` | Browser/server production compilation |

The scripts exercise actual source functions. They do not prove that external providers are currently reachable or that every real utility tariff is supported. A successful build proves compilation and packaging, not field accuracy or live-service availability.

`check-precedent-curves.mjs` and `evaluate-precedent-curves.mjs` are standalone fitting-package tools. They may expect an ignored `outputs/` bundle. Do not assume their default artifact exists in a fresh checkout; inspect their input-path logic first.

### A practical change sequence

1. Locate the input, calculation and display files for the quantity you want to change.
2. Make one engineering change at a time and identify its expected effect on a small example.
3. Check units, signs, null handling and gross/net definitions at each boundary.
4. Run the verification scripts appropriate to the affected calculation.
5. Run the type check and build, then inspect the actual screen when a preview is available.
6. Review the file diff, including any generated data and matching reference downloads.

For comment-only changes, unchanged program behavior can also be checked by comparing compiler output without comments and by comparing parsed Python syntax trees. That catches accidental code changes hidden among explanatory comments.

## 19 Tracing a result that looks wrong

Start with a single timestamp and keep its index fixed. Read the original weather values, then the `SchoolRow`, then the `EquipmentHour`. Only after these are understood should you inspect the annual metrics.

| Observation | First place to inspect | Question to answer |
| --- | --- | --- |
| Heating or cooling load is unexpected | `simulateSchool` | Which schedule gains outdoor air and setpoints apply this hour |
| Entering wet bulb is unexpected | `airContext` and `mixAir` | What return state ventilation and installed supply CFM were used |
| Capacity is unexpected | Curve evaluator and model JSON | Which unit reference coefficients and evaluation temperatures apply |
| Selected unit count is unexpected | `autosizePackaged` | Was sensible or latent cooling limiting; did missing curve coverage remove a cooling check |
| Electricity seems too high | `simulateEquipment` | Is the full-hour fan included once and is coil duty less than one |
| COP fields differ | Cooling COP calculations | Are you comparing full-output and operating net COP |
| Annual total is unavailable | `completeCalendar` and `annualPerformance` | Are all required hours aligned valid and complete |
| Cost is unavailable but energy exists | `electricityBill` and price context | Is the tariff supported and does each used gas month have a price |
| Graph disagrees with the CSV | Display mapping and export field lists | Are labels units rounding and selected combination consistent |

The exported metadata include model version, equipment choice, size/count, airflow, curve coefficients, assumptions and coverage. Hourly exports include actual entering conditions and the temperatures used by the curve policy. Use those records before assuming a displayed number came directly from a single catalog rating.

A CSV contains metadata lines before its hourly header. If opening it in Python, find that header rather than treating the first line as the hourly column names. `lib/csv.ts` follows this principle when importing provider data.

## 20 Where to make common changes

### Change building defaults

Edit `DEFAULT_SCHOOL` in `lib/school.ts`. If the allowed range or field label changes, edit `SCHOOL_FIELDS` as well. Confirm relationships between occupied and setback setpoints. Run the building checks and inspect the building assumptions editor.

### Change floor area

Edit total conditioned floor area and number of floors in the Building size and geometry input group. `floorAreaFt2` drives above-grade envelope UA, slab perimeter, area-based ventilation, infiltration volume, lighting, equipment gains and solar geometry. `stories` divides total area into equal floor plates and sets total exterior height; it does not multiply total area or occupancy. People remain an independently entered building total. For a different default, edit `DEFAULT_SCHOOL.floorAreaFt2` and `DEFAULT_SCHOOL.stories`. Exports include total area, floors, footprint and conditioned volume.

### Change a heat or moisture equation

Edit `simulateSchool` for building demand or `mixed-air.ts` for entering state calculations. Keep the output units/signs and availability behavior explicit. Use an analytical one-hour example and the independent psychrometric reference fixture to verify the change.

### Add equipment data

Start with source units, gross/net definitions, fan inclusion, airflow basis, temperature inputs and coefficient order. A new family may require changes to matching logic in `unit-ratings.ts` and `heatingModelFor`, not just a new JSON record. Ensure the chosen cooling model can be matched to all required power/heating data and that imports/evaluation domains are correct.

The present selection code expects the supplied packaged heat-pump schema. It is not yet a general adapter for every equipment technology. If a new manufacturer's identifiers can collide with existing size/family keys, extend the matching identity before adding records; the current rating lookup matches only size and efficiency family.

### Change sizing objectives

For browser selection, start with `optimizePackagedBank` and the worker/page contract. For direct-call nonlinear sizing, inspect `optimizeVariablePackagedBank` in `lib/variable-sizing.ts` and its physical design checks. The linear optimizer is `optimizePackagedBank` in `lib/packaged-optimizer.ts`. Adding annual cost or energy as an objective would require simulation and pricing assumptions for each candidate; changing a displayed label does not perform that optimization.

### Change fan operation

Read `fanRuns`, `lib/variable-fan.ts`, `solveVariableAirside`, the sizing recheck and the heating/cooling energy branches together. `fanAdjustedLoads` describes the legacy reference balance. Fan schedule changes affect ventilation delivery, sensible cooling, heating credit, duty and electricity. The fan cannot be independently changed in only the display or in only one mode without checking the shared balance.

### Add an hourly output

Add the field to `EquipmentHour` or `SchoolRow`, calculate it, then decide how to summarize, display and export it. In the equipment CSV, update both `keys` and `headers` in matching order. A type assertion cannot establish that a header describes the right numeric column.

### Change appearance

Edit the relevant component and `app/globals.css`. Keep engineering calculations in `lib`. User-facing copy should describe the current model and choices; implementation history and developer explanations belong in source comments and repository documentation.

## 21 File reference for engineering work

| File | Main symbol or responsibility |
| --- | --- |
| `lib/airflow-cooling.ts` | Current temperature/airflow-dependent capacity and source SHR |
| `lib/variable-fan.ts` | Cubic fan power, AHRI reference and standard-motor limits |
| `lib/variable-airside.ts` | Corrected coil state, airflow/duty selection, ventilation and reheat |
| `lib/variable-sizing.ts` | Current nonlinear design-airside sizing recheck |
| `lib/mhgrh.ts` | Hot-gas recovery interpolation and limits |
| `lib/boiler-model.ts` | Small and rated commercial boiler output/fuel calculations |
| `lib/school.ts` | `simulateSchool` thermal and moisture demand |
| `lib/solar.ts` | `solarGains` solar contribution |
| `lib/mixed-air.ts` | `airContext` and `mixAir` entering conditions |
| `lib/packaged-cooling.ts` | `coolingPoint` strict capacity and SHR |
| `lib/packaged-heating.ts` | `heatingModelFor` and `heatingPoint` |
| `lib/curve-evaluation.ts` | Operating-temperature policy wrappers |
| `lib/unit-ratings.ts` | `unitRatingFor` power and fan lookup |
| `lib/equipment.ts` | Scenario inputs matching names and defaults |
| `lib/equipment-model.ts` | `autosizePackaged` and `simulateEquipment` |
| `lib/hourly-operation.ts` | `hourlyOperation` formats per-group stages, ON minutes and cycling PLF for the table; `equipmentOperationCsv` in `lib/equipment-operation.ts` exports numeric stage times |
| `lib/equipment-staging.ts` | `zonedSystemOperation` and `stageTimeFractions` calculate unit profiles |
| `lib/equipment-operation.ts` | `equipmentOperation` aggregates unit stage and ON/OFF histograms |
| `lib/utility-billing.ts` | `electricityBill` and `annualPerformance` |
| `lib/emissions.ts` | `energyEmissions` and `totalCo2e` |
| `lib/location-energy.ts` | Provider schemas parsers and EPA geometry |
| `lib/csv.ts` | Provider CSV parsing and weather record type |
| `lib/places.ts` | `findPlaces` and local name matching |
| `lib/climate.ts` | State/year definitions and place contract |

### File reference for the interface

| File | What it controls |
| --- | --- |
| `app/page.tsx` | Main state network sequence and calculation connections |
| `app/layout.tsx` | Page shell metadata and global stylesheet |
| `components/analysis-assumptions.tsx` | Building defaults and custom editor |
| `components/equipment-scenarios.tsx` | Heating/cooling choices and selection cards |
| `components/location-energy.tsx` | Price/EPA selection application and result context |
| `components/annual-scorecard.tsx` | Annual result presentation |
| `components/end-use-breakdown.tsx` | Heating, cooling, fan and total energy/emissions comparison |
| `components/performance-graphs.tsx` | Annual and monthly charts |
| `components/load-summary.tsx` | Building demand summaries and plots |
| `app/globals.css` | Application visual styling |

`components/ui`, `lib/utils.ts` and `hooks/use-mobile.ts` support reusable controls and layout. `vite.config.ts`, `wrangler.jsonc` and `scripts/runtime-env.mjs` configure compilation and hosting. Generated state-place modules and large EPA geometry files are best understood through their reader functions rather than hand-edited line by line.

## 22 Vocabulary and next reading steps

**API route:** a server function reached through a URL. **Binding:** a configured server resource or environment value. **Component:** a function describing part of a React screen. **Prop:** an argument passed to a component. **State:** values React preserves between screen renders. **Memo:** a cached calculation tied to specified inputs.

**Schema or type:** the expected fields and kinds of values in a record. **Null:** an explicit unavailable result. **Undefined:** a value or argument that was not supplied. **Callback:** a function passed to another function/component to report an event. **Promise:** a future result of an asynchronous operation.

**Build:** compilation and packaging of source into runnable browser/server output. **Dependency:** a library the project imports. **Fixture:** a known reference dataset used by a check. **Generated data:** records or coefficients produced by a preparation tool. **Runtime:** the environment that executes code, such as the browser, Node tooling or a Worker server.

For a first code session, trace one hour through `simulateSchool`, `mixAir` and `simulateEquipment` with the unit/sign table beside you. Next trace one monthly bill through `electricityBill`. Then read `app/page.tsx` to connect those functions to the controls. Use function names to navigate; line numbers move as the code is documented and maintained.

### Keeping the handbook current

This guide does not update automatically when source code changes. This Markdown file is the editable manuscript. `scripts/build-repository-guide.py` generates `docs/BEAST_Repository_Guide.docx` from it using python-docx. Document-generation dependencies are separate from the website's Node dependencies. Refresh both copies when calculation boundaries, commands or active imports change, and visually review the Word document after regenerating it.
