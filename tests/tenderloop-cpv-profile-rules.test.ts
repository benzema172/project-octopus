import {expect,test} from "vitest";
import {readFile,readdir} from "node:fs/promises";
import {branchPrefix,emptyProfileRules,evaluateProfileScope,parseCpvNodes,parseProfileRules,verifiedProfileCodes} from "../lib/tenders/cpv-profile-rules";
import {parsePersonalProfiles,personalProfileMatches} from "../lib/tenders/personal-profiles";
const rules={...emptyProfileRules,groups:[{label:"Kanalizacja",codes:["4523","4533"]},{label:"Roboty",codes:["45"]}],excludeCpv:["4525"],excludeKeywords:["bez montażu"],cpvMode:"and" as const,keywordMode:"and" as const};
test("official CPV source has all 45 divisions and 9454 unique Polish codes",async()=>{
 const dir=new URL("../public/tender-cpv-v1/",import.meta.url),roots=parseCpvNodes(JSON.parse(await readFile(new URL("divisions.json",dir),"utf8")),null)!;expect(roots).toHaveLength(45);const files=(await readdir(dir)).filter(n=>/^\d{2}\.json$/.test(n));expect(files).toHaveLength(45);
 const all=(await Promise.all(files.map(async f=>parseCpvNodes(JSON.parse(await readFile(new URL(f,dir),"utf8")),f.slice(0,2))!))).flat();expect(all).toHaveLength(9454);expect(new Set(all.map(x=>x[0])).size).toBe(9454);expect(all.find(x=>x[0]==="45000000")?.[1]).toBe("Roboty budowlane");expect(all.find(x=>x[0]==="45231300")?.[1]).toMatch(/wodociągów|rurociągów/iu);expect(branchPrefix("45000000")).toBe("45");expect(branchPrefix("03000000")).toBe("03");expect(branchPrefix("45231300")).toBe("452313");
});
test("groups, aliases, exact code and prefix, malformed or duplicate rules rejected",()=>{
 expect(parseProfileRules(rules)).toEqual(rules);expect(parseProfileRules({...rules,groups:[{label:"a",codes:[]}]})).toBeNull();expect(parseProfileRules({...rules,groups:[{label:"a",codes:["unknown"]}]})).toBeNull();expect(parseProfileRules({...rules,groups:[{label:"Łódź",codes:["45"]},{label:"lodz",codes:["45"]}]})).toBeNull();expect(parseProfileRules({...rules,excludeKeywords:["a","A"]})).toBeNull();expect(parseProfileRules({...rules,excludeCpv:["45'--"]})).toBeNull();
});
test("AND/OR scope and groups, whole phrase exclusions, strict unknown source",()=>{
 const title="Budowa sieci kanalizacji",words=["sieci","kanalizacji"],known=["45231300"];
 expect(evaluateProfileScope(rules,title,true,words,known)).toMatchObject({result:"match",matchedCodes:known});
 expect(evaluateProfileScope(rules,title,true,[...words,"brak"],known).result).toBe("no_match");
 expect(evaluateProfileScope({...rules,scopeMode:"or"},"Modernizacja obiektu",false,[],known).result).toBe("match");
 expect(evaluateProfileScope(rules,title,true,words,["45300000"]).result).toBe("no_match");
 expect(evaluateProfileScope({...rules,cpvMode:"or"},title,true,words,["45300000"]).result).toBe("match");
 expect(evaluateProfileScope(rules,title+" bez montażu",true,words,known).result).toBe("excluded");
 expect(evaluateProfileScope(rules,title,true,words,[...known,"45250000"]).result).toBe("excluded");
 expect(evaluateProfileScope(rules,title,true,words,null).result).toBe("unknown");
 expect(evaluateProfileScope({...rules,scopeMode:"or",excludeCpv:[]},title,true,words,null)).toMatchObject({result:"match",matchedCodes:[],reason:"Tytuł (nie dowód CPV)"});
 expect(evaluateProfileScope({...rules,scopeMode:"or"},title,true,words,null).result).toBe("unknown");
 expect(verifiedProfileCodes(known,"manual",null)).toBeNull();expect(verifiedProfileCodes(known,"bzp","2026-12-24T00:00Z")).toBeNull();expect(verifiedProfileCodes(known,"bzp",null)).toEqual(known);expect(verifiedProfileCodes(known,"ted",undefined)).toBeNull();
});
test("legacy profile still compatible, advanced preview counts unknown and exclusions separately",()=>{
 const id="10000000-0000-4000-8000-000000000001", base={id,name:"A",industries:["sanitary"],keywords:["kanalizacji"]};const p=parsePersonalProfiles([{...base,rules}])!;expect(p[0].rules).toEqual(rules);expect(parsePersonalProfiles([base])).toEqual([base]);
 const row={title:"Budowa sieci kanalizacji",work_location:"Łekno",status:"new",offer_deadline:"2099-01-01T10:00:00Z",location_bucket:"inside",source:"bzp",source_revision_published_at:null,original_cpv_codes:["45231300"]};
 const raw=[{...row,id},{...row,id:id.slice(0,-1)+"2",source_revision_published_at:"2026-12-25T00:00Z"},{...row,id:id.slice(0,-1)+"3",original_cpv_codes:["45231300","45250000"]}];
 expect(personalProfileMatches(p,raw,new Date("2026-12-25T00:00Z")).matches[0]).toMatchObject({matchedCount:1,unknownCount:1,excludedCount:1,matches:[{id,matchedCodes:["45231300"],reason:"Tytuł i CPV"}]});
});
