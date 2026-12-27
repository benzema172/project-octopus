import type {WorkspaceView} from "./tender-workspace-view";
type NavView=Exclude<WorkspaceView,"detail">;
export const TENDER_NAV_SHORTCUTS:Readonly<Record<NavView,string>>={overview:"1",cases:"2",kanban:"3",mentions:"4",deadlines:"5",plans:"6",scanner:"7"};
export const TENDER_SEARCH_SHORTCUT="Alt+Shift+F";
export function tenderNavShortcut(view:WorkspaceView){return view==="detail"?undefined:`Alt+Shift+${TENDER_NAV_SHORTCUTS[view]}`;}
export type TenderKeyboardInput={code:string;altKey:boolean;shiftKey:boolean;ctrlKey:boolean;metaKey:boolean;repeat:boolean;isComposing:boolean;defaultPrevented:boolean;altGraph:boolean;blockedTarget:boolean};
export type TenderShortcut={type:"search"}|{type:"navigate";view:NavView};
/** Only non-editable focus within TenderLoop. Never a write/approval action. */
export function resolveTenderShortcut(e:TenderKeyboardInput):TenderShortcut|null{
 if(!e.altKey||!e.shiftKey||e.ctrlKey||e.metaKey||e.altGraph||e.repeat||e.isComposing||e.defaultPrevented||e.blockedTarget)return null;
 if(e.code==="KeyF")return {type:"search"};
 const entry=(Object.entries(TENDER_NAV_SHORTCUTS) as [NavView,string][]).find(([,digit])=>e.code===`Digit${digit}`);
 return entry?{type:"navigate",view:entry[0]}:null;
}
