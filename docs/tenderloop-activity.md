# TenderLoop — mały znacznik aktywności (V141)

Znacznik występuje przy istniejącej kontroli, a nie w nowej zakładce czy kaflu.
Własne akcje pokazują animację tylko podczas rzeczywistego oczekiwania na odpowiedź lub wykonywania lokalnej pracy.
Weryfikacja dokumentu, źródła, OCR i pytanie do dokumentacji nie zmieniają automatycznie danych ani nie rozpoczynają się przez sam znacznik.

Dzienny/ręczny skaner: tylko zapisane metadane `tender_scan_runs` w danej firmie, odczyt wymagający prawa do inwestycji; bez uruchamiania skanu i bez połączenia z dostawcami. Wpis `running` potwierdza zgłoszenie uruchomienia, nie jest heartbeat. Przez 180 sekund od zgłoszenia (limit uruchomienia 150 s + margines) można wyświetlić animację z etykietą „zgłoszony”; stary niezakończony wpis jest **niepotwierdzony**, a nie automatycznie błędny. Odczyt zakończonych wpisów pozwala podać ostatni potwierdzony wynik i czas. Nieznany licznik, etap i czas nie są szacowane. Brak danych lub błąd telemetrii nie jest potwierdzeniem bezczynności.
Odczyt w widocznej zakładce „Przegląd i mapa”/„Skaner i ustawienia” co 45 s dla potwierdzonego niedawnego zgłoszenia, 90 s poza nim; przerwanie po zmianie widoku/firmy, ukryciu karty, odmontowaniu oraz limit 12 s pojedynczego odczytu. Nie rejestruje skanów, nie odpytuje innych źródeł i nie zmienia rytmu skanowania. Osobny godzinowy Open Nexus nadal ma swoją dotychczasową ewidencję; nie przypisujemy jego globalnego przebiegu konkretnej firmie bez dowodu.

OCR wielostronicowy ma prawdziwą liczbę pozostającą w **uruchomionej partii** (maks. 3 strony), zmienianą po zapisaniu stanu strony, nie procent całego dokumentu. OCR pojedynczej strony pokazuje jedną bieżącą stronę, bez obietnicy jakości. Żadna animacja nie oznacza poprawności odczytu. Znacznik i jego opis są dostępne myszą, klawiaturą i dotykiem, bez wymuszenia ruchu przy `prefers-reduced-motion`.

## Weryfikacja
- Stan świeży, zaległy, zakończony, częściowy, równoległy, brak wierszy, nieprawidłowa odpowiedź; oddzielnie autoryzacja, ograniczony SELECT, no-store, błąd bazy.
- Lokalna przeglądarka, faktyczne komponenty z izolowanymi odpowiedziami: 1440/1280/390/320 px, wskaźnik przy źródłach, odczyt termin/kwota/miejsce, anulowanie animacji po odpowiedzi, wskazanie po przeterminowaniu i awarii, dotyk i reduced motion, brak zewnętrznych transmisji.
- Ręczny skan: odrębna sygnalizacja rzeczywistego oczekiwania na POST; żaden test nie uruchamia skanu produkcyjnego.
