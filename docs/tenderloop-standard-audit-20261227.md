# Audyt standardu TenderLoop v1.0 — 27.12.2026

Punkt odniesienia: V139, `e8989d986516207d9f85759ec6844f94d6478d33`. Audyt 23 zasad łączy odczyt kodu, dostępne dowody wcześniejszej weryfikacji V139, testy regresji i niezależny odczyt kontrolny danych. Nie jest to dowód, że każde źródło publikuje wszystkie dane ani że każda z wielu funkcji może być przetestowana na żywej produkcji bez zmian danych. Użyto środowiska fixture dla działań interaktywnych.

| Nr | Stan i dowód | Wniosek / zmiana |
|---:|---|---|
| 1 | Naprawiono: `TenderRequiredFacts`, `required-facts`, `TenderLoop`; odtworzono wadę pasywnych mobilnych liczników i zastępowanie całej projekcji po odczycie kolejnej strony. | Jedna interaktywna siatka; strony i generacje mają niezależną pamięć. |
| 2 | V139 `bzp-worksite-context`, `geocode` i testy źródłowe. | Zachowano deterministyczne kwalifikatory; obszar/niepełny zestaw opisany osobno. |
| 3 | Naprawiono: projekcja mapy/listy nie zachowywała wcześniejszych odczytanych dowodów planu; zmiana generacji powinna je unieważnić. | Jeden współdzielony, stronicowany rzut faktów; brak mieszania firm/generacji. |
| 4 | Naprawiono prezentację: kontrolny odczyt 99/99 terminów, 68 zapisanych lokalizacji, 9 obszarów, 6 zestawów wielu miejsc, 16 bez rozstrzygnięcia; 5 wartości, 3 wyłącznie plany, 91 bez zapisanej kwoty. | W liczniku „do sprawdzenia” rozróżnienie planu, braku i niepotwierdzonej kwoty, miejsc obszarowych/niepełnych. Pełny zestaw bez linku nie jest potwierdzony. Nie uzupełniano braków bez dowodu. |
| 5 | `clarification-impact`, `document-diff`, `drawing-estimate-links`, `source-revision`, testy spraw i aktualności. | Zachowano rewizje, powiązania i decyzję człowieka; nie wprowadzono automatycznej zmiany wyceny z samej sugestii. |
| 6 | `TenderEstimate`, `TenderRequiredFacts`, `TenderWorkspace`, legenda źródeł i linków. | Jawne etykiety, kolor dodatkowy, aktywny filtr, mniej duplikatów. |
| 7 | Zmiany tylko w TenderLoop i jego dokumentacji/AGENTS o wyraźnie ograniczonym zakresie. | Brak zmian innych modułów, danych produkcyjnych i migracji. |
| 8 | Testy jednostkowe i regresyjne: źródła, niepełne dane, generacje, zbiory, częściowe AI, 1 generacja przy URL/Request; fixture desktop/mobile. | Czynność kluczowa oraz historie bez zapisu i bez połączeń zewnętrznych. |
| 9 | Checklistę exact SHA, CI i aliasu zapisano w repo. | Faktyczny wynik publikacji dostarcza raport wdrożeniowy po scaleniu, nie sam niniejszy dokument. |
| 10 | `tests/tender-required-facts.test.ts`, `tests/tenderloop-configured-inference.test.ts`, `tests/tenderloop-inference-budget.test.ts`. | Regresje dla wszystkich nowych mechanizmów; szablon przyszłych zmian. |
| 11 | Uproszczono kolejkę danych w telefonie oraz podporządkowano retrospektywne raporty wspólnemu, opisowemu nagłówkowi. | Nowa funkcja nie wymaga kolejnego kafla; priorytet ma działanie użytkownika. |
| 12 | `local-ai`, `local-document-semantic`, OCR, chat dowodowy i propozycje pytań; konfiguracja dostawcy nie jest dowodem działającej inferencji. | Naprawiono ryzyko niepełnej odpowiedzi AI: wynik nie zastępuje deterministycznej analizy, OCR jawnie częściowy. Nie wykonywano inferencji na żywych płatnych/niepotwierdzonych usługach. |
| 13 | `cron`, `run-scan`, `tender-loop-view`, przygotowanie pytań/wycen. | Zachowano automatyzację i dwuetapowe decyzje, bez wysyłania/podpisania. |
| 14 | W mobilnym V139 klik „Sprawdź braki”, potem filtr; nieaktywne liczniki. | W V140 jedna akcja wybiera kategorię bezpośrednio; nadal jest ogólna kolejka i zamknięcie. |
| 15 | `TenderRateHistory`, `TenderDecisionLearning`, `market-portfolio`, `historical-estimate-import`, testy biblioteki. | Dotychczasowa historia nie została zmieniona; nie importowano niedających się bezpiecznie odwzorować pozycji. |
| 16 | `TenderChangeFeed`, `TenderResultWatch`, `TenderBuyerWatch`, analiza skutków wyjaśnień. | Alerty pozostają dostępne; nie ukryto bieżącego monitoringu pod historycznymi raportami. Pokrycie jest ograniczone źródłami. |
| 17 | `free-ai`, `gemini-free`, `inference-budget`, `configured-inference`. | Limit jednego generowania obejmuje też obiekty URL i Request; brak nowego provider'a, płatnego fallbacku i dodatkowych wywołań. Koszt ogólnie skonfigurowanego klucza pozostaje nieznany; nie przedstawiaj go jako zweryfikowanego free-tier. |
| 18 | Dokładne cytaty i rewizje w `document-chat`, `questions`, lokalnym indeksie. | Niekompletna selekcja AI nie jest akceptowana jako zastępstwo pełnej; jawny stan OCR i dowody zachowane. |
| 19 | Istniejący wcześniejszy audyt konkurencji ustalił 60 rekomendacji; aktualne funkcje zestawiono z tym celem, a ten etap skupia się na jakości. | Nie deklarowano nowego market benchmarku ani zgodności z całą konkurencją bez osobnego badania. |
| 20 | W fixture: kategoria kwot jednym kliknięciem zamiast dwóch; jeden zestaw 4 przycisków zamiast dwóch równoległych zestawów liczników. | Bez wymyślonych oszczędności w minutach; zmiana liczby kliknięć i DOM potwierdzalna. |
| 21 | Widoki 1440/1280/390/320 px, cele dotykowe 44 px kluczowej kolejki, brak globalnego overflow. | Każdy licznik działa również w mobile; brak funkcji tylko desktop. |
| 22 | `TenderRequiredFacts.module.css` i istniejące style Octopusa; stan tekstowy i zaznaczenie filtra. | Zachowano kolory, zmniejszono liczbę elementów, nie zmieniano identyfikacji Octopusa. |
| 23 | Usunięto pasywną kopię mobilnych liczników; dwa retrospektywne narzędzia pod jednym nagłówkiem. | Nie usunięto funkcji, żadnego dodatkowego żądania raportu podczas samego otwierania strony. |

## Ograniczenia i następne kroki

- Potwierdzanie kolejnych wartości i dokładnych adresów nadal odbywa się w istniejącym harmonogramie źródeł. Plan nie jest budżetem; obszar bez punktu nie jest „brakiem miasta”; wiele danych nie jest ujawnionych. Weryfikacja dokumentu jest potrzebna, gdy źródło nie rozstrzyga.
- Open Nexus i niepełne pokrycie BIP to ograniczenia zewnętrzne, nie dowód braku nowych przetargów. Nie zwiększano skanowania. Brak licencji/ceny lub limit provider'a nie może być obchodzony.
- Rozwiązania z AI i historii zostały przeanalizowane i sprawdzone testami/makietą, bez dodatkowych połączeń do dostawcy. Nie twierdzimy, że przetestowano realną inferencję wszystkich modeli.
- Wcześniejsza wycena Wysoka nie została zmodyfikowana ani importowana, żeby nie zmienić znaczenia źródłowej pozycji ujemnej. To osobne zadanie uzgodnienia źródłowego.
- Dalsze innowacje wymagają kierunku i dowodu użyteczności; nie dodajemy pustych funkcji dla samej liczby.
