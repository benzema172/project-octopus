import {describe,it,expect} from "vitest";
import {compareHistoricalRate} from "../lib/tenders/history-rate-comparison";
import type {RatePreview} from "../lib/tenders/rate-preview";
import type {ArchivedRateMatch} from "../lib/tenders/rate-archive";
const row:RatePreview={material:50,labor_hours:2,equipment:10,transport:4,disposal:1,other:0,tenderId:"t",rowId:"r",revision:1,savedAt:"2026-01-01T10:00:00Z",source:"Kalkulacja",label:"Montaż kostki",unit:"m2",previousLaborRate:25,similarity:{kind:"exact",score:100,shared:[]},quantity:10,direct:115,origin:"boq",variants:["full"]};
describe("historical rate comparison",()=>{
 it("changes ordinary labour only and compares exact complete basis, not market",()=>{
 const r=compareHistoricalRate(row,30,130,new Date("2026-01-11T10:00:00Z"));
 expect(r).toMatchObject({historical:115,adjusted:125,wageDelta:10,currentDelta:5,ageDays:10,completeBasis:true,exact:true});
 });
 it("withholds full delta on similar description or archived M+R",()=>{
 const similar={...row,similarity:{kind:"similar" as const,score:90,shared:[]}};
 expect(compareHistoricalRate(similar,30,130)?.currentDelta).toBeNull();
 const archive={...row,origin:"archive",revision:null,tenderTitle:"Archiwum",documentReference:"Poz.1",priceBasis:"materials_labor_only_specialist",specialistHours:1,specialistRate:40,equipment:null,transport:null,disposal:null,other:null,notes:"",direct:140} as ArchivedRateMatch;
 expect(compareHistoricalRate(archive,30,180)).toMatchObject({adjusted:150,wageDelta:10,currentDelta:null,completeBasis:false});
 });
 it("handles unknown and impossible current values without misleading output",()=>{
 expect(compareHistoricalRate(row,null,null)).toMatchObject({adjusted:null,currentDelta:null});
 expect(compareHistoricalRate({...row,direct:NaN},30,120)).toBeNull();
 expect(compareHistoricalRate({...row,direct:1},0,120)?.adjusted).toBeNull();
 expect(compareHistoricalRate(row,30,null)?.currentDelta).toBeNull();
 });
});
