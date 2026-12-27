import {describe,it,expect} from "vitest";
import {renderPage,exactItemPage,ESTIMATE_PAGE_SIZE,DOCUMENT_PAGE_SIZE} from "../lib/tenders/render-window";
describe("bounded tender rendering",()=>{
 const rows=Array.from({length:750},(_,i)=>({id:"row-"+i}));
 it("renders at most the chosen window, never truncates the underlying data",()=>{
  expect(renderPage(rows,0,ESTIMATE_PAGE_SIZE)).toMatchObject({page:0,pages:19,start:0,end:40,total:750});
  expect(renderPage(rows,999,ESTIMATE_PAGE_SIZE)).toMatchObject({page:18,start:720,end:750,total:750});
  expect(renderPage(rows,-1,ESTIMATE_PAGE_SIZE).items).toEqual(rows.slice(0,40));
  expect(renderPage(rows,NaN,ESTIMATE_PAGE_SIZE).page).toBe(0);
  expect(renderPage([],100,DOCUMENT_PAGE_SIZE)).toEqual({page:0,pages:1,start:0,end:0,total:0,items:[]});
  expect(Array.from({length:19},(_,i)=>renderPage(rows,i,40).items).flat()).toEqual(rows);
 });
 it("locates exact identities in each filtered variant, never guesses an absent or duplicate row",()=>{
  expect(exactItemPage(rows,"row-749",40)).toBe(18);
  expect(exactItemPage(rows,"row-40",40)).toBe(1);
  expect(exactItemPage(rows.filter((_,i)=>i%2===0),"row-42",40)).toBe(0);
  expect(exactItemPage(rows.filter((_,i)=>i%2===0),"row-41",40)).toBeNull();
  expect(exactItemPage([{id:"same"},{id:"same"}],"same",12)).toBeNull();
  expect(exactItemPage(rows,"",0)).toBeNull();
 });
});
