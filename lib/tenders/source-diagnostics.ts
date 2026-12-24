// Never display raw provider errors: the persisted string may contain a URL,
// token, response text or arbitrary malformed data. Only fixed, localized
// diagnoses are surfaced, plus a bounded count where the scanner recorded it.
export function sourceDiagnostics(value:unknown,status:string):string[]{
 if(status==="ok"||typeof value!=="string"||!value.trim())return [];
 const text=value.slice(0,6000),out:string[]=[];
 if(/\bHTTP 429\b/.test(text))out.push("Limit dostawcy (HTTP 429); część wyników mogła pozostać nieodczytana.");
 if(/\bHTTP 403\b/.test(text))out.push("Dostawca odmówił dostępu (HTTP 403).");
 if(/\bHTTP (?:408|5\d{2})\b/.test(text)||/timeout|aborted|czas oczekiwania|nie ukończył wyszukiwania/i.test(text))out.push("Przekroczony czas lub błąd dostępności źródła.");
 if(/osiągnięto limit stron|brak kolejnego kursora/.test(text))out.push("Ograniczona liczba stron lub przerwana paginacja.");
 if(/niepełna lub niespójna strona wyników|zmieniła się liczba wyników TED|powtórzone ogłoszenia TED/.test(text))out.push("Niespójne strony wyników; nie potwierdzono pełnego pokrycia.");
 const conflict=text.match(/sprzeczne kopie ogłoszeń \((\d{1,6})\)/);
 if(conflict)out.push(`Sprzeczne kopie ogłoszeń (${Number(conflict[1])}); pominięto niepewne dane.`);
 if(text.includes("sprzeczne dane wartości, warunków lub planu"))out.push("Sprzeczne wartości, warunki lub plan; pominięto niepewne pola.");
 if(/niepełne lub niepoprawne rekordy|nieoczekiwany format odpowiedzi/.test(text))out.push("Niepełne rekordy lub nierozpoznany format odpowiedzi.");
 return out.length?out:["Zapisano nieokreślony błąd źródła; odczyt wymaga sprawdzenia."];
}
