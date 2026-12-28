import type {TenderIndustry} from "./industries";
export const SCOPE_AGENT_LIMIT=60;
export const SCOPE_AGENT_SCAN_LIMIT=2400;
export const SCOPE_ROLES={notice:"Ogłoszenie",swz:"SWZ",opz:"OPZ / PFU",design:"Projekt / rysunek",boq:"Przedmiar",specification:"STWiORB",clarification:"Wyjaśnienia / zmiany",contract:"Umowa",other:"Inny dokument"} as const;
export type ScopeRole=keyof typeof SCOPE_ROLES;
export const SCOPE_AGENT_KINDS={works:"Przesłanka wykonania robót",boq:"Pozycja obmiarowa",design_or_supply:"Projekt / dostawa — sprawdź montaż",restriction:"Ograniczenie / kontekst — do sprawdzenia",mention:"Wzmianka — nie potwierdza zakresu"} as const;
export type ScopeAgentKind=keyof typeof SCOPE_AGENT_KINDS;
export type ScopeAgentEvidence={id:string;documentId:string;title:string;version:number;role:ScopeRole;roleBasis:"title"|"header"|"unidentified";sourceUrl:string|null;page:number|null;offset:number;quote:string;kind:ScopeAgentKind;industries:TenderIndustry[]};
export type ScopeAgentSignal={industry:TenderIndustry|"unknown";label:string;works:number;boq:number;design_or_supply:number;restriction:number;mention:number;workSeries:number;review:boolean};
export type ScopeAgentResult={
 method:"local_rules";status:"evidence"|"none"|"partial";evidence:ScopeAgentEvidence[];signals:ScopeAgentSignal[];
 coverage:{versionsRead:number;totalVersions:number|null;series:number;currentSeries:number;readable:number;represented:number;ambiguous:number;invalid:number;truncated:number;scannedQuotes:number;found:number;shown:number;omitted:number;partial:boolean;reasons:string[]}
};
