import {describeHistoricalDeduction} from "./historical-deduction";
import {describeCostRecipe} from "./cost-recipe";
import {describeMaterialPurchaseBasis} from "./material-purchase-basis";
import {describeDewateringPlan} from "./dewatering-plan";
import {describeSoilBalance} from "./soil-balance";
import {describeTransportPlan} from "./transport-plan";
import {describeEquipmentPlan} from "./equipment-plan";
import { CFB, utils, write } from "xlsx";
import { calculateEstimates, ESTIMATE_VARIANTS, type EstimateRow, type EstimateInput } from "./estimates";
import { compareEstimateRevisions, estimateBreakdown, costLabels } from "./estimate-review";
import {reviewScope,validScopeDecisions} from "./scope-review";
import { reviewEarthworks } from "./earthwork-review";

const names = { boq: "Przedmiar", design: "Projekt", full: "Pełny zakres" } as const;
const origins = { boq: "Przedmiar", design: "Projekt", added: "Uzupełnienie" } as const;
const status = { ready: "Gotowy", review: "Do sprawdzenia", incomplete: "Niekompletny" } as const;
const amount = "#,##0.00";
type Value = string | number | null | undefined;
type Origin = EstimateRow["source"];
const originColors: Record<Origin, string> = { boq: "DDF3E4", design: "DCEBFA", added: "FCE7C8" };
type ColorRows = Record<number, Map<number, Origin>>;

/**
 * SheetJS community edition writes number formatting but not arbitrary cell fills.
 * Apply the three fixed provenance fills to its OWN generated XLSX XML, preserving
 * each cell's existing numeric style. No external documents or user XML are parsed.
 */
function addOriginColors(data: Uint8Array, colorRows: ColorRows): Uint8Array {
  const zip = CFB.read(data, { type: "array" });
  const locate = (path: string) => {
    const index = (zip.FullPaths as string[]).findIndex(p => p === "Root Entry/" + path);
    if (index < 0) throw new Error("Missing XLSX part: " + path);
    return zip.FileIndex[index];
  };
  const decode = (path: string) => new TextDecoder().decode(locate(path).content);
  const replace = (path: string, value: string) => {
    const part = locate(path);
    part.content = new TextEncoder().encode(value);
    part.size = part.content.length;
  };
  let styles = decode("xl/styles.xml");
  const fills = styles.match(/<fills count="(\d+)">([\s\S]*?)<\/fills>/u);
  const xfs = styles.match(/<cellXfs count="(\d+)">([\s\S]*?)<\/cellXfs>/u);
  if (!fills || !xfs) throw new Error("Unexpected XLSX style structure");
  const fillCount = Number(fills[1]);
  const originals = xfs[2].match(/<xf\b[^>]*\/>/gu) ?? [];
  if (originals.length !== Number(xfs[1])) throw new Error("Unexpected XLSX cell styles");
  const keys = Object.keys(originColors) as Origin[];
  const styled = new Map<string, number>();
  const extra: string[] = [];
  for (const [i, key] of keys.entries()) {
    for (const [base, original] of originals.entries()) {
      styled.set(key + ":" + base, originals.length + extra.length);
      const next = original.replace(/\bfillId="\d+"/u, `fillId="${fillCount + i}"`)
        .replace(/\sapplyFill="[^"]*"/u, "").replace(/\/>$/u, ' applyFill="1"/>');
      extra.push(next);
    }
  }
  styles = styles.replace(fills[0], `<fills count="${fillCount + keys.length}">${fills[2]}${keys.map(key =>
    `<fill><patternFill patternType="solid"><fgColor rgb="FF${originColors[key]}"/><bgColor indexed="64"/></patternFill></fill>`).join("")}</fills>`);
  styles = styles.replace(xfs[0], `<cellXfs count="${originals.length + extra.length}">${xfs[2]}${extra.join("")}</cellXfs>`);
  replace("xl/styles.xml", styles);
  for (const [sheetNumber, origins] of Object.entries(colorRows)) {
    const path = `xl/worksheets/sheet${sheetNumber}.xml`;
    const content = decode(path).replace(/<c\b([^>]*\br="[A-Z]+(\d+)"[^>]*)>/gu, (tag, attrs: string, row: string) => {
      const key = origins.get(Number(row));
      if (!key) return tag;
      const base = Number(attrs.match(/\bs="(\d+)"/u)?.[1] ?? 0);
      const style = styled.get(key + ":" + base);
      if (style === undefined) throw new Error("Unexpected XLSX style index");
      const selfClosing = attrs.endsWith("/");
      const clean = attrs.replace(/\ss="\d+"/u, "").replace(/\/$/u, "");
      return "<c" + clean + ` s="${style}"${selfClosing ? "/" : ""}>`;
    });
    replace(path, content);
  }
  return new Uint8Array(CFB.write(zip, { type: "buffer", fileType: "zip", compression: true }));
}

function sheet(rows: Value[][], widths: number[]) {
  const s = utils.aoa_to_sheet(rows);
  s["!cols"] = widths.map((wch) => ({ wch }));
  return s;
}

function link(s: ReturnType<typeof sheet>, cell: string, destination: string) {
  utils.cell_set_internal_link(s[cell], `'${destination}'!A1`, "Przejdź do arkusza");
}

/** Direct costs are a snapshot of validated server-calculated lines. Only two
 * pricing inputs (markup and profit) are editable in the summary; generated
 * formulas reuse the snapshot bases. Unpriced variants never get offer formulas. */
export function exportEstimateWorkbook(input: unknown, previous?: EstimateInput | null): Uint8Array {
  const report = calculateEstimates(input);
  const cfg = typeof input === "object" && input ? input as Record<string, unknown> : {};
  const value = (key: string) => typeof cfg[key] === "number" && Number.isFinite(cfg[key]) ? cfg[key] as number : null;
  const breakdowns=ESTIMATE_VARIANTS.map(v=>estimateBreakdown(report,v,value("labor_rate")??0));
  const book = utils.book_new();
  const colorRows: ColorRows = { 5: new Map([[4, "boq"], [5, "design"], [6, "added"]]) };
  // Keep the scope review available even when a row was excluded from pricing.
  // Its search reads only label, note, variant membership, transport and disposal.
  const earthworkInput: EstimateRow[] = (Array.isArray(cfg.rows) ? cfg.rows : []).flatMap((raw: unknown) => {
    if (typeof raw !== "object" || raw === null) return [];
    const r = raw as Record<string, unknown>;
    if (typeof r.label !== "string" || !Array.isArray(r.applies_to)) return [];
    return [{
      id: "", unit: "", quantity: NaN, source: "added" as const, label: r.label,
      note: typeof r.note === "string" ? r.note : undefined,
      applies_to: r.applies_to.filter((v): v is string => typeof v === "string"),
      material: NaN, labor_hours: NaN, equipment: NaN, other: NaN,
      transport: typeof r.transport === "number" && Number.isFinite(r.transport) ? r.transport : NaN,
      disposal: typeof r.disposal === "number" && Number.isFinite(r.disposal) ? r.disposal : NaN,
    }];
  });
  const earthworks = reviewEarthworks(earthworkInput);
  const scopeChecks=reviewScope([...report.variants.full.rows.map(x=>x.row),...report.variants.full.pendingRows],report.variants.full.rows,validScopeDecisions(cfg.scope_checks)?cfg.scope_checks:undefined);
  const summary = sheet([
    ["Kosztorys TenderLoop"],
    ["Zmień D4 (narzut) i F4 (zysk), aby przeliczyć ceny ofert. Obmiar, ceny i robocizna są zapisem kosztów z TenderLoop."],
    ["Status skoroszytu", status[report.status], "Rewizja", value("revision")],
    ["Robocizna (zł/r-g, stała)", value("labor_rate"), "Narzut (%) – edytuj", value("overhead"), "Zysk (%) – edytuj", value("profit")],
    ["Legenda", "Braki i zakres", previous ? "Porównanie rewizji" : null],
    ["Wariant", "Status", "Suma poprawnych pozycji", "Bezpośredni", "Narzut", "Zysk", "Netto"],
    ...ESTIMATE_VARIANTS.map((variant) => {
      const r = report.variants[variant];
      return [names[variant], status[r.status], r.pricedSubtotal, r.directCost, r.overheadAmount, r.profitAmount, r.total];
    }),
    [], ["Struktura kosztów bezpośrednich — tylko poprawnie wycenione pozycje"],
    ["Składnik", ...ESTIMATE_VARIANTS.map(v=>names[v])],
    ...Object.entries(costLabels).map(([key,label])=>[label,...breakdowns.map(b=>b[key as keyof typeof costLabels])]),
  ], [37, 22, 30, 18, 15, 15, 18]);
  link(summary, "A5", "Legenda");
  link(summary, "B5", "Braki i zakres");
  if(previous)link(summary,"C5","Porównanie rewizji");
  ESTIMATE_VARIANTS.forEach((v, i) => link(summary, `A${7 + i}`, names[v]));
  for (let n = 7; n <= 9; n++) for (const c of "CDEFG") {
    if (summary[`${c}${n}`]) summary[`${c}${n}`].z = amount;
  }
  for(let n=13;n<13+Object.keys(costLabels).length;n++)for(const c of "BCD")if(summary[`${c}${n}`])summary[`${c}${n}`].z=amount;
  // Only formulas constructed from fixed cell addresses; user strings are never formula inputs.
  // Empty/negative or non-numeric markups deliberately blank all offer-price cells.
  for (const [i, variant] of ESTIMATE_VARIANTS.entries()) {
    if (report.variants[variant].total == null) continue;
    const n=i+7;
    const guard='AND(ISNUMBER($D$4),$D$4>=0,ISNUMBER($F$4),$F$4>=0)';
    summary[`E${n}`].f=`IF(${guard},ROUND(D${n}*$D$4/100,2),"")`;
    summary[`F${n}`].f=`IF(${guard},ROUND((D${n}+E${n})*$F$4/100,2),"")`;
    summary[`G${n}`].f=`IF(${guard},ROUND(D${n}+E${n}+F${n},2),"")`;
  }
  utils.book_append_sheet(book, summary, "Podsumowanie");
  for (const variant of ESTIMATE_VARIANTS) {
    const r = report.variants[variant];
    const allRows = [...r.rows.map(({row}) => row), ...r.pendingRows];
    colorRows[2 + ESTIMATE_VARIANTS.indexOf(variant)] = new Map(allRows.map((row, i) => [i + 4, row.source]));
    const s = sheet([
      [names[variant], status[r.status]], ["Podsumowanie", "Legenda", "Braki i zakres"],
      ["ID", "Opis", "Odwołanie", "J.m.", "Ilość", "Źródło", "Materiały/j.m.", "r-g/j.m.",
        "Sprzęt/j.m.", "Transport/j.m.", "Urobek: odbiór i utylizacja/j.m.", "Inne/j.m.", "Netto/j.m.", "Netto pozycji", "Uwagi", "Status ceny", "Wersja dokumentu", "Źródło i data ceny", "Rozstrzygnięcie pełnego zakresu"],
      ...r.rows.map(({row, unitCost, lineCost}) => [
        row.id, row.label, row.reference, row.unit, row.quantity, origins[row.source], row.material, row.labor_hours,
        row.equipment, row.transport, row.disposal, row.other, unitCost, lineCost, [row.note,describeHistoricalDeduction(row.historical_deduction),describeMaterialPurchaseBasis(row.material_purchase_basis),describeCostRecipe(row.cost_recipe,cfg.labor_rate),describeEquipmentPlan(row.equipment_plan),describeTransportPlan(row.transport_plan),describeSoilBalance(row.soil_balance),describeDewateringPlan(row.dewatering_plan,cfg.labor_rate)].filter(Boolean).join(" | "), row.historical_deduction?"Korekta ujemna":"Wyceniona", row.document_revision, row.price_reference, row.full_scope_note,
      ]),
      ...r.pendingRows.map(row => [row.id, row.label, row.reference, row.unit, row.quantity, origins[row.source], null, null, null, null, null, null, null, null, [row.note,describeHistoricalDeduction(row.historical_deduction),describeMaterialPurchaseBasis(row.material_purchase_basis),describeCostRecipe(row.cost_recipe,cfg.labor_rate),describeEquipmentPlan(row.equipment_plan),describeTransportPlan(row.transport_plan),describeSoilBalance(row.soil_balance),describeDewateringPlan(row.dewatering_plan,cfg.labor_rate)].filter(Boolean).join(" | "), "Brak potwierdzonej ceny", row.document_revision, row.price_reference, row.full_scope_note]),
      [], ["Suma poprawnych pozycji", r.pricedSubtotal], ["Koszt bezpośredni", r.directCost],
      ["Narzut", r.overheadAmount], ["Zysk", r.profitAmount], ["Netto", r.total], [],
      ["Walidacja", "Pole", "Pozycja", "Uwagi"],
      ...r.issues.map((i) => [i.severity === "error" ? "Błąd" : "Ostrzeżenie", i.path, i.rowId, i.message]),
    ], [24, 48, 36, 11, 12, 17, 18, 14, 17, 17, 35, 18, 15, 17, 48, 28, 28, 45, 50]);
    link(s, "A2", "Podsumowanie");
    link(s, "B2", "Legenda");
    link(s, "C2", "Braki i zakres");
    if (allRows.length) s["!autofilter"] = { ref: `A3:S${3 + allRows.length}` };
    for (let n = 4; n < 4 + r.rows.length; n++) for (const c of "GIJKLMN") if (s[`${c}${n}`]) s[`${c}${n}`].z = amount;
    for (let n = 5 + allRows.length; n <= 9 + allRows.length; n++) if (s[`B${n}`]) s[`B${n}`].z = amount;
    if (r.total != null) {
      const row=7+ESTIMATE_VARIANTS.indexOf(variant);
      for (const [offset,col] of [[7,"E"],[8,"F"],[9,"G"]] as const) {
        const cell=s[`B${allRows.length+offset}`];
        if(cell) cell.f=`IF(ISNUMBER('Podsumowanie'!${col}${row}),'Podsumowanie'!${col}${row},"")`;
      }
    }
    utils.book_append_sheet(book, s, names[variant]);
  }
  const legend = sheet([
    ["Legenda kosztorysu"], ["Podsumowanie"], ["Źródło", "Znaczenie"],
    ["Przedmiar", "Zielony – pozycja oparta na przedmiarze."],
    ["Projekt", "Niebieski – pozycja oparta na dokumentacji projektowej."],
    ["Uzupełnienie", "Pomarańczowy – pozycja dodana wyłącznie w wariancie pełnym."],
    ["Transport", "Osobny składnik kosztu dowozu/wywozu; bez opłaty za przyjęcie."],
    ["Urobek", "Pole odbioru i utylizacji; nie powtarzaj transportu."],
    ["Odwodnienie", "Oddzielnie opisana pozycja; sprzęt i obsługa w odpowiednich kolumnach. Eksport nie wyodrębnia automatycznie kosztów z innych pozycji."],
    ["Netto", "Kwoty bez VAT. Zysk dolicza się do kosztu bezpośredniego z narzutem; nie oznacza marży od ceny."],
    ["Brak sumy netto", "Wariant ma błędy lub braki. Suma poprawnych pozycji nie jest pełną wyceną."],
    ["Kalkulator oferty", "W arkuszu Podsumowanie zmieniaj D4 (narzut) i F4 (zysk). Cena przelicza się w trzech wariantach z zachowaniem kosztu bezpośredniego. Pozostałe wartości są zapisem statycznym; edytuj je w aplikacji i ponownie wyeksportuj."],
  ], [27, 105]);
  link(legend, "A2", "Podsumowanie");
  utils.book_append_sheet(book, legend, "Legenda");
  const costField = /(?:^|\.)(material|labor_hours|equipment|transport|disposal|other|labor_rate|overhead|profit)$/u;
  const review = sheet([
    ["Braki cen i przegląd zakresu"],
    ["Podsumowanie", "Pełny zakres"],
    ["Brak wartości to nie zero. Lista obejmuje błędy walidacji i wskazówki do sprawdzenia zakresu."],
    ["Typ", "Wariant", "Pozycja", "Pole", "Opis"],
    ...report.issues.map((i) => [
      i.code === "pending_cost" || (i.code === "missing_value" && costField.test(i.path)) ? "Brak stawki lub kosztu"
        : i.code === "unreconciled_scope" ? "Brak rozstrzygnięcia pełnego zakresu" : i.severity === "warning" ? "Do sprawdzenia" : "Brak danych lub błąd",
      i.variant ? names[i.variant] : "Wspólny",
      i.rowId ?? null, i.path, i.message,
    ]),
    ...(report.issues.length ? [] : [["Brak błędów lub ostrzeżeń walidacji."]]),
    [],
    ["Roboty ziemne: pełny zakres"],
    ["Dopasowanie tekstowe to wskazówka, nie potwierdzenie wymogu projektu ani kompletnej wyceny."],
    ["Temat", "Sygnał w danych", "Co zweryfikować"],
    ...earthworks.map((item) => [
      item.label, item.covered ? "Znaleziono wzmiankę lub koszt" : "Nie znaleziono w danych", item.guidance,
    ]),
    ...(earthworks.length ? [] : [["Nie wykryto pozycji wykopu lub korytowania w danych pełnego zakresu."]]),
    [], ["Kontrola kompletności kosztów"],
    ["Temat", "Status", "ID powiązanych pozycji", "Uzasadnienie", "Co zweryfikować"],
    ...scopeChecks.map(check=>[check.label,check.valid?(check.decision?.state==="included"?"Ujęte w wycenie":"Nie dotyczy"):"Do sprawdzenia",check.decision?.row_ids?.join(", "),check.decision?.note,check.guidance]),

  ], [43, 35, 75, 29, 86]);
  link(review, "A2", "Podsumowanie");
  link(review, "B2", "Pełny zakres");
  utils.book_append_sheet(book, review, "Braki i zakres");
  if(previous){
    const comparison=compareEstimateRevisions(previous,input as EstimateInput);
    const deltas=sheet([
      ["Porównanie rewizji (zapisane ceny; zmiana narzutu w Podsumowaniu nie zmienia historii)"],
      ["Podsumowanie","Poprzednia rewizja",previous.revision,"Aktualna rewizja",value("revision")],
      ["Wariant","Koszt bezpośredni przed","Koszt bezpośredni po","Różnica bezpośrednia","Oferta przed","Oferta po","Różnica oferty"],
      ...ESTIMATE_VARIANTS.map(v=>{const c=comparison[v];return[names[v],c.beforeDirect,c.afterDirect,c.directDelta,c.beforeOffer,c.afterOffer,c.offerDelta];}),
      [],
      ["Wariant","ID","Pozycja","Typ","Zmienione pola","Ilość przed","J.m. przed","Ilość po","J.m. po","Netto/j.m. przed","Netto/j.m. po","Koszt przed","Koszt po","Różnica bezpośrednia"],
      ...ESTIMATE_VARIANTS.flatMap(v=>comparison[v].rows.map(r=>[names[v],r.id,r.label,r.kind,r.changes.join("; "),r.beforeQuantity,r.beforeUnit,r.afterQuantity,r.afterUnit,r.beforeUnitCost,r.afterUnitCost,r.beforeCost,r.afterCost,r.delta])),
      [],["Pusta różnica oznacza, że co najmniej jedna cena nie jest potwierdzona. Pozycje rozpoznawane według ID, nie nazwy."],
      ["Parametr", "Przed", "Po"],
      ["Stawka robocizny zł/r-g",previous.labor_rate,value("labor_rate")],
      ["Narzut %",previous.overhead,value("overhead")],
      ["Zysk %",previous.profit,value("profit")],
      [],["Kontrola kompletności", "Stan przed", "Stan po", "Uzasadnienie przed", "Uzasadnienie po"],
      ...Array.from(new Set([...Object.keys(previous.scope_checks??{}),...Object.keys(validScopeDecisions(cfg.scope_checks)?cfg.scope_checks:{})])).map(key=>{
        const old=previous.scope_checks?.[key],next=validScopeDecisions(cfg.scope_checks)?cfg.scope_checks[key]:undefined;
        const label=scopeChecks.find(x=>x.key===key)?.label??key;
        return [label,old?.state==="included"?"Ujęte":old?.state==="not_applicable"?"Nie dotyczy":null,next?.state==="included"?"Ujęte":next?.state==="not_applicable"?"Nie dotyczy":null,old?.note,next?.note];
      }),
    ],[24,26,40,18,42,18,16,16,16,20,20,20,20,24]);
    link(deltas,"A2","Podsumowanie");
    for(let n=4;n<=6;n++)for(const c of "BCDEFG")if(deltas[`${c}${n}`])deltas[`${c}${n}`].z=amount;
    for(let n=9;n<9+ESTIMATE_VARIANTS.reduce((sum,v)=>sum+comparison[v].rows.length,0);n++)for(const c of "JKLMN")if(deltas[`${c}${n}`])deltas[`${c}${n}`].z=amount;
    utils.book_append_sheet(book,deltas,"Porównanie rewizji");
  }
  return addOriginColors(new Uint8Array(write(book, { bookType: "xlsx", type: "array", compression: true })), colorRows);
}
