import {expect,test} from "vitest";
import {sourceHealth} from "../components/company/tender-source-health";
test("provider state is per-source and never inferred from an unrelated overall scan",()=>{
 const runs=[{created_at:"2026-12-23T01:00:00Z",finished_at:"2026-12-23T01:01:00Z",summary:{mode:"regional",province:"PL30",window:"d15-22",sources:[{source:"bzp",status:"partial",count:41}]}},{created_at:"2026-12-22T19:00:00Z",finished_at:"2026-12-22T19:00:30Z",summary:{mode:"daily",sources:[{source:"bzp",status:"ok",count:100},{source:"ted",status:"ok",count:90}]}},{created_at:"2026-12-23T02:00:00Z",status:"error",summary:{}}];
 expect(sourceHealth("bzp",["bzp","ted"],runs)).toMatchObject({configured:true,latest:{status:"partial",count:41,scope:"PL30 · d15-22"},lastSuccessfulAt:"2026-12-22T19:00:30Z"});
 expect(sourceHealth("ted",["bzp","ted"],runs)).toMatchObject({configured:true,latest:{status:"ok",count:90,mode:"daily"}});
 expect(sourceHealth("open_nexus",["bzp"],runs)).toEqual({source:"open_nexus",configured:false,latest:null,lastSuccessfulAt:null});
});
