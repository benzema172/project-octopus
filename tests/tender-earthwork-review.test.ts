import { expect,it } from "vitest";
import { reviewEarthworks } from "../lib/tenders/earthwork-review";
import type { EstimateRow } from "../lib/tenders/estimates";
const row=(label:string,change:Partial<EstimateRow>={}):EstimateRow=>({id:label,label,unit:"m³",quantity:1,source:"boq",applies_to:["boq","full"],material:0,labor_hours:0,equipment:0,transport:0,disposal:0,other:0,...change});
it("does not trigger in a non-earthwork quote or only outside the full variant",()=>{
  expect(reviewEarthworks([row("Oprawa"),row("Wykopy",{applies_to:["boq"]})])).toEqual([]);
});
it("checks earthwork costs without inventing scope or prices",()=>{
  const input=[row("Wąskoprzestrzenne wykopy",{transport:10}),row("Pompowanie wody"),row("Opłata składowiskowa",{applies_to:["design"]})];
  const before=JSON.stringify(input);const review=reviewEarthworks(input);
  expect(review.find(x=>x.key==="transport")?.covered).toBe(true);
  expect(review.find(x=>x.key==="drainage")?.covered).toBe(true);
  expect(review.find(x=>x.key==="disposal")?.covered).toBe(false);
  expect(JSON.stringify(input)).toBe(before);
});
it("accepts a documented reuse clue, not a mandatory disposal cost",()=>{
  const review=reviewEarthworks([row("Wykop",{note:"Bilans mas ziemnych: wykorzystanie urobku"})]);
  expect(review.find(x=>x.key==="disposal")?.covered).toBe(true);
});
