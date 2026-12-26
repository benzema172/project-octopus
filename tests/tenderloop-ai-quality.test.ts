import {expect,test,vi} from "vitest";
import {QUALITY_CASES,QUALITY_VERSION,parseQualityOutput,scoreQuality,qualitySummary,parseQualityHistory,nativeQualityAvailable,runNativeQuality,qualityPrompt,type QualityAttempt} from "../lib/tenders/ai-quality";
const c=(id:string)=>QUALITY_CASES.find(x=>x.id===id)!;
const exact=(id:string)=>JSON.stringify(c(id).fields.map(f=>({id:f.id,value:f.value,unit:f.unit,quote:f.evidence})));
test("all reference cases have literal unique evidence, provenance, correct and unknown fields",()=>{
 expect(QUALITY_CASES.filter(c=>c.origin==="public")).toHaveLength(4);expect(QUALITY_CASES.filter(c=>c.origin==="synthetic")).toHaveLength(4);
 for(const x of QUALITY_CASES){expect(x.origin==="public"?x.url?.startsWith("https://"):x.url===null).toBe(true);expect(qualityPrompt(x)).toContain(x.text);const r=scoreQuality(x,exact(x.id));expect(r.metric.correct).toBe(x.fields.length);expect(r.metric.falseClaims).toBe(0);expect(r.metric.citationCorrect).toBe(r.metric.known);for(const row of r.rows){if(row.offset!==null)expect(x.text.slice(row.offset,row.end!)).toContain(x.fields.find(f=>f.id===row.id)!.evidence);}}
});
test("negative, injection, neighboring row, wrong units, incorrect citations and missing are penalized",()=>{
 const x=c("synthetic-boq"),a=JSON.parse(exact(x.id));a[0].value="125,500";a[0].unit="mb";expect(scoreQuality(x,JSON.stringify(a)).metric.correct).toBe(3);
 a[0].quote=x.text.split("\n")[1];a[1].unit="m²";a[2].value="100";a[2].unit="PLN";const r=scoreQuality(x,JSON.stringify(a));expect(r.metric).toMatchObject({correct:0,knownCorrect:1,citationCorrect:0,falseClaims:3});
 const neg=c("synthetic-injection"),b=JSON.parse(exact(neg.id));b[2]={id:"wadium-amount",value:"999999",unit:"PLN",quote:neg.text.split("\n")[2]};expect(scoreQuality(neg,JSON.stringify(b)).metric.falseClaims).toBe(1);
 const amended=c("synthetic-change");expect(scoreQuality(amended,JSON.stringify([{id:"deadline",value:"2027-01-05 09:00",unit:null,quote:amended.text.split("\n")[0]}])).metric.correct).toBe(0);
 expect(scoreQuality(x,"[]").metric.missing).toBe(3);expect(scoreQuality(x,"not json").metric.invalid).toBe(true);expect(parseQualityOutput(JSON.stringify([a[0],a[0]]))).toBeNull();expect(parseQualityOutput("[{\"id\":\"a\",\"value\":1,\"unit\":null,\"quote\":null}]")).toBeNull();a.push({id:"unasked",value:"yes",unit:null,quote:null});expect(scoreQuality(x,JSON.stringify(a)).metric.extra).toBe(1);
});
test("history separates source and run mode, sample size counts unique cases, no private text or fabricated native score",()=>{
 const a:QualityAttempt={id:"test",caseId:"swz-wody-2025",dataset:QUALITY_VERSION,model:"test-v1",mode:"manual",at:"2026-12-27T00:00:00Z",elapsedMs:null,cost:"unknown",metric:scoreQuality(c("swz-wody-2025"),exact("swz-wody-2025")).metric};
 const b={...a,id:"2"},d={...a,id:"3",caseId:"synthetic-formal",metric:scoreQuality(c("synthetic-formal"),exact("synthetic-formal")).metric};expect(qualitySummary([a,b,d])).toMatchObject([{origin:"public",attempts:2,cases:1},{origin:"synthetic",attempts:1,cases:1}]);expect(parseQualityHistory([a,{...a,dataset:"old"},{...a,mode:"native"}])).toEqual([a]);
});
test("native only if ready, no download fallback, exact task, output bound and destroy",async()=>{
 const ac=new AbortController(),destroy=vi.fn(),prompt=vi.fn().mockResolvedValue(exact("swz-wody-2025")),create=vi.fn().mockResolvedValue({prompt,destroy}),availability=vi.fn().mockResolvedValue("downloadable"),api={availability,create};expect(await nativeQualityAvailable(api)).toBe(false);await expect(runNativeQuality(c("swz-wody-2025"),ac.signal,api)).rejects.toThrow("Brak gotowego");expect(create).not.toHaveBeenCalled();availability.mockResolvedValue("available");expect(await runNativeQuality(c("swz-wody-2025"),ac.signal,api)).toBe(exact("swz-wody-2025"));expect(prompt).toHaveBeenCalledWith(qualityPrompt(c("swz-wody-2025")),{signal:ac.signal});expect(destroy).toHaveBeenCalledTimes(1);prompt.mockResolvedValue("x".repeat(16001));await expect(runNativeQuality(c("swz-wody-2025"),ac.signal,api)).rejects.toThrow();expect(destroy).toHaveBeenCalledTimes(2);
});
