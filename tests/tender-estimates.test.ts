import { describe, expect, it } from "vitest";
import { calculateEstimates, ESTIMATE_VARIANTS, exportEstimateCsv, validateEstimate, type EstimateInput, type EstimateRow } from "../lib/tenders/estimates";

const row = (changes: Partial<EstimateRow> = {}): EstimateRow => ({
  id: "p1", label: "Rurociąg PE", unit: "m", quantity: 3, source: "boq",
  applies_to: [...ESTIMATE_VARIANTS], material: 11, labor_hours: 0.5,
  equipment: 1, transport: 2, disposal: 3, other: 4, ...changes,
});
const model = (rows = [row()]): EstimateInput => ({ rows, overhead: 10, profit: 10, labor_rate: 30, revision: 1 });

describe("TenderLoop estimates", () => {
  it("calculates exactly three scenarios and shows separate net uplift bases", () => {
    const input = model([row(), row({
      id: "p2", label: "Nowa armatura", quantity: 1, source: "added", applies_to: ["full"],
    })]);
    const result = calculateEstimates(input);
    expect(result.status).toBe("ready");
    expect(Object.keys(result.variants)).toEqual([...ESTIMATE_VARIANTS]);
    expect(result.variants.boq).toMatchObject({
      directCost: 108, overheadBase: 108, overheadAmount: 10.8, profitBase: 118.8, profitAmount: 11.88, total: 130.68,
    });
    expect(result.variants.design.total).toBe(130.68);
    expect(result.variants.full).toMatchObject({ directCost: 144, total: 174.24 });
  });

  it("accumulates individually rounded lines rather than rounding unit rates or the grand total once", () => {
    const baseline = { labor_hours: 0, equipment: 0, transport: 0, disposal: 0, other: 0 };
    const result = calculateEstimates({
      ...model([
        row({ ...baseline, material: 1.005, quantity: 1 }),
        row({ ...baseline, id: "p2", label: "Armatura", material: 0.335, quantity: 3 }),
        row({ ...baseline, id: "p3", label: "Obsypka", material: 0.33499, quantity: 3 }),
      ]),
      overhead: 0, profit: 0,
    });
    expect(result.variants.boq.rows.map((r) => r.lineCost)).toEqual([1.01, 1.01, 1]);
    expect(result.variants.boq.total).toBe(3.02);
  });

  it("marks missing components without treating them as zero, only affecting the selected variant", () => {
    const input = model([row()]);
    const result = calculateEstimates({
      ...input, rows: [...input.rows, { ...row({ id: "p2", applies_to: ["full"] }), material: null }],
    });
    expect(result.status).toBe("incomplete");
    expect(result.variants.boq.total).toBe(130.68);
    expect(result.variants.full.total).toBeNull();
    expect(result.variants.full.pricedSubtotal).toBe(108);
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "missing_value", path: "rows.1.material", variant: "full" }));
  });

  it("keeps explicitly pending scope without silently pricing zero placeholders", () => {
    const pending = row({ id: "p2", label: "Wynajem pomp", source: "added", applies_to: ["full"], pricing_state: "pending", equipment: 0 });
    const result = calculateEstimates(model([row(), pending]));
    expect(result.variants.boq.total).toBe(130.68);
    expect(result.variants.full.total).toBeNull();
    expect(result.variants.full.pricedSubtotal).toBe(108);
    expect(result.variants.full.pendingRows).toEqual([pending]);
    expect(result.variants.full.issues).toContainEqual(expect.objectContaining({ code: "pending_cost", rowId: "p2" }));
    const csv = exportEstimateCsv(model([row(), pending]), "full");
    expect(csv).toContain("Wynajem pomp");
    expect(csv).toContain("Brak potwierdzonej ceny");
    expect(csv).toContain('"Suma netto";\r\n');
    expect(calculateEstimates(model([row(), {...pending, pricing_state:"confirmed", equipment: 100}])).variants.full.total).not.toBeNull();
  });

  it("requires explicit confirmation of entirely zero-priced legacy lines", () => {
    const zero = row({material:0,labor_hours:0,equipment:0,transport:0,disposal:0,other:0});
    expect(calculateEstimates(model([zero])).variants.boq.total).toBeNull();
    expect(calculateEstimates(model([{...zero,pricing_state:"confirmed"}])).variants.boq.total).toBe(0);
    expect(calculateEstimates(model([{...zero,pricing_state:"pending",material:-1}])).issues).toContainEqual(expect.objectContaining({code:"invalid_value",path:"rows.0.material"}));
  });

  it("requires a reconciliation decision for every excluded source row", () => {
    const source = row({id:"W1",applies_to:["boq"],label:"Urobek z wykopu"});
    const input = model([row(),source]);
    expect(calculateEstimates(input).variants.full.total).toBeNull();
    expect(calculateEstimates(input).variants.boq.total).not.toBeNull();
    expect(calculateEstimates(input).issues).toContainEqual(expect.objectContaining({code:"unreconciled_scope",variant:"full",rowId:"W1"}));
    expect(calculateEstimates(model([row(),{...source,full_scope_note:"Transport i odbiór rozliczone w pozycji p1."}])).variants.full.total).not.toBeNull();
  });

  it("rejects duplicated IDs, malformed variants and added items in literal paths", () => {
    const input = model([row(), row({ source: "added", applies_to: ["boq", "fourth"] })]);
    const issues = validateEstimate(input);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "invalid_value", path: "rows.1.applies_to" }),
      expect.objectContaining({ code: "duplicate_id" }),
    ]));
    expect(calculateEstimates(input).variants.boq.total).toBeNull();
  });

  it("warns about repeated labels/references inside an actual variant without silently deleting lines", () => {
    const a = row({ reference: "KNR Test", applies_to: ["boq", "full"] });
    const b = row({ id: "p2", label: "  Rurociąg   PE ", reference: " knr TEST ", applies_to: ["design", "full"] });
    const result = calculateEstimates(model([a, b]));
    expect(result.variants.boq.status).toBe("ready");
    expect(result.variants.design.status).toBe("ready");
    expect(result.variants.full.status).toBe("review");
    expect(result.variants.full.directCost).toBe(216);
    expect(result.variants.full.issues).toHaveLength(1);
    expect(result.variants.full.issues[0]).toMatchObject({ code: "possible_overlap", rowId: "p2", relatedRowId: "p1" });
  });

  it("distinguishes empty estimate from a deliberate zero-cost estimate", () => {
    const empty = calculateEstimates(model([]));
    expect(empty.variants.full.total).toBeNull();
    expect(empty.issues.filter(({ code }) => code === "empty_variant")).toHaveLength(3);
    const zero = calculateEstimates(model([row({ quantity: 0 })]));
    expect(zero.variants.boq.total).toBe(0);
    expect(zero.status).toBe("ready");
  });

  it("rejects non-finite, negative and overflow amounts", () => {
    expect(calculateEstimates(model([row({ material: Infinity })])).status).toBe("incomplete");
    expect(calculateEstimates(model([row({ labor_hours: -1 })])).status).toBe("incomplete");
    expect(calculateEstimates(model([row({ material: Number.MAX_SAFE_INTEGER })])).variants.design.total).toBeNull();
    expect(calculateEstimates({ ...model(), profit: -5 }).variants.boq.total).toBeNull();
  });

  it("defuses formula-like text in Excel CSV, escapes quoting and preserves Polish decimals", () => {
    const csv = exportEstimateCsv(model([row({ id: "=1+1", label: '  +A1;"tekst"', note: "\n@A1", reference: "-1+2" })]), "full");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain(`"'=1+1";"'  +A1;""tekst""";"'-1+2"`);
    expect(csv).toContain(`"'\n@A1"`);
    expect(csv).toContain(";0,5;");
    expect(csv).toContain('"Suma netto";130,68');
  });

  it("does not export an incomplete total as 0", () => {
    expect(exportEstimateCsv(model([]), "design")).toContain('"Suma netto";\r\n');
  });
});
