import {it,expect,vi,afterEach} from "vitest";
import type {InferenceReceipt} from "../lib/tenders/inference-budget";
vi.mock("server-only",()=>({}));
import {configuredInference} from "../lib/tenders/configured-inference";
afterEach(()=>vi.unstubAllGlobals());
const input={task:"intent" as const,model:"test-model",key:"test-key",sourceTexts:["wodociag"],fragments:1,pages:null,body:{generationConfig:{maxOutputTokens:128}},parse:JSON.parse};
it("marks configured provider 429/402 without inventing costs or making another call",async()=>{
 for(const status of [429,402]){
 const f=vi.fn().mockResolvedValue(Response.json({},{status}));vi.stubGlobal("fetch",f);let receipt:InferenceReceipt|undefined;
 expect(await configuredInference({...input,report:r=>receipt=r})).toBeNull();expect(receipt).toMatchObject({status:"failed",reason:"quota",costUsd:null,usage:{input:null,output:null,total:null},calls:1,generationAttempts:1});expect(f).toHaveBeenCalledOnce();
 }
});
it("strict bound, no prompt sent when task budget exhausted",async()=>{
 const f=vi.fn();vi.stubGlobal("fetch",f);let receipt:InferenceReceipt|undefined;
 expect(await configuredInference({...input,sourceTexts:["x".repeat(101)],report:r=>receipt=r})).toBeNull();expect(receipt).toMatchObject({reason:"budget",calls:0,generationAttempts:0});expect(f).not.toHaveBeenCalled();
});
it("valid structured result with reported usage but configured cost remains unknown",async()=>{
 const f=vi.fn().mockResolvedValue(Response.json({usageMetadata:{promptTokenCount:111,candidatesTokenCount:5,totalTokenCount:116},candidates:[{finishReason:"STOP",content:{parts:[{text:'{"concepts":["water"]}'}]}}]}));vi.stubGlobal("fetch",f);let receipt:InferenceReceipt|undefined;
 expect(await configuredInference({...input,report:r=>receipt=r})).toEqual({concepts:["water"]});expect(receipt).toMatchObject({status:"complete",costUsd:null,usage:{input:111,output:5,total:116},outputLimit:128});
});

it("never substitutes a partial AI selection for a deterministic evidence result",async()=>{
 for(const candidate of [{finishReason:"MAX_TOKENS",tokens:5},{finishReason:"STOP",tokens:129},{finishReason:undefined,tokens:5}]){
  const f=vi.fn().mockResolvedValue(Response.json({usageMetadata:{candidatesTokenCount:candidate.tokens},candidates:[{finishReason:candidate.finishReason,content:{parts:[{text:'{"concepts":["water"]}'}]}}]}));
  vi.stubGlobal("fetch",f);let receipt:InferenceReceipt|undefined;const parse=vi.fn(JSON.parse);
  expect(await configuredInference({...input,parse,report:r=>receipt=r})).toBeNull();
  expect(receipt).toMatchObject({status:"partial",reason:"truncated",calls:1});expect(parse).not.toHaveBeenCalled();expect(f).toHaveBeenCalledOnce();
 }
});
it("permits explicitly partial OCR preview without describing it as complete",async()=>{
 const f=vi.fn().mockResolvedValue(Response.json({candidates:[{finishReason:"MAX_TOKENS",content:{parts:[{text:'{"text":"Fragment","unreadable":true}'}]}}]}));
 vi.stubGlobal("fetch",f);let receipt:InferenceReceipt|undefined;
 expect(await configuredInference({...input,task:"ocr",sourceTexts:[],imageBytes:2048,pages:1,report:r=>receipt=r})).toEqual({text:"Fragment",unreadable:true});
 expect(receipt).toMatchObject({status:"partial",reason:"truncated",calls:1});
});
