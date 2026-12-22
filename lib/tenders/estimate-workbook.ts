import { CFB, utils, write } from "xlsx";
import { calculateEstimates, ESTIMATE_VARIANTS, type EstimateRow } from "./estimates";
import { reviewEarthworks } from "./earthwork-review";

const names = { boq: "Przedmiar", design: "Projekt", full: "Pełny zakres" } as const;
const origins = { boq: "Przedmiar", design: "Projekt", added: "Uzupełnienie" } as const;
const status = { ready: "Gotowy", review: "Do sprawdzenia", incomplete: "Niekompletny" } as const;
const amount = "#,##0.00";
type Value = string | number | null | undefined;
type Origin = EstimateRow["source"];
const originColors: Record<Origin, string> = { boq: "DCEBFA", design: "DDF3E4", added: "FCE7C8" };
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

/** Snapshot produced by the same domain calculator as CSV and UI; no Excel formulas. */
export function exportEstimateWorkbook(input: unknown): Uint8Array {
  const report = calculateEstimates(input);
  const cfg = typeof input === "object" && input ? input as Record<string, unknown> : {};
  const value = (key: string) => typeof cfg[key] === "number" && Number.isFinite(cfg[key]) ? cfg[key] as number : null;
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
  const summary = sheet([
    ["Kosztorys TenderLoop"],
    ["Zapis statyczny: po zmianie danych w TenderLoop wyeksportuj skoroszyt ponownie."],
    ["Status skoroszytu", status[report.status], "Rewizja", value("revision")],
    ["Robocizna (zł/r-g)", value("labor_rate"), "Narzut (%)", value("overhead"), "Zysk (%)", value("profit")],
    ["Legenda", "Braki i zakres"],
    ["Wariant", "Status", "Suma poprawnych pozycji", "Bezpośredni", "Narzut", "Zysk", "Netto"],
    ...ESTIMATE_VARIANTS.map((variant) => {
      const r = report.variants[variant];
      return [names[variant], status[r.status], r.pricedSubtotal, r.directCost, r.overheadAmount, r.profitAmount, r.total];
    }),
  ], [37, 19, 30, 18, 15, 15, 18]);
  link(summary, "A5", "Legenda");
  link(summary, "B5", "Braki i zakres");
  ESTIMATE_VARIANTS.forEach((v, i) => link(summary, `A${7 + i}`, names[v]));
  for (let n = 7; n <= 9; n++) for (const c of "CDEFG") {
    if (summary[`${c}${n}`]) summary[`${c}${n}`].z = amount;
  }
  utils.book_append_sheet(book, summary, "Podsumowanie");
  for (const variant of ESTIMATE_VARIANTS) {
    const r = report.variants[variant];
    colorRows[2 + ESTIMATE_VARIANTS.indexOf(variant)] = new Map(r.rows.map(({row}, i) => [i + 4, row.source]));
    const s = sheet([
      [names[variant], status[r.status]], ["Podsumowanie", "Legenda", "Braki i zakres"],
      ["ID", "Opis", "Odwołanie", "J.m.", "Ilość", "Źródło", "Materiały/j.m.", "r-g/j.m.",
        "Sprzęt/j.m.", "Transport/j.m.", "Urobek: odbiór i utylizacja/j.m.", "Inne/j.m.", "Netto/j.m.", "Netto pozycji", "Uwagi"],
      ...r.rows.map(({row, unitCost, lineCost}) => [
        row.id, row.label, row.reference, row.unit, row.quantity, origins[row.source], row.material, row.labor_hours,
        row.equipment, row.transport, row.disposal, row.other, unitCost, lineCost, row.note,
      ]),
      [], ["Suma poprawnych pozycji", r.pricedSubtotal], ["Koszt bezpośredni", r.directCost],
      ["Narzut", r.overheadAmount], ["Zysk", r.profitAmount], ["Netto", r.total], [],
      ["Walidacja", "Pole", "Pozycja", "Uwagi"],
      ...r.issues.map((i) => [i.severity === "error" ? "Błąd" : "Ostrzeżenie", i.path, i.rowId, i.message]),
    ], [24, 48, 36, 11, 12, 17, 18, 14, 17, 17, 35, 18, 15, 17, 48]);
    link(s, "A2", "Podsumowanie");
    link(s, "B2", "Legenda");
    link(s, "C2", "Braki i zakres");
    if (r.rows.length) s["!autofilter"] = { ref: `A3:O${3 + r.rows.length}` };
    for (let n = 4; n < 4 + r.rows.length; n++) for (const c of "GIJKLMN") s[`${c}${n}`].z = amount;
    for (let n = 5 + r.rows.length; n <= 9 + r.rows.length; n++) if (s[`B${n}`]) s[`B${n}`].z = amount;
    utils.book_append_sheet(book, s, names[variant]);
  }
  const legend = sheet([
    ["Legenda kosztorysu"], ["Podsumowanie"], ["Źródło", "Znaczenie"],
    ["Przedmiar", "Niebieski – pozycja oparta na przedmiarze."],
    ["Projekt", "Zielony – pozycja oparta na dokumentacji projektowej."],
    ["Uzupełnienie", "Pomarańczowy – pozycja dodana wyłącznie w wariancie pełnym."],
    ["Transport", "Osobny składnik kosztu dowozu/wywozu; bez opłaty za przyjęcie."],
    ["Urobek", "Pole odbioru i utylizacji; nie powtarzaj transportu."],
    ["Odwodnienie", "Oddzielnie opisana pozycja; sprzęt i obsługa w odpowiednich kolumnach. Eksport nie wyodrębnia automatycznie kosztów z innych pozycji."],
    ["Netto", "Kwoty bez VAT. Zysk dolicza się do kosztu bezpośredniego z narzutem; nie oznacza marży od ceny."],
    ["Brak sumy netto", "Wariant ma błędy lub braki. Suma poprawnych pozycji nie jest pełną wyceną."],
    ["Zapis statyczny", "Kwoty pochodzą z kalkulatora TenderLoop; arkusze nie przeliczają się po edycji."],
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
      i.code === "missing_value" && costField.test(i.path) ? "Brak stawki lub kosztu"
        : i.severity === "warning" ? "Do sprawdzenia" : "Brak danych lub błąd",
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
  ], [43, 35, 75, 29, 86]);
  link(review, "A2", "Podsumowanie");
  link(review, "B2", "Pełny zakres");
  utils.book_append_sheet(book, review, "Braki i zakres");
  return addOriginColors(new Uint8Array(write(book, { bookType: "xlsx", type: "array", compression: true })), colorRows);
}
