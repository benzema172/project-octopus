import {expect,test} from "vitest";
import {sourceHealth} from "../components/company/tender-source-health";
test("provider state is per-source and never inferred from an unrelated overall scan",()=>{
 const runs=[{created_at:"2026-12-23T01:00:00Z",finished_at:"2026-12-23T01:01:00Z",summary:{mode:"regional",province:"PL30",window:"d15-22",sources:[{source:"bzp",status:"partial",count:41}]}},{created_at:"2026-12-22T19:00:00Z",finished_at:"2026-12-22T19:00:30Z",summary:{mode:"daily",sources:[{source:"bzp",status:"ok",count:100},{source:"ted",status:"ok",count:90}]}},{created_at:"2026-12-23T02:00:00Z",status:"error",summary:{}}];
 expect(sourceHealth("bzp",["bzp","ted"],runs)).toMatchObject({configured:true,latest:{status:"partial",count:41,scope:"Siedziba zamawiającego: wielkopolskie · 15–22 dni temu (z nakładką)"},lastSuccessfulAt:"2026-12-22T19:00:30Z"});
 expect(sourceHealth("ted",["bzp","ted"],runs)).toMatchObject({configured:true,latest:{status:"ok",count:90,mode:"daily"}});
 expect(sourceHealth("open_nexus",["bzp"],runs)).toEqual({source:"open_nexus",configured:false,latest:null,latestDaily:null,lastSuccessfulAt:null,lastSuccessfulScope:null});
});
test("regional success does not hide a partial daily read and scope is from recorded source prefilter",()=>{
 const localScope={label:"Wągrowiec",radius:60,provinces:["PL30","PL04","PL32"],nuts:["PL411","PL617","PL427"],countyCodes:["3028"]};
 const runs=[{created_at:"2026-12-24T08:00:00Z",summary:{mode:"regional",province:"PL30",window:"recent",sources:[{source:"bzp",status:"ok",count:2}]}},{created_at:"2026-12-23T19:00:00Z",summary:{mode:"daily",scanProfile:{localScope},sources:[{source:"bzp",status:"partial",count:3,message:"sprzeczne kopie ogłoszeń (2); pominięto niepewne dane"},{source:"ted",status:"partial",count:200,message:"HTTP 429: limit TED; brak bezpiecznego ponowienia"}]}}];
 const b=sourceHealth("bzp",["bzp","ted"],runs),t=sourceHealth("ted",["bzp","ted"],runs);
 expect(b.latest?.mode).toBe("regional");expect(b.latestDaily?.status).toBe("partial");expect(b.latestDaily?.scope).toBe("Wągrowiec · prefiltr dla 60 km · województwa siedziby zamawiającego: wielkopolskie, kujawsko-pomorskie, zachodniopomorskie");
 expect(b.latestDaily?.diagnostics).toEqual(["Sprzeczne kopie ogłoszeń (2); pominięto niepewne dane."]);expect(b.lastSuccessfulScope).toContain("Siedziba zamawiającego");
 expect(t.latest?.scope).toBe("Wągrowiec · prefiltr dla 60 km · regiony miejsca wykonania (NUTS): PL411, PL617, PL427");expect(t.latest?.diagnostics[0]).toContain("HTTP 429");expect(t.lastSuccessfulAt).toBeNull();
});
test("unsafe free text, invalid scopes/counts and duplicated source reports are never shown as evidence",()=>{
 const runs=[{created_at:"2026-12-24T08:00:00Z",summary:{mode:"daily",scanProfile:{localScope:{label:"Wągrowiec",radius:150,provinces:["PRIVATE_TOKEN"],nuts:["<script>"]}},sources:[{source:"bzp",status:"error",count:1.5,message:"https://example.test?token=SECRET"},{source:"ted",status:"ok",count:50},{source:"ted",status:"partial",count:1}]}}];
 const b=sourceHealth("bzp",["bzp","ted"],runs),t=sourceHealth("ted",["bzp","ted"],runs);expect(b.latest).toMatchObject({scope:null,count:null,diagnostics:["Zapisano nieokreślony błąd źródła; odczyt wymaga sprawdzenia."]});expect(JSON.stringify(b)).not.toContain("SECRET");expect(t.latest).toMatchObject({status:"unknown",count:null});expect(t.lastSuccessfulAt).toBeNull();
});
