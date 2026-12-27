import type {EstimateInput} from "./estimates";

export const ESTIMATE_UNDO_LIMIT=20;
export type EstimateDraftHistory={draft:EstimateInput|null;past:EstimateInput[];future:EstimateInput[]};
export type DraftUpdate=EstimateInput|null|((current:EstimateInput|null)=>EstimateInput|null);
export type DraftHistoryAction={type:"reset";draft:EstimateInput|null}|{type:"edit";next:DraftUpdate}|{type:"undo"}|{type:"redo"};
export const emptyDraftHistory:EstimateDraftHistory={draft:null,past:[],future:[]};
function shallowSame(a:EstimateInput,b:EstimateInput){
 if(a===b)return true;
 const keys=Object.keys(a) as (keyof EstimateInput)[];
 return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&Object.is(a[key],b[key]));
}
/** Immutable local snapshots only. Loading or successfully saving a revision
 * resets history. One explicit edit (including bulk) is one undo step. */
export function estimateDraftHistoryReducer(state:EstimateDraftHistory,action:DraftHistoryAction):EstimateDraftHistory{
 if(action.type==="reset")return {draft:action.draft,past:[],future:[]};
 if(!state.draft)return state;
 if(action.type==="undo"){
  const previous=state.past.at(-1);if(!previous)return state;
  return {draft:previous,past:state.past.slice(0,-1),future:[state.draft,...state.future].slice(0,ESTIMATE_UNDO_LIMIT)};
 }
 if(action.type==="redo"){
  const next=state.future[0];if(!next)return state;
  return {draft:next,past:[...state.past,state.draft].slice(-ESTIMATE_UNDO_LIMIT),future:state.future.slice(1)};
 }
 const next=typeof action.next==="function"?action.next(state.draft):action.next;
 if(!next||shallowSame(state.draft,next))return state;
 return {draft:next,past:[...state.past,state.draft].slice(-ESTIMATE_UNDO_LIMIT),future:[]};
}
export function estimateHistoryShortcut(input:{key:string;ctrlKey:boolean;metaKey:boolean;altKey:boolean;shiftKey:boolean;repeat:boolean;isComposing:boolean;defaultPrevented:boolean;editable:boolean}):"undo"|"redo"|null{
 if(!(input.ctrlKey||input.metaKey)||input.altKey||input.repeat||input.isComposing||input.defaultPrevented||input.editable)return null;
 const key=input.key.toLowerCase();
 if(key==="z")return input.shiftKey?"redo":"undo";
 if(key==="y"&&!input.shiftKey)return "redo";
 return null;
}
