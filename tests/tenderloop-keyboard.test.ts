import {describe,it,expect} from "vitest";
import {resolveTenderShortcut,tenderNavShortcut,TENDER_NAV_SHORTCUTS,TENDER_SEARCH_SHORTCUT,type TenderKeyboardInput} from "../components/company/tender-keyboard";
const input:TenderKeyboardInput={code:"KeyF",altKey:true,shiftKey:true,ctrlKey:false,metaKey:false,repeat:false,isComposing:false,defaultPrevented:false,altGraph:false,blockedTarget:false};
describe("TenderLoop keyboard shortcuts",()=>{
 it("focuses central search and opens the seven existing tabs in visible order, without mutation",()=>{expect(resolveTenderShortcut(input)).toEqual({type:"search"});expect(TENDER_SEARCH_SHORTCUT).toBe("Alt+Shift+F");for(const [view,digit] of Object.entries(TENDER_NAV_SHORTCUTS)){expect(resolveTenderShortcut({...input,code:`Digit${digit}`})).toEqual({type:"navigate",view});}expect(tenderNavShortcut("detail")).toBeUndefined();});
 it("does not process normal typing, AltGr, composition, repeat, existing handlers, editing or modal controls",()=>{for(const flag of ["ctrlKey","metaKey","repeat","isComposing","defaultPrevented","altGraph","blockedTarget"] as const)expect(resolveTenderShortcut({...input,[flag]:true})).toBeNull();expect(resolveTenderShortcut({...input,altKey:false})).toBeNull();expect(resolveTenderShortcut({...input,shiftKey:false})).toBeNull();});
 it("ignores unknown keys and provides valid advertised shortcuts",()=>{expect(resolveTenderShortcut({...input,code:"Digit8"})).toBeNull();expect(resolveTenderShortcut({...input,code:"Enter"})).toBeNull();expect(tenderNavShortcut("deadlines")).toBe("Alt+Shift+5");});
});
