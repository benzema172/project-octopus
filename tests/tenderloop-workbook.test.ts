import { describe, expect, it } from "vitest";
import { read } from "xlsx";
import { exportEstimateWorkbook } from "../lib/tenders/estimate-workbook";
import { calculateEstimates, type EstimateInput } from "../lib/tenders/estimates";

const fixture: EstimateInput = {
  labor_rate: 30, overhead: 10, profit: 5, revision: 3,
  rows: [
    { id: "D-01", label: "=1+1", reference: "=SUM(1,2)", note: "@polecenie", unit: "m3", quantity: 2,
      source: "boq", applies_to: ["boq"], full_scope_note:"Zastąpiono zakresem P-01", material: 3, labor_hours: 0.5, equipment: 5, transport: 6, disposal: 7, other: 8 },
    { id: "P-01", label: "Rurociąg", unit: "m", quantity: 10, source: "design",
      applies_to: ["design", "full"], material: 3, labor_hours: 0.5, equipment: 0, transport: 0, disposal: 0, other: 0 },
    { id: "U-01", label: "Odwodnienie", unit: "doba", quantity: 1, source: "added",
      applies_to: ["full"], material: 0, labor_hours: 1, equipment: 65, transport: 0, disposal: 0, other: 0 },
  ],
};

describe("TenderLoop XLSX export", () => {
  it("round-trips variants, amounts, origins and internal links", () => {
    const workbook = read(exportEstimateWorkbook(fixture), { type: "array", cellFormula: true, cellStyles: true, cellNF: true });
    const expected = calculateEstimates(fixture);
    expect(workbook.SheetNames).toEqual(["Podsumowanie", "Przedmiar", "Projekt", "Pełny zakres", "Legenda", "Braki i zakres"]);
    expect(workbook.Sheets.Podsumowanie.G7.v).toBe(expected.variants.boq.total);
    expect(workbook.Sheets.Podsumowanie.G8.v).toBe(expected.variants.design.total);
    expect(workbook.Sheets.Podsumowanie.G9.v).toBe(expected.variants.full.total);
    expect(workbook.Sheets.Podsumowanie.E7.f).toContain("ROUND(D7*$D$4/100,2)");
    expect(workbook.Sheets.Podsumowanie.F7.f).toContain("ROUND((D7+E7)*$F$4/100,2)");
    expect(workbook.Sheets.Podsumowanie.G7.f).toContain("ROUND(D7+E7+F7,2)");
    expect(workbook.Sheets.Przedmiar.B10.f).toContain("'Podsumowanie'!G7");
    expect(workbook.Sheets.Podsumowanie.A7.l.Target).toBe("#'Przedmiar'!A1");
    const boq = workbook.Sheets.Przedmiar;
    expect(boq.A2.l.Target).toBe("#'Podsumowanie'!A1");
    expect(boq.B4).toMatchObject({ t: "s", v: "=1+1" });
    expect(boq.B4.f).toBeUndefined();
    expect(boq.C4).toMatchObject({ t: "s", v: "=SUM(1,2)" });
    expect(boq.O4).toMatchObject({ t: "s", v: "@polecenie" });
    expect(boq.F4.v).toBe("Przedmiar");
    expect(boq.F4.s.fgColor.rgb).toBe("DDF3E4");
    expect(boq.N4.s.fgColor.rgb).toBe("DDF3E4");
    expect(boq.N4.z).toBe("#,##0.00");
    const full = workbook.Sheets["Pełny zakres"];
    expect(full.F4.s.fgColor.rgb).toBe("DCEBFA");
    expect(full.F5.s.fgColor.rgb).toBe("FCE7C8");
    expect(full.N5.s.fgColor.rgb).toBe("FCE7C8");
    expect(workbook.Sheets.Legenda.A6.s.fgColor.rgb).toBe("FCE7C8");
    expect(boq.J4.v).toBe(6);
    expect(boq.K4.v).toBe(7);
    expect(workbook.Sheets["Pełny zakres"].F5.v).toBe("Uzupełnienie");
    expect(workbook.Sheets["Pełny zakres"].B5.v).toBe("Odwodnienie");
  });

  it("shows imported unpriced scope, never a zero price or final total", () => {
    const pending = {...fixture.rows[2], pricing_state:"pending", document_revision:"R2", price_reference:"Zapytanie w toku"};
    const wb = read(exportEstimateWorkbook({...fixture,rows:[...fixture.rows.slice(0,2),pending]}),{type:"array"});
    const full = wb.Sheets["Pełny zakres"];
    expect(full.B5.v).toBe("Odwodnienie");
    expect(full.N5).toBeUndefined();
    expect(full.P5.v).toBe("Brak potwierdzonej ceny");
    expect(full.Q5.v).toBe("R2");
    expect(full.R5.v).toBe("Zapytanie w toku");
    expect(wb.Sheets.Podsumowanie.G9).toBeUndefined();
  });

  it("keeps unavailable totals blank and retains the validation issue", () => {
    const input = { ...fixture, rows: fixture.rows.slice(1) };
    const workbook = read(exportEstimateWorkbook(input), { type: "array" });
    const summary = workbook.Sheets.Podsumowanie;
    expect(summary.B7.v).toBe("Niekompletny");
    expect(summary.C7.v).toBe(0);
    expect(summary.G7).toBeUndefined();
    expect(Object.values(workbook.Sheets.Przedmiar).some((cell) => cell?.v === "Wariant nie ma poprawnych pozycji do rozliczenia.")).toBe(true);
  });

  it("keeps an unpriced excavation visible in the scope review without assuming costs or requirements", () => {
    const excavation = { ...fixture.rows[2], id: "W-01", label: "Wykop liniowy", material: null };
    const workbook = read(exportEstimateWorkbook({ ...fixture, rows: [...fixture.rows.filter((r) => r.id !== "U-01"), excavation] }), { type: "array" });
    const review = workbook.Sheets["Braki i zakres"];
    const display = Object.values(review).map((cell) => cell?.v);
    expect(workbook.Sheets.Podsumowanie.B5.l.Target).toBe("#'Braki i zakres'!A1");
    expect(review.B2.l.Target).toBe("#'Pełny zakres'!A1");
    expect(review.A5.v).toBe("Brak stawki lub kosztu");
    expect(review.C5.v).toBe("W-01");
    expect(display).toContain("Odwodnienie tymczasowe");
    expect(display).toContain("Nie znaleziono w danych");
    expect(workbook.Sheets.Podsumowanie.G9).toBeUndefined();
  });
});
