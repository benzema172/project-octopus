import { expect,it } from "vitest";
import { parseScopeCsv,scopeTemplateHeader } from "../lib/tenders/scope-import";
it("preserves Polish quantities and quoted semicolons without adding any prices",()=>{
  expect(parseScopeCsv("\uFEFF"+scopeTemplateHeader+'\r\n"Rura; przyłącze";m;2,4500;"Projekt ""A"""').rows).toEqual([{label:"Rura; przyłącze",unit:"m",quantity:2.45,reference:'Projekt "A"'}]);
});
it("fails atomically on duplicates and missing quantities",()=>{
  const text=scopeTemplateHeader+"\nRoboty;m;1;P1\n roboty;m;2;p1\nKabel;m;;P2";
  expect(parseScopeCsv(text)).toMatchObject({rows:[],errors:[expect.stringContaining("powtórzono"),expect.stringContaining("dodatnia")]});
});
it("requires a declared schema and rejects broken quoting",()=>{
  expect(parseScopeCsv("a;b;c;d\nX;m;3;rysunek").errors).toHaveLength(1);
  expect(parseScopeCsv(scopeTemplateHeader+'\n"Rura;m;1;R1').errors).toHaveLength(1);
});
