import {expect,test} from "vitest";
import {archiveMatches,parseArchiveFile,readArchiveBatch} from "../lib/tenders/rate-archive";
const s={caseTitle:"Próbka",reference:"ZP.TEST",estimateDate:"2026-12-01",sourceFile:"test.xlsx",sourceSha256:"a".repeat(64),sourceSheet:"FULL",priceBasis:"materials_labor_only_specialist"};
const r={...s,sourceRow:7,positionId:"P1",label:"Ułożenie kostki brukowej 8 cm",unit:"m2",quantity:20,unitPriceNet:215,linePriceNet:4300,material:100,laborHours:1,laborRate:30,specialistHours:1,specialistRate:85,equipment:null,transport:null,disposal:null,other:null,sourceReference:"poz. P1",notes:"M+R",status:"historical_estimate_not_offer"};
const file={schema:"tenderloop-historical-estimates-v1",sources:[{...s,accepted:1}],rows:[r]};
const now=new Date("2026-12-25T10:00:00Z");
test("historical archival M+R and specialists retained apart from full direct price",()=>{
 const b=parseArchiveFile(file,now)!;expect(b).toHaveLength(1);expect(readArchiveBatch(b[0])).toEqual(b[0]);
 const result=archiveMatches(b,"Układanie kostki brukowej 8 cm","m²",null,new Set());
 expect(result.matches[0]).toMatchObject({direct:215,priceBasis:"materials_labor_only_specialist",material:100,equipment:null,transport:null,disposal:null,other:null,specialistHours:1,specialistRate:85,origin:"archive",revision:null});
 expect(result.matches[0].source).toContain("wiersz 7");
 expect(archiveMatches(b,r.label,r.unit,"ZP.TEST",new Set()).matches).toEqual([]);
 expect(archiveMatches(b,r.label,r.unit,null,new Set(["ZP.TEST"])).matches).toEqual([]);
});
test("reject non-reconciled, ambiguous duplicate, unknown presented as zero, false offer and tampered manifest",()=>{
 for(const patch of [{unitPriceNet:200},{linePriceNet:4000},{equipment:0},{specialistRate:null},{status:"actual_offer"},{sourceSha256:"b".repeat(64)},{sourceFile:"other.xlsx"}])expect(parseArchiveFile({...file,rows:[{...r,...patch}]},now)).toBeNull();
 expect(parseArchiveFile({...file,sources:[{...s,accepted:2}],rows:[r,r]},now)).toBeNull();
 expect(parseArchiveFile({...file,sources:[{...s,accepted:2}]},now)).toBeNull();
});
test("full line archive requires explicit components, no fabricated transport",()=>{
 const source={...s,priceBasis:"direct_components"};
 const row={...r,...source,specialistHours:null,specialistRate:null,equipment:10,transport:5,disposal:2,other:3,unitPriceNet:150,linePriceNet:3000};
 const b=parseArchiveFile({...file,sources:[{...source,accepted:1}],rows:[row]},now)!;expect(b[0].rows[0].unitPriceNet).toBe(150);
 expect(parseArchiveFile({...file,sources:[{...source,accepted:1}],rows:[{...row,transport:null}]},now)).toBeNull();
});
