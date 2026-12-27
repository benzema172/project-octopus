import {describe,expect,it} from "vitest";
import {summarizeScanActivity,readScanActivity,SCAN_CLAIM_FRESH_MS,SCAN_ACTIVE_POLL_MS,SCAN_IDLE_POLL_MS} from "../lib/tenders/scan-activity";
const now=Date.parse("2026-12-27T18:45:00Z");
const at=(ms:number)=>new Date(now-ms).toISOString();
const run={run_key:"daily:2026-12-27",status:"running",created_at:at(60_000),finished_at:null};
const previous={run_key:"manual:1",status:"partial",created_at:at(240_000),finished_at:at(200_000)};
describe("scan activity uses only actual bounded claims",()=>{
 it("recognizes started run without pretending progress or completion",()=>{const r=summarizeScanActivity([previous,run],now);expect(r).toEqual({checkedAt:at(0),mode:"dzienny",state:"running",startedAt:run.created_at,last:{status:"partial",mode:"ręczny",at:previous.finished_at}});expect(r).not.toHaveProperty("percent");expect(readScanActivity(r)).toEqual(r);});
 it("at the lease boundary is active, then is unfinished not error",()=>{expect(summarizeScanActivity([{...run,created_at:at(SCAN_CLAIM_FRESH_MS)}],now).state).toBe("running");const result=summarizeScanActivity([{...run,created_at:at(SCAN_CLAIM_FRESH_MS+1)},previous],now);expect(result.state).toBe("unconfirmed");const stale=summarizeScanActivity([{...run,created_at:at(190_000)},previous],now);expect(stale.state).toBe("unconfirmed");expect(stale.last?.status).toBe("partial");});
 it("does not animate a confirmed completion or old orphan before a newer completion",()=>{const r=summarizeScanActivity([{...run,created_at:at(500_000)},previous],now);expect(r.state).toBe("idle");expect(r.last?.status).toBe("partial");});
 it("shows a recent parallel start even when a newer run finished",()=>{const r=summarizeScanActivity([run,{...previous,created_at:at(40_000),finished_at:at(20_000)}],now);expect(r.state).toBe("running");expect(r.last?.at).toBe(at(20_000));});
 it("never regards running with a finish timestamp or malformed completed row as confirmed",()=>{expect(summarizeScanActivity([{...run,finished_at:at(20_000)}],now)).toMatchObject({state:"unconfirmed",last:null});expect(summarizeScanActivity([{...previous,finished_at:null}],now)).toMatchObject({state:"unconfirmed",last:null});expect(summarizeScanActivity([],now)).toMatchObject({state:"idle",last:null});});
 it("rejects malformed or fabricated response states",()=>{expect(readScanActivity({state:"running",checkedAt:at(0),mode:"x",startedAt:null,last:null})).toBeNull();expect(readScanActivity({state:"complete",checkedAt:at(0),last:null})).toBeNull();expect(readScanActivity({state:"idle",checkedAt:"wrong",last:null})).toBeNull();expect(readScanActivity({state:"idle",checkedAt:at(0),last:{status:"ok",mode:"x",at:"invalid"}})).toBeNull();expect(SCAN_IDLE_POLL_MS).toBeGreaterThan(SCAN_ACTIVE_POLL_MS);});
});
