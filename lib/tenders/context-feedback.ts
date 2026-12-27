const ACTION_CONTEXT:Record<string,string>={
 update:"Decyzja lub edycja karty",create:"Dodanie postępowania",scan:"Skaner przetargów",regionalScan:"Skaner regionalny",settings:"Ustawienia skanera",
 recordClarification:"Odpowiedź zamawiającego",resolveClarification:"Wpływ odpowiedzi",draftQuestions:"Projekt pytań",approveQuestion:"Akceptacja pytania",
 updateQuestion:"Edycja pytania",saveQuestion:"Edycja pytania",recordQuestionReceipt:"Potwierdzenie przekazania pytania",recordQuestionSent:"Potwierdzenie przekazania pytania",saveEstimate:"Zapis kosztorysu",
 recordOpening:"Otwarcie ofert",recordAward:"Wynik postępowania",saveWorkSchedule:"Harmonogram robót",saveSupplyRequest:"Zapytanie materiałowe",recordSupplyReply:"Odpowiedź dostawcy",document:"Dokumentacja",freezeOfferPackage:"Kontrola pakietu ofertowego",assignPreparationTask:"Przypisanie zadania",changeCustomPreparation:"Plan przygotowania",savePreparationTask:"Zadanie przygotowania",saveQualificationMatrix:"Warunki formalne",saveSwzDocumentTasks:"Dokumenty SWZ",setPlannedTenderValue:"Planowana wartość",setTenderValue:"Wartość postępowania",valueThresholds:"Progi wartości",verifyLocation:"Weryfikacja lokalizacji"
};
export function tenderFeedbackContext(action:string,title?:string|null){
 const label=ACTION_CONTEXT[action]??"Operacja w przetargach";
 const name=typeof title==="string"?title.trim().slice(0,125):"";
 return name?label+" · "+name:label;
}
