import {expect,it} from "vitest";
import {forecastRows} from "../lib/tenders/plan-forecast-view";
import type {PlanForecast} from "../lib/tenders/plan-forecast";
import initialForecast from "../lib/tenders/plan-forecast-initial.json";
import {readForecastResponse} from "../components/company/tender-forecast-response";
import {currentQueryData} from "../components/company/tender-paged-index";
const initial=initialForecast as PlanForecast;
const result={rows:forecastRows([initial],[],[]),initial:true,latest:{checkedAt:initial.checkedAt,plans:initial.plans.map(p=>({ref:p.ref,publisher:p.publisher,warnings:p.warnings,count:p.records.length})),unavailable:initial.unavailable,deferred:initial.deferred},historyRuns:0};
it("accepts actual initial published-plan fixture; rejects missing, malformed and unsafe rows",()=>{
 expect(readForecastResponse(result).rows.length).toBeGreaterThan(0);
 expect(()=>readForecastResponse({...result,rows:null})).toThrow();
 expect(()=>readForecastResponse({...result,rows:[{...result.rows[0],industries:null}]})).toThrow();
 expect(()=>readForecastResponse({...result,rows:[{...result.rows[0],source:"javascript:alert(1)"}]})).toThrow();
 expect(()=>readForecastResponse({...result,rows:[{...result.rows[0],location:{name:"x",lat:999,lon:2,accuracy:3}}]})).toThrow();
 expect(()=>readForecastResponse({...result,latest:{...result.latest,plans:null}})).toThrow();
});
it("map layer data is not displayed on a changed refresh generation or workspace",()=>{
 const data={workspaceId:"A",key:"A:1:0",data:result.rows};
 expect(currentQueryData(data,"A","A:1:0",false)).toEqual(result.rows);
 expect(currentQueryData(data,"A","A:2:0",false)).toBeUndefined();
 expect(currentQueryData(data,"A","A:1:1",false)).toBeUndefined();
 expect(currentQueryData(data,"B","A:1:0",false)).toBeUndefined();
});
