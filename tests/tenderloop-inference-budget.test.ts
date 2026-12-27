import {describe,it,expect,vi} from "vitest";
import {checkInput,inferenceGuard,inferencePreset,inputSize,providerUsage} from "../lib/tenders/inference-budget";
import {freeAiRequest,parseFreeAiInput} from "../lib/tenders/free-ai";
describe("Tender inference budgets",()=>{
 it("strict presets, measured UTF-8 bytes and explicit conservative estimate",()=>{
  expect(inferencePreset(undefined)).toBe("standard");expect(()=>inferencePreset({output:99999})).toThrow();
  expect(inputSize("ą😀")).toEqual({inputChars:3,inputBytes:6,estimatedInputTokens:6});
  expect(()=>checkInput("x".repeat(2001),"short")).toThrow();
  const b={publicOnly:true,model:"a/b:free",task:"summary",fragment:"Przebudowa ulicy i kanalizacji",budget:"short"};
  expect(freeAiRequest(parseFreeAiInput(b)).max_tokens).toBe(250);
  expect(()=>parseFreeAiInput({...b,budget:"large"})).toThrow();
 });
 it("reported usage is distinct from an estimate, refuses invalid numbers and no usage is unknown",()=>{
  expect(providerUsage({}, "openrouter")).toEqual({input:null,output:null,total:null});
  expect(providerUsage({prompt_tokens:120,completion_tokens:12,total_tokens:132},"openrouter")).toEqual({input:120,output:12,total:132});
  expect(providerUsage({promptTokenCount:123,candidatesTokenCount:-1,totalTokenCount:"456"},"gemini")).toEqual({input:123,output:null,total:null});
 });
 it("caps preflight calls and one generation independent of transport",async()=>{
  const mock=vi.fn().mockImplementation(async()=>new Response("{}"));
  const g=inferenceGuard(30000,3,undefined,Date.now(),mock);
  await g.fetch("https://test/key");await g.fetch("https://test/chat/completions",{method:"POST"});
  await expect(g.fetch("https://test/chat/completions",{method:"POST"})).rejects.toMatchObject({reason:"budget"});
  await g.fetch("https://test/catalog");await expect(g.fetch("https://test/catalog")).rejects.toMatchObject({reason:"budget"});expect(mock).toHaveBeenCalledTimes(3);
  expect(g.stats()).toMatchObject({calls:3,generationAttempts:1});
 });
 it("shared deadline includes time already spent before provider verification",async()=>{
  const mock=vi.fn();const g=inferenceGuard(1000,3,undefined,Date.now()-1001,mock);
  await expect(g.fetch("https://test/key")).rejects.toMatchObject({reason:"timeout"});expect(mock).not.toHaveBeenCalled();
 });
 it("cancel stops a slow transport and prevents subsequent generation",async()=>{
  const ctrl=new AbortController(),mock=vi.fn().mockImplementation(()=>new Promise(()=>{}));const g=inferenceGuard(30000,3,ctrl.signal,Date.now(),mock);
  const p=g.fetch("https://test/key");ctrl.abort();await expect(p).rejects.toMatchObject({reason:"cancelled"});
  await expect(g.fetch("https://test/chat/completions")).rejects.toMatchObject({reason:"cancelled"});expect(mock).toHaveBeenCalledTimes(1);expect(g.stats().generationAttempts).toBe(0);
 });
});
it("time limit aborts an in-flight verification even if transport ignores the signal",async()=>{
 const mock=vi.fn().mockImplementation(()=>new Promise(()=>{}));const g=inferenceGuard(20,3,undefined,Date.now(),mock);
 const pending=g.fetch("https://test/key");await expect(pending).rejects.toMatchObject({reason:"timeout"});await expect(g.fetch("https://test/chat/completions")).rejects.toMatchObject({reason:"timeout"});expect(mock).toHaveBeenCalledOnce();
});

it("enforces the one-generation limit across URL and Request representations with query strings",async()=>{
 const mock=vi.fn(async()=>new Response("{}"));
 const guard=inferenceGuard(30_000,4,undefined,Date.now(),mock as typeof fetch);
 await guard.fetch(new URL("https://test/chat/completions?version=1"),{method:"POST"});
 await expect(guard.fetch(new Request("https://test/v1/models/test:generateContent?alt=json",{method:"POST"}))).rejects.toMatchObject({reason:"budget"});
 expect(mock).toHaveBeenCalledOnce();expect(guard.stats().generationAttempts).toBe(1);
});
