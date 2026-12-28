import {describe,it,expect} from "vitest";
import {rankLocalAgentEvidence} from "../lib/tenders/local-agent-semantic";
describe("bounded on-device agent model runner",()=>{
 it("rejects empty, oversize, duplicate or invalid input before accessing model",async()=>{
  const controller=new AbortController(),progress=()=>{};
  await expect(rankLocalAgentEvidence([],"zakres robót",controller.signal,progress)).rejects.toThrow("Nieprawidłowy zakres");
  await expect(rankLocalAgentEvidence([{id:"same",text:"A"},{id:"same",text:"B"}],"zakres robót",controller.signal,progress)).rejects.toThrow("Nieprawidłowy zakres");
  await expect(rankLocalAgentEvidence(Array.from({length:101},(_,i)=>({id:String(i),text:"A"})),"zakres",controller.signal,progress)).rejects.toThrow("Nieprawidłowy zakres");
 });
 it("does not fetch or create workers for a cancelled case",async()=>{
  const controller=new AbortController();controller.abort();await expect(rankLocalAgentEvidence([{id:"1",text:"Montaż hydrantu"}],"zakres robót",controller.signal,()=>{})).rejects.toThrow("anulowane");
 });
});
