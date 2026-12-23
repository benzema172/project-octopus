import {expect,test} from "vitest";
import {latestPublication,marketHistory,MARKET_HISTORY_LIMIT} from "../lib/tenders/market-chronology";
const row=(id:string,publishedAt:string|null,created_at="2026-12-24T10:00:00Z")=>({id,detail:{publishedAt},created_at});
test("late old import does not displace latest published, time zones are compared as instants",()=>{
 const old=row("old","2026-12-23T09:00:00Z"),latest=row("latest","2026-12-23T12:00:00+01:00"),same=row("corrected","2026-12-23T11:00:00Z");
 expect(latestPublication([old,same,latest])).toBe(same);
 expect(marketHistory([old,same,latest])).toMatchObject({latest:same,history:[{id:"old",current:false},{id:"corrected",current:true},{id:"latest",current:false}],truncated:false});
});
test("undated latest is not silently overridden, empty and truncated samples remain explicit",()=>{
 const invalid=row("unknown",null),valid=row("known","2026-12-23T11:00:00Z");
 expect(latestPublication([invalid,valid])).toBe(invalid);
 expect(marketHistory([])).toEqual({latest:null,history:[],truncated:false});
 expect(marketHistory(Array.from({length:MARKET_HISTORY_LIMIT+1},(_,i)=>row(String(i),"2026-12-23T11:00:00Z")))).toMatchObject({truncated:true,history:expect.arrayContaining([expect.objectContaining({id:"0",publishedAt:"2026-12-23T11:00:00Z",recordedAt:"2026-12-24T10:00:00Z",current:true})])});
});
