import {describe,it,expect} from "vitest";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import TenderCompare from "../components/company/TenderCompare";
const profile={center_lat:52.808,center_lon:17.199,radius_km:40};
const now=Date.parse("2026-12-23T08:00:00Z");
const base={id:"a",title:"A",status:"formal" as const,latitude:52.81,longitude:17.2,location_accuracy_km:0.1,source:"bzp",source_url:"https://example.com/a",wadium:15000};
const price={...base,id:"b",title:"B",value_pln:750000,value_kind:"official_estimate" as const,value_basis:"net" as const,value_source_url:"https://example.com/value",value_evidence:"synthetic",value_recorded_at:"2026-12-01T00:00:00Z"};
const render=(rows:Parameters<typeof TenderCompare>[0]["rows"])=>renderToStaticMarkup(createElement(TenderCompare,{rows,profile,now,onOpen:()=>{},onReset:()=>{}}));
describe("compare recorded work opportunities",()=>{
 it("shows a verified net amount and separate wadium without imputing another amount",()=>{const html=render([base,price]);expect(html).toContain("750");expect(html).toContain("netto");expect(html).toContain("Nie ustalono");expect(html).toContain("Źródło wartości");expect(html).toContain("Wadium");expect(html).not.toContain("~$");});
 it("shows no value without evidence even with nonzero wadium",()=>{const html=render([base,{...base,id:"c",title:"C",value_pln:500000}]);expect(html).not.toContain("500 000");expect(html).not.toContain("Źródło wartości");});
 it("does not render a comparison with zero or one candidate",()=>{expect(render([])).toBe("");expect(render([base])).toContain("Wybierz kolejne postępowanie");expect(render([base])).not.toContain("<table");});
 it("rejects unsafe source links",()=>{const html=render([base,{...price,source_url:"javascript:alert(1)",value_source_url:"https://user:pass@example.com/secret"}]);expect(html).not.toContain("javascript:");expect(html).not.toContain("user:pass");expect(html).not.toContain("Źródło wartości");});
});
