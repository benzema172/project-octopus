import {describe,it,expect} from "vitest";
import {DOCUMENT_PREVIEW_LIMIT, storedDocumentPreview} from "../lib/tenders/document-preview";
describe("bounded exact stored document preview",()=>{
 it("shows only available text, no normalization or invented content",()=>{
  expect(storedDocumentPreview(null)).toBeNull();expect(storedDocumentPreview("  \n ")).toBeNull();
  const text="  Projekt – płytki\n\n";
  expect(storedDocumentPreview(text)).toEqual({text,truncated:false,length:text.length});
 });
 it("bounds the exact prefix and preserves a Unicode boundary",()=>{
  const text="a".repeat(DOCUMENT_PREVIEW_LIMIT-1)+"😀"+"dalsze";
  const result=storedDocumentPreview(text)!;
  expect(result.text).toBe("a".repeat(DOCUMENT_PREVIEW_LIMIT-1));expect(result.truncated).toBe(true);expect(result.length).toBe(text.length);
  const exact="ą".repeat(DOCUMENT_PREVIEW_LIMIT);
  expect(storedDocumentPreview(exact)?.truncated).toBe(false);
 });
});
