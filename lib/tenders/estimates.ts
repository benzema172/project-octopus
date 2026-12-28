import {DEDUCTION_COMPONENTS,deductionMatchesRow,describeHistoricalDeduction,signedGrosz,type HistoricalDeduction} from "./historical-deduction";
import {validSubcontractPackages,type SubcontractPackage} from "./subcontractor-comparison";
import {costRecipeMatches,describeCostRecipe,type CostRecipe} from "./cost-recipe";
import {materialPurchaseBasisMatches,describeMaterialPurchaseBasis,type MaterialPurchaseBasis} from "./material-purchase-basis";
import {dewateringPlanMatches,describeDewateringPlan,duplicateDewateringRows,type DewateringPlan} from "./dewatering-plan";
import {soilBalanceMatches,describeSoilBalance,reviewSoilLinks,type SoilBalance} from "./soil-balance";
import {transportPlanMatches,describeTransportPlan,type TransportPlan} from "./transport-plan";
import {equipmentPlanMatches,describeEquipmentPlan,type EquipmentPlan} from "./equipment-plan";
import {reviewScope,validScopeDecisions,type ScopeDecisions} from "./scope-review";
export const ESTIMATE_VARIANTS = ["boq", "design", "full"] as const;
export type EstimateVariant = (typeof ESTIMATE_VARIANTS)[number];
export type EstimateSource = "boq" | "design" | "added";
export type EstimateStatus = "ready" | "review" | "incomplete";
const components = ["material", "labor_hours", "equipment", "transport", "disposal", "other"] as const;
export interface EstimateRow {
  id: string;
  label: string;
  reference?: string | null;
  unit: string;
  quantity: number;
  /** Signed quantity copied verbatim from an auditable historical correction. */
  historical_deduction?: HistoricalDeduction;
  source: EstimateSource;
  applies_to: string[];
  material: number;
  /** Historical purchase price selected by the user, with scoped delivery review. */
  material_purchase_basis?: MaterialPurchaseBasis;
  /** Explicit material consumption and labour productivity basis. */
  cost_recipe?: CostRecipe;
  labor_hours: number;
  equipment: number;
  /** Optional confirmed whole-row equipment calculation backing equipment/j.m. */
  equipment_plan?: EquipmentPlan;
  /** Optional selected and confirmed temporary dewatering package. */
  dewatering_plan?: DewateringPlan;
  transport: number;
  /** Optional confirmed whole-row haul and disposal calculation. */
  transport_plan?: TransportPlan;
  /** Optional confirmed excavation and fill balance with explicit cost links. */
  soil_balance?: SoilBalance;
  disposal: number;
  other: number;
  note?: string | null;
  /** Pending scope is saved but excluded from every total until all components are reviewed. */
  pricing_state?: "pending" | "confirmed";
  document_revision?: string | null;
  price_reference?: string | null;
  /** Explain why a source row does not belong in the reconciled scope, including a replacement when appropriate. */
  full_scope_note?: string | null;
  /** Explicit shared direct-cost basis for an added source row carried in
   * comparison baselines as well as a matching full-scope row. */
  shared_cost_basis?: string | null;
}
export interface EstimateInput {
  rows: EstimateRow[];
  /** Uplift % from direct cost. */
  overhead: number;
  /** Uplift % from direct cost plus overhead; not a sales margin. */
  profit: number;
  labor_rate: number;
  revision?: number;
  /** Explicit review decisions for relevant construction cost groups. */
  scope_checks?: ScopeDecisions;
  /** Private offer comparisons, never included in direct costs automatically. */
  subcontractor_comparisons?: SubcontractPackage[];
}
export interface EstimateIssue {
  severity: "error" | "warning";
  code: "invalid_input" | "missing_value" | "invalid_value" | "duplicate_id" | "possible_overlap" | "empty_variant" | "pending_cost" | "unreconciled_scope" | "pending_scope_check";
  path: string;
  message: string;
  variant?: EstimateVariant;
  rowId?: string;
  relatedRowId?: string;
}
export interface EstimateLine { row: EstimateRow; unitCost: number; lineCost: number }
export interface EstimateVariantResult {
  variant: EstimateVariant;
  status: EstimateStatus;
  rows: EstimateLine[];
  pendingRows: EstimateRow[];
  /** Subtotal of valid lines only, not a quote if status is incomplete. */
  pricedSubtotal: number;
  directCost: number | null;
  overheadBase: number | null;
  overheadAmount: number | null;
  profitBase: number | null;
  profitAmount: number | null;
  total: number | null;
  issues: EstimateIssue[];
}
export interface EstimateResult {
  status: EstimateStatus;
  variants: Record<EstimateVariant, EstimateVariantResult>;
  issues: EstimateIssue[];
}

type Fields = Record<string, unknown>;
const record = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const amount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const variantKey = (v: unknown): v is EstimateVariant =>
  typeof v === "string" && (ESTIMATE_VARIANTS as readonly string[]).includes(v);
const normalize = (v: string) => v.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
const absent = (v: unknown) => v == null || v === "";

/** Round each extended line once, then add integer grosz. */
function toGrosz(value: number): number | null {
  const cents = value * 100;
  const floor = Math.floor(cents);
  if (!amount(cents) || !Number.isSafeInteger(floor)) return null;
  const tolerance = Math.min(1e-8, Number.EPSILON * Math.max(1, cents) * 4);
  const rounded = cents - floor + tolerance >= 0.5 ? floor + 1 : floor;
  return Number.isSafeInteger(rounded) ? rounded : null;
}

export function calculateEstimates(input: unknown): EstimateResult {
  const cfg: Fields = record(input) ? input : {};
  const issues: EstimateIssue[] = [];
  const report = (code: EstimateIssue["code"], path: string, message: string, extra: Partial<EstimateIssue> = {}) =>
    issues.push({ severity: "error", code, path, message, ...extra });
  if (!record(input)) report("invalid_input", "", "Podaj obiekt kosztorysu.");
  for (const key of ["labor_rate", "overhead", "profit"] as const) {
    if (!amount(cfg[key])) report(absent(cfg[key]) ? "missing_value" : "invalid_value", key,
      "Podaj nieujemną liczbę. Wpisz jawne 0, jeśli składnik nie występuje.");
  }
  if (cfg.revision !== undefined && (!amount(cfg.revision) || !Number.isSafeInteger(cfg.revision))) {
    report("invalid_value", "revision", "Numer rewizji musi być nieujemną liczbą całkowitą.");
  }
  if (cfg.scope_checks!==undefined&&!validScopeDecisions(cfg.scope_checks)) report("invalid_value","scope_checks","Nieprawidłowe rozstrzygnięcia kontroli zakresu.");
  if(cfg.subcontractor_comparisons!==undefined&&!validSubcontractPackages(cfg.subcontractor_comparisons))report("invalid_value","subcontractor_comparisons","Nieprawidłowe dane porównania ofert podwykonawców.");
  if (!Array.isArray(cfg.rows)) report("invalid_input", "rows", "Podaj tablicę pozycji.");
  const valid: EstimateRow[] = [];
  const pending: EstimateRow[] = [];
  const ids = new Map<string, EstimateVariant[]>();
  const similarity = new Map<string, string>();
  const fullReferenceSet=new Set((Array.isArray(cfg.rows)?cfg.rows:[]).filter(r=>record(r)&&Array.isArray(r.applies_to)&&r.applies_to.includes("full")&&text(r.reference)).map(r=>normalize(r.reference as string)));
  (Array.isArray(cfg.rows) ? cfg.rows : []).forEach((value: unknown, i: number) => {
    const path = `rows.${i}`;
    if (!record(value)) { report("invalid_value", path, "Pozycja nie jest obiektem."); return; }
    const before = issues.length;
    const rowId = text(value.id) ? value.id.trim() : undefined;
    const memberships = Array.isArray(value.applies_to) ? [...new Set(value.applies_to.filter(variantKey))] : [];
    const detail = (key: string, message: string, code: EstimateIssue["code"] = "invalid_value") => {
      const targets = key === "applies_to" || !memberships.length ? [undefined] : memberships;
      for (const variant of targets) report(code, `${path}.${key}`, message, { rowId, variant });
    };
    for (const key of ["id", "label", "unit"] as const) if (!text(value[key])) detail(key, "Wymagany tekst.");
    for (const key of ["reference", "note", "document_revision", "price_reference", "full_scope_note", "shared_cost_basis"] as const) {
      if (value[key] != null && typeof value[key] !== "string") detail(key, "Pole musi być tekstem.");
    }
    if (value.pricing_state !== undefined && value.pricing_state !== "pending" && value.pricing_state !== "confirmed") detail("pricing_state", "Nieznany status ceny.");
    if (value.source !== "boq" && value.source !== "design" && value.source !== "added") detail("source", "Nieznane źródło.");
    if (!Array.isArray(value.applies_to) || !memberships.length || memberships.length !== value.applies_to.length) {
      detail("applies_to", "Wybierz wariant spośród boq, design, full, bez powtórzeń.");
    }
    if (value.source === "added" && memberships.some((v) => v !== "full")) {
      if(!text(value.shared_cost_basis)||value.shared_cost_basis.length>1000||!text(value.reference))detail("applies_to", "Uzupełnienie w wariancie porównawczym wymaga jawnego uzasadnienia wspólnego kosztu i odwołania do źródła.");
    }
    const deduction=value.historical_deduction===undefined?null:deductionMatchesRow(value.historical_deduction,value);
    if(value.historical_deduction!==undefined&&!deduction)detail("historical_deduction","Nieprawidłowa korekta historyczna: sprawdź źródło, ilość i składniki.");
    for (const key of ["quantity", ...components] as const) {
      if (!(key==="quantity"&&deduction)&&!amount(value[key])) detail(key, "Podaj nieujemną liczbę. Brak wartości nie oznacza zera.",
        absent(value[key]) ? "missing_value" : "invalid_value");
    }
    if(value.material_purchase_basis!==undefined&&!materialPurchaseBasisMatches(value.material_purchase_basis,{label:value.label,unit:value.unit,quantity:value.quantity,material:value.material,transport:value.transport}))detail("material_purchase_basis","Historyczna cena materiału lub rozliczenie dostawy niezgodne z pozycją. Zweryfikuj ponownie albo odłącz podstawę ceny.");
    if(value.cost_recipe!==undefined&&(value.material_purchase_basis!==undefined||value.dewatering_plan!==undefined||!costRecipeMatches(value.cost_recipe,{label:value.label,unit:value.unit,quantity:value.quantity,material:value.material,labor_hours:value.labor_hours,transport:value.transport})))detail("cost_recipe","Receptura niezgodna z pozycją lub dubluje podstawę materiału / odwodnienie. Przelicz albo odłącz recepturę.");
    if(value.equipment_plan!==undefined&&!equipmentPlanMatches(value.equipment_plan,value.quantity,value.unit,value.equipment))detail("equipment_plan","Kalkulacja sprzętu niezgodna z obmiarem, stawką lub potwierdzeniem. Przelicz albo usuń plan i zweryfikuj cenę ręcznie.");
    if(value.transport_plan!==undefined&&!transportPlanMatches(value.transport_plan,value.quantity,value.unit,value.transport,value.disposal))detail("transport_plan","Kalkulacja transportu lub odbioru niezgodna z obmiarem, stawką lub potwierdzeniem. Przelicz albo odłącz plan.");
    if(value.soil_balance!==undefined&&!soilBalanceMatches(value.soil_balance,value.quantity,value.unit))detail("soil_balance","Bilans mas niezgodny z obmiarem, proporcjami lub potwierdzeniem.");
    if(value.dewatering_plan!==undefined&&(value.equipment_plan!==undefined||!dewateringPlanMatches(value.dewatering_plan,value.quantity,value.unit,value.equipment,value.labor_hours,value.other)))detail("dewatering_plan","Kalkulacja odwodnienia niezgodna z pozycją lub dubluje kalkulator sprzętu. Przelicz albo odłącz plan.");
    if (rowId) {
      const first = ids.get(rowId);
      if (first) {
        const targets = memberships.length && first.length ? [...new Set([...first, ...memberships])] : [undefined];
        for (const variant of targets) report("duplicate_id", `${path}.id`, "Powielony identyfikator pozycji.", { rowId, variant });
      } else ids.set(rowId, memberships);
    }
    if (issues.length !== before || !rowId) return;
    const row = { ...value, id: rowId } as unknown as EstimateRow;
    // Legacy, entirely zero-cost rows also require explicit review. Existing priced
    // rows with non-zero components remain valid; no historical snapshot is rewritten.
    const needsPricing = row.pricing_state === "pending" || (row.pricing_state !== "confirmed" && components.every(key => row[key] === 0));
    if(row.source==="added"&&memberships.some(v=>v!=="full")&&text(row.reference)&&!fullReferenceSet.has(normalize(row.reference)))report("unreconciled_scope",`${path}.full_scope_note`,"Wspólny koszt wariantu porównawczego wymaga wskazania odpowiadającej pozycji FULL: "+row.label,{variant:"full",rowId});
    if (!memberships.includes("full") && !text(row.full_scope_note)) {
      report("unreconciled_scope", `${path}.full_scope_note`, "Rozstrzygnij pozycję w pełnym zakresie: " + row.label + ". Dodaj ją do wariantu pełnego lub podaj powód pominięcia / zastąpienia.", {variant:"full",rowId});
    }
    if (needsPricing) {
      pending.push(row);
      detail("pricing_state", "Uzupełnij i potwierdź wszystkie składniki ceny: " + row.label, "pending_cost");
    } else valid.push(row);
    for (const variant of memberships) {
      const keys = [`label:${normalize(row.label)}`];
      if (text(row.reference)) keys.push(`ref:${normalize(row.reference)}`);
      const overlaps = new Set<string>();
      for (const key of keys) {
        const k = JSON.stringify([variant, normalize(row.unit), key]);
        const earlier = similarity.get(k);
        if (earlier) overlaps.add(earlier);
        else similarity.set(k, rowId);
      }
      for (const relatedRowId of overlaps) report("possible_overlap", path,
        "Podobna pozycja w tym wariancie. Sprawdź wspólny obmiar; nic nie usunięto automatycznie.",
        { severity: "warning", rowId, relatedRowId, variant });
    }
  });

  // A correction must have a unique positive priced parent in every signed
  // variant. Bound aggregate deductions per component, not nominal quantity:
  // e.g. 145 m² × -2 cm is legitimately -290 m² of a thickness increment.
  const rejectedDeductions=new Set<string>();
  const validById=new Map(valid.map(r=>[r.id,r]));
  const duplicateRowIds=new Set(issues.filter(i=>i.code==="duplicate_id").map(i=>i.rowId));
  const signedGroups=new Map<string,EstimateRow[]>(),sourceKeys=new Map<string,EstimateRow[]>();
  const reject=(r:EstimateRow,variant:EstimateVariant,message:string)=>{
    rejectedDeductions.add(r.id);report("invalid_value","rows.historical_deduction",message,{rowId:r.id,variant});
  };
  for(const r of valid.filter(r=>r.historical_deduction)){
    const d=r.historical_deduction!,base=validById.get(d.baseRowId);
    for(const variant of ESTIMATE_VARIANTS.filter(v=>r.applies_to.includes(v))){
      if(!base||duplicateRowIds.has(base.id)||duplicateRowIds.has(r.id)||base.historical_deduction||!(base.quantity>0)||base.unit!==r.unit||base.source!==r.source||!base.applies_to.includes(variant)||base.pricing_state!=="confirmed"||!base.price_reference?.includes(d.sourceFile)||!base.price_reference.includes(d.sourceDate)){
        reject(r,variant,"Korekta historyczna wymaga jednoznacznej, wycenionej pozycji bazowej z tego samego źródła i wariantu.");continue;
      }
      const group=JSON.stringify([base.id,variant]),rows=signedGroups.get(group)??[];rows.push(r);signedGroups.set(group,rows);
      const sourceKey=JSON.stringify([d.sourceSha256,d.sourceRow,variant]),same=sourceKeys.get(sourceKey)??[];same.push(r);sourceKeys.set(sourceKey,same);
    }
  }
  for(const [key,rows] of signedGroups){
    const [baseId,variant]=JSON.parse(key) as [string,EstimateVariant],base=validById.get(baseId)!;
    const extended=(r:EstimateRow)=>signedGrosz(DEDUCTION_COMPONENTS.reduce((a,k)=>a+r[k]*(k==="labor_hours"?Number(cfg.labor_rate):1),0)*r.quantity);
    const baseCents=extended(base),creditCents=rows.map(extended);
    if(DEDUCTION_COMPONENTS.some(k=>{const baseAmount=base[k]*base.quantity,credit=rows.reduce((sum,r)=>sum+r[k]*Math.abs(r.quantity),0);return !Number.isFinite(credit)||credit>baseAmount+Math.max(1e-7,Math.abs(baseAmount)*1e-12);})||baseCents===null||creditCents.some(c=>c===null)||creditCents.reduce<number>((total,c)=>total+Math.abs(c??0),0)>baseCents)
      for(const row of rows)reject(row,variant,"Suma odjęć przewyższa dodatni koszt bazowy w składniku albo po zaokrągleniu.");
  }
  for(const [key,rows] of sourceKeys)if(rows.length>1){
    const variant=JSON.parse(key)[2] as EstimateVariant;
    for(const row of rows)reject(row,variant,"Powtórzona korekta z tego samego wiersza archiwum w wariancie.");
  }
  // If any membership is invalid, exclude this correction everywhere and
  // block every affected total, never silently omit it from a 'ready' variant.
  for(const r of valid.filter(r=>rejectedDeductions.has(r.id)))for(const variant of ESTIMATE_VARIANTS.filter(v=>r.applies_to.includes(v)))if(!issues.some(i=>i.rowId===r.id&&i.variant===variant&&i.code==="invalid_value"))
    report("invalid_value","rows.historical_deduction","Korekta historyczna została wyłączona z powodu rozbieżności w innym wariancie.",{rowId:r.id,variant});

  function compute(variant: EstimateVariant): EstimateVariantResult {
    const selected = valid.filter((row) => row.applies_to.includes(variant)&&!rejectedDeductions.has(row.id));
    const pendingRows = pending.filter(row => row.applies_to.includes(variant));
    if (!selected.length && !pendingRows.length) report("empty_variant", "rows", "Wariant nie ma poprawnych pozycji do rozliczenia.", { variant });
    const rows: EstimateLine[] = [];
    let cents = 0;
    const overflow = (path: string, rowId?: string) =>
      report("invalid_value", path, "Kwota przekracza zakres bezpiecznej kalkulacji.", { variant, rowId });
    const labor = cfg.labor_rate;
    if (amount(labor)) for (const row of selected) {
      const unitCost = row.material + row.labor_hours * labor + row.equipment + row.transport + row.disposal + row.other;
      const line = row.historical_deduction?signedGrosz(unitCost*row.quantity):toGrosz(unitCost * row.quantity);
      if (!amount(unitCost) || line === null || !Number.isSafeInteger(cents + line)) { overflow("rows", row.id); continue; }
      rows.push({ row, unitCost, lineCost: line / 100 });
      cents += line;
    }
    if(cents<0)overflow("rows");
    for(const i of duplicateDewateringRows([...valid,...pending],variant))report("pending_scope_check","dewatering_plan","Dwie metody lub pakiety tego samego rodzaju dla tej samej strefy. Rozdziel zakres albo wybierz jeden.",{variant,rowId:i.rowId,relatedRowId:i.prior});
    for(const i of reviewSoilLinks([...valid,...pending],new Set(rows.map(line=>line.row.id)),variant))report("pending_scope_check","soil_balance",i.message,{variant,rowId:i.rowId});
    if(variant==="full"&&cfg.scope_checks!==undefined&&validScopeDecisions(cfg.scope_checks)){
      for(const check of reviewScope([...valid,...pending],rows,cfg.scope_checks)){
        if(!check.valid)report("pending_scope_check","scope_checks."+check.key,"Rozstrzygnij: "+check.label+". "+check.guidance,{variant});
      }
    }
    const own = () => issues.filter((issue) => issue.variant === undefined || issue.variant === variant);
    const blocked = () => own().some((issue) => issue.severity === "error");
    let overhead: number | null = null;
    let profitBase: number | null = null;
    let profit: number | null = null;
    let total: number | null = null;
    if (!blocked() && amount(cfg.overhead) && amount(cfg.profit)) {
      overhead = toGrosz((cents / 100) * (cfg.overhead / 100));
      profitBase = overhead === null || !Number.isSafeInteger(cents + overhead) ? null : cents + overhead;
      profit = profitBase === null ? null : toGrosz((profitBase / 100) * (cfg.profit / 100));
      total = profit === null || profitBase === null || !Number.isSafeInteger(profitBase + profit) ? null : profitBase + profit;
      if (total === null) overflow("total");
    }
    const ready = !blocked();
    return {
      variant, status: !ready ? "incomplete" : own().length ? "review" : "ready",
      rows, pendingRows, pricedSubtotal: cents / 100,
      directCost: ready ? cents / 100 : null,
      overheadBase: ready ? cents / 100 : null,
      overheadAmount: ready && overhead !== null ? overhead / 100 : null,
      profitBase: ready && profitBase !== null ? profitBase / 100 : null,
      profitAmount: ready && profit !== null ? profit / 100 : null,
      total: ready && total !== null ? total / 100 : null, issues: own(),
    };
  }
  const variants = { boq: compute("boq"), design: compute("design"), full: compute("full") };
  return { status: issues.some((issue) => issue.severity === "error") ? "incomplete" : issues.length ? "review" : "ready", variants, issues };
}

export function validateEstimate(input: unknown): EstimateIssue[] { return calculateEstimates(input).issues; }

function csvCell(value: string | number | null | undefined): string {
  if (value == null) return "";
  if (typeof value === "number") return String(value).replace(".", ",");
  const prefix = /^[\s\u200B-\u200F\u202A-\u202E\u2060-\u206F]*[=+@-]|^[\t\r\n]/u.test(value) ? "'" : "";
  return `"${prefix + value.replaceAll('"', '""')}"`;
}

/** Polish Excel dialect: UTF-8 BOM, semicolon, decimal comma. Incomplete quote totals remain blank. */
export function exportEstimateCsv(input: unknown, variant: EstimateVariant): string {
  if (!variantKey(variant)) throw new TypeError("Nieznany wariant kosztorysu.");
  const result = calculateEstimates(input).variants[variant];
  const rows: (string | number | null | undefined)[][] = [
    ["Wariant", variant, "Status", result.status],
    ["ID", "Opis", "Odwołanie", "J.m.", "Ilość", "Źródło", "M/j.m.", "r-g/j.m.", "S/j.m.", "Transport/j.m.", "Utylizacja/j.m.", "Inne/j.m.", "Netto/j.m.", "Netto pozycji", "Uwagi", "Status ceny", "Wersja dokumentu", "Źródło i data ceny", "Rozstrzygnięcie pełnego zakresu"],
    ...result.rows.map(({ row, unitCost, lineCost }) => [
      row.id, row.label, row.reference, row.unit, row.quantity, row.source, row.material, row.labor_hours,
      row.equipment, row.transport, row.disposal, row.other, unitCost, lineCost, [row.note,describeHistoricalDeduction(row.historical_deduction),describeMaterialPurchaseBasis(row.material_purchase_basis),describeCostRecipe(row.cost_recipe,(input as EstimateInput).labor_rate),describeEquipmentPlan(row.equipment_plan),describeTransportPlan(row.transport_plan),describeSoilBalance(row.soil_balance),describeDewateringPlan(row.dewatering_plan,(input as EstimateInput).labor_rate)].filter(Boolean).join(" | "), row.historical_deduction?"Korekta ujemna":"Wyceniona", row.document_revision, row.price_reference, row.full_scope_note,
    ]),
    ...result.pendingRows.map(row => [row.id, row.label, row.reference, row.unit, row.quantity, row.source, null, null, null, null, null, null, null, null, [row.note,describeHistoricalDeduction(row.historical_deduction),describeMaterialPurchaseBasis(row.material_purchase_basis),describeCostRecipe(row.cost_recipe,(input as EstimateInput).labor_rate),describeEquipmentPlan(row.equipment_plan),describeTransportPlan(row.transport_plan),describeSoilBalance(row.soil_balance),describeDewateringPlan(row.dewatering_plan,(input as EstimateInput).labor_rate)].filter(Boolean).join(" | "), "Brak potwierdzonej ceny", row.document_revision, row.price_reference, row.full_scope_note]),
    [],
    ["Podsumowanie poprawnie wycenionych pozycji", result.pricedSubtotal],
    ["Koszt bezpośredni", result.directCost], ["Podstawa narzutu", result.overheadBase], ["Narzut", result.overheadAmount],
    ["Podstawa zysku", result.profitBase], ["Zysk", result.profitAmount], ["Suma netto", result.total],
    ...result.issues.map((issue) => [issue.severity, issue.path, issue.rowId, issue.message]),
  ];
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(";")).join("\r\n") + "\r\n";
}
