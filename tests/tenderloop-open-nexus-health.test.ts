import {expect,it} from "vitest";
import {nexusCoverageSummary,nexusHourPresentation,type NexusHour} from "../components/company/tender-open-nexus-health";
const hour:NexusHour={windowStart:"2026-12-24T05:00:00Z",windowEnd:"2026-12-24T06:00:00Z",state:"partial",freshness:"stale",sourceModifiedAt:"2026-12-24T04:59:05Z",rowCount:0,acceptedCount:0};
it("stale CSV is never a successful partial result or confirmed zero",()=>{
 expect(nexusHourPresentation(hour)).toEqual({status:"Nieaktualny plik źródła",tone:"warning",accepted:"Nie ustalono",lag:61});
 expect(nexusCoverageSummary([hour],12)).toEqual({full:0,partial:0,stale:1,unverified:12});
});
it("only verified successful or partial captures expose accepted counts",()=>{
 const confirmed={...hour,freshness:"verified",state:"ok",sourceModifiedAt:"2026-12-24T05:59:05Z"};
 expect(nexusHourPresentation(confirmed).accepted).toBe("0 / 0");
 expect(nexusHourPresentation({...confirmed,state:"error"}).accepted).toBe("Nie ustalono");
 expect(nexusHourPresentation({...confirmed,freshness:"unknown"}).accepted).toBe("Nie ustalono");
 expect(nexusCoverageSummary([confirmed,{...confirmed,state:"partial",rowCount:4,acceptedCount:3},hour],12)).toEqual({full:1,partial:1,stale:1,unverified:10});
});
