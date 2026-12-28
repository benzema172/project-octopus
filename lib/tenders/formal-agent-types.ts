export const FORMAL_KINDS={references:"Doświadczenie / referencje",permissions:"Uprawnienia",personnel:"Personel",insurance:"Ubezpieczenie OC",wadium:"Wadium",security:"Zabezpieczenie wykonania",proofs:"Dokumenty i oświadczenia",visit:"Wizja lokalna"} as const;
export type FormalKind=keyof typeof FORMAL_KINDS;
export type FormalEvidence={id:string;documentId:string;title:string;version:number;page:number|null;offset:number;sourceUrl:string|null;quote:string;kind:FormalKind;requirement:"required"|"not_required"|"review"};
export type TenderFormalAgentResult={method:"local_formal";evidence:FormalEvidence[];coverage:{series:number;readable:number;versionsRead:number;totalVersions:number|null;found:number;shown:number;partial:boolean;reasons:string[]};opposed:FormalKind[]};
