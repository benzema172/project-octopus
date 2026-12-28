"use client";
import type {InferenceReceipt} from "@/lib/tenders/inference-budget";
import styles from "./TenderLoop.module.css";
const reasons:Record<InferenceReceipt["reason"],string>={completed:"Ukończono",truncated:"Wynik częściowy — limit odpowiedzi",quota:"Nieukończone — limit dostawcy (429/402) lub lokalny",timeout:"Nieukończone — przekroczono czas",cancelled:"Anulowano",budget:"Nieukończone — budżet",unverified:"Nie potwierdzono poprawnego wyniku",unavailable:"Model niedostępny"};
export function TenderInferenceReceipt({receipt:r}:{receipt:InferenceReceipt}){
 return <div className={styles.listItem} style={{overflowWrap:"anywhere"}} aria-label="Rozliczenie zadania AI"><strong>{reasons[r.reason]}</strong> · {r.provider} · {r.model}<br/>
 <span>{r.task} · {r.inputChars} zn. / {r.inputBytes} B fragmentu · {r.fragments} fragment(y) · strony: {r.pages??"nieustalone"}.</span><br/>
 <small>Szacunek wejścia (1 B ≈ 1 token, bez narzutu instrukcji): {r.estimatedInputTokens??"nieustalony"}; rzeczywiste zgłoszone przez dostawcę: wejście {r.usage.input??"?"}, wyjście zgłoszone {r.usage.output??"?"}, razem {r.usage.total??"?"}. Limit wyjścia: {r.outputLimit??"brak API limitu tokenów"}. Czas {(r.elapsedMs/1000).toFixed(1)} / {r.timeLimitMs/1000} s; wywołania {r.calls??"?"}/{r.callLimit}, próby generacji {r.generationAttempts??"?"}/1. Koszt API: {r.costUsd===null?"nieustalony":r.costUsd+" USD"} ({r.costEvidence==="provider-zero"?"odpowiedź dostawcy":r.costEvidence==="billing-disabled-project"?"projekt bez rozliczeń":r.costEvidence==="cloudflare-free-account"?"Workers Free, brak rozliczeń; nie indywidualny rachunek":r.costEvidence==="local-no-api"?"lokalny, bez API":"brak dowodu"}). Energia: nieustalona.</small></div>;
}
