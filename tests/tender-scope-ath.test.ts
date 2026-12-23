import {expect,it} from "vitest";
import {parseScopeAth} from "../lib/tenders/scope-ath";
const sample=(version:string,ob:string,unit="m\t040",extra="")=>Buffer.from("[KOSZTORYS ATHENASOFT]\r\nwf="+version+"\r\n[STRONA TYT]\r\nna=Test\r\n[ELEMENT 1]\r\nna=Sanitarne\r\n[POZYCJA]\r\nnu=1\r\nna=Rura żółta\r\njm="+unit+"\r\nob="+ob+"\r\ncj=1000000\r\n"+extra+"[PRZEDMIAR]\r\nwo=8\t1\t1+7\r\n[RMS 1]\r\nna=Inny materiał\r\n");
it("imports explicit wf=1 and wf=4 scalar quantities and verified identical tuple values, not prices or calculation lines",()=>{
 for(const [wf,ob] of [["1","8.25"],["4","8,25"],["4","8,25\t8.25\t1"]])expect(parseScopeAth(sample(wf,ob),"Test.ath").rows).toEqual([{label:"Rura żółta",unit:"m",quantity:8.25,reference:"Test.ath / ATH poz. 1 (kolejność 1)"}]);
});
it("reads cp1250 Polish labels without transliteration",()=>{
 const bytes=Buffer.concat([Buffer.from("[KOSZTORYS ATHENASOFT]\nwf=4\n[POZYCJA]\nna="),Buffer.from([0xbf,0xf3,0xb3,0xe6]),Buffer.from("\njm=m\t040\nob=1\n")]);
 expect(parseScopeAth(bytes,"a.ath").rows[0].label).toBe("żółć");
});
it("rejects ambiguous quantities and unsupported formats without partial import",()=>{
 for(const f of [sample("8","8"),sample("4","8\t9\t1"),sample("4","8\t8\t2"),sample("4","1+7"),sample("4","0"),sample("4","8","m"),sample("4","8","m\t040","ob=9\n"),sample("4","8","m\t040","[POZYCJA 2]\n"),Buffer.from("PK\0")])expect(()=>parseScopeAth(f,"a.ath")).toThrow("ATH:");
});
it("roundtrips explicit stored amount and preserves source ordinal, not invented catalog number",()=>{
 const base=sample("4","8");
 const bytes=Buffer.concat([base,Buffer.from("[POZYCJA]\nna=Rura druga\njm=m2\t050\nob=2.5\n")]);
 const r=parseScopeAth(bytes,"r.ath");
 expect(r.rows).toHaveLength(2); expect(r.rows[1]).toEqual({label:"Rura druga",unit:"m2",quantity:2.5,reference:"r.ath / ATH poz. 2 (kolejność 2)"});
});
