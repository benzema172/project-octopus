# TenderLoop Standard v1.0 — 23 zasady

Uzgodniony 27.12.2026. Zakres: wyłącznie dział Przetargi / TenderLoop w Project Octopus. Cel: cyfrowy dział przetargowy, który automatyzuje powtarzalną pracę człowieka, a nie mnoży ekrany. Standard jest regułą procesu rozwoju, nie deklaracją, że wszystkie funkcje są już gotowe.

| Nr | Zasada | Wymaganie operacyjne |
|---:|---|---|
| 1 | Diagnoza | Odtwórz problem, sprawdź realny przypadek i przyczynę; nie lecz samego objawu. |
| 2 | Logika biznesowa | Zacznij od prostych reguł i oficjalnych danych; AI tylko gdy potrzebne. |
| 3 | Spójność | Jedno źródło prawdy; nie duplikuj obliczeń, filtrów, wartości, rekordów ani stanów. |
| 4 | Dane obowiązkowe | Termin ofert, faktyczne miejsce robót, kwota i źródło. Wartość oficjalna netto/brutto, plan i budżet rozdzielone; jawnie oznacz brak lub niepewność. |
| 5 | Powiązania | Sprawdź wpływ zmiany źródła/dokumentu na wyceny, pytania, terminy i decyzje; odnoś do właściwej rewizji. |
| 6 | Przejrzystość | Czytelne statusy, kolory z tekstem, odnośniki do dowodów; w wycenie odróżniaj przedmiar, projekt i własne uzupełnienia. |
| 7 | Zakres | Nie zmieniaj innych modułów Octopusa bez osobnego polecenia. |
| 8 | Testy | Przypadek poprawny, błędny, niepełny, konfliktowy i graniczny; rzeczywisty przypadek oraz cztery szerokości ekranu. |
| 9 | Wdrożenie | Potwierdź testy, dokładne SHA, udany build, alias i działanie online; nie uznawaj samego PR za publikację. |
| 10 | Ciągłe doskonalenie | Każdy naprawiony błąd z rozsądnym testem regresji; zapis przyczyny i dowodu. |
| 11 | Innowacyjność | Przy zmianie oceń, czy da się uprościć lub skrócić obieg, zamiast dodać kolejny ekran. |
| 12 | AI tam, gdzie uzasadnione | Wsparcie wyszukiwania, klasyfikacji, analizy projektów, OCR/rysunków, kosztorysów, błędów i pytań; preferuj potwierdzalne wyniki z dowodem. |
| 13 | Maksymalna automatyzacja | Automatyzuj powtarzalne czynności i przygotowanie opcji. Udział, ostateczna cena, zatwierdzenie i zobowiązania pozostają decyzją człowieka. |
| 14 | Minimum kliknięć | Nie wymagaj ponownego wpisywania danych ani zbędnych przejść. Informacja i właściwa akcja powinny być dostępne razem. |
| 15 | Uczenie na historii | Używaj porównywalnych historycznych pozycji, cen i wyników z jednostkami, źródłem, zakresem oraz rewizją; nie przenoś błędnych założeń. |
| 16 | Proaktywność | Po zmianie dokumentu wykryj wpływ i proponuj następną konkretną czynność; nie udawaj pełnego monitorowania. |
| 17 | Dobór technologii | Deterministyczne obliczenia wykonuje kod. AI/semantykę tylko tam, gdzie zyskuje dokładność lub czas. Wykorzystuj dostępny darmowy model z budżetem i obsługą limitu, bez płatnego fallbacku. |
| 18 | Weryfikacja AI | Wynik wymaga źródła, cytatu/strony/rewizji i stanu pewności; nie przechodź z hipotezy do zapisu faktu bez weryfikacji. |
| 19 | Rynek | Porównuj realne, aktualne rozwiązania konkurencji i technologii; wdrażaj tylko te, które rozwiązują potwierdzony problem. |
| 20 | Efektywność | Mierz czas/kliknięcia/odczyty, dokładność lub ryzyko przed i po; nie wymyślaj wskaźników. |
| 21 | Integralność mobile | Telefon 320/390 px i desktop 1280/1440 px: płynność, dostępność czynności, czytelność, brak globalnego poziomego przewijania i utraty danych; lokalne przewijanie szerokiego materiału tylko uzasadnione. |
| 22 | Ład graficzny | Jeden język kolorów, hierarchia, sensowny kontrast, spójność z Octopusem, klawiatura i dotyk. |
| 23 | Minimalizm funkcjonalny | Każda kontrolka i informacja ma uzasadnienie; powtórzenia usuń, poboczne funkcje ujawniaj na żądanie, główne pozostaw natychmiast dostępne. |

## Zasady źródeł, decyzji i bezpieczeństwa

- Data, kwota i lokalizacja pochodzą z właściwego publicznego dokumentu lub udokumentowanego, zweryfikowanego odczytu. Nie używaj siedziby zamawiającego jako miejsca robót bez dowodu.
- Wągrowiec 60 km; w promieniu liczy się faktyczne miejsce, nie gmina kupującego. Granice, obszar bez punktu i niepełny zestaw miejsc są odrębnymi stanami. Nie wymyślaj pinezki.
- Open Nexus według ustalonego wyjątku godzinowego, pozostałe portale raz dziennie wieczorem, planowane inwestycje w niedzielę. Żadnego dodatkowego skanowania bez uzasadnienia i zgody.
- Pierwsza decyzja użytkownika: analiza formalna. Druga: szczegółowa analiza i kosztorysy. Obserwacja nie oznacza startu.
- Wycena ma trzy warianty: przedmiar, projekt, FULL; pełne koszty bez osobistego narzutu/zysku, chyba że podano je wprost. Zachowuj historię zmian i sprzęt, transport, urobek, wynajem, pompy oraz pozostałe uzasadnione koszty.
- Prywatność, uprawnienia i ograniczenia licencji/źródeł mają pierwszeństwo. Bez nieautoryzowanego wysyłania pytań, ofert, podpisów, danych prywatnych do usług AI ani płatnego fallbacku.
- Dla każdej zmiany stosuj [checklistę publikacji](tenderloop-release-checklist.md).
