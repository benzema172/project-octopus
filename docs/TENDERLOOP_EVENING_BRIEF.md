# Wieczorny raport w TenderLoop

Raport pokazuje ostatni zapisany skan **daily**, a nie ostatni ręczny lub regionalny skan. Używa istniejącego, autoryzowanego indeksu firmy. Nie pobiera ponownie żadnego portalu i nie zmienia harmonogramu.

- Migawka zapisanego obszaru/promienia, status źródeł z licznikami, nowe sprawy, zmiany, kolejka i wyniki geolokalizacji. Brak danych to „–”, nie zero.
- Do 12 faktycznie zapisanych spraw z przebiegu (pierwsze 5 od razu). Najpierw zarejestrowane zmiany ogłoszeń, potem nowe według potwierdzonego zasięgu i terminu. Dokładne ID sprawy deduplikuje nowy wpis i jego późniejszą zmianę; zachowujemy źródło pierwotne i link do zmiany osobno. Karta otwiera aktualne dane, raport pozostaje migawką. Starsze przebiegi bez migawki nie otrzymują sztucznej historii.
- Najważniejsze dane formalne w kartach: wskazówka branżowa z tytułu, zapis wadium, wizja, referencje i uprawnienia z macierzy wraz z odwołaniem, udokumentowana wartość lub osobno wartość planu. Brak wymagania nie jest wywnioskowany z brakujących danych; warunki wymagają weryfikacji.
- Open Nexus: odczyt wyłącznie zapisanych, znormalizowanych danych publicznych i dopuszczonych źródeł. Podgląd ukrywa domyślnie pozycje mające dokładne powiązanie URL z rejestrem, pozwala je pokazać i priorytetyzuje wskazówki tytułowe zgodne z branżami profilu. Brak powiązania URL nie dowodzi unikalności; kandydatury nie są automatycznie przyjmowane. Wadium, wizje i referencje nie są wywnioskowane z CSV.
- Status dziennego odczytu CSV dotyczy jednego okna; pełne pokrycie godzinowe jest niezależnie dostępne w ustawieniach źródła.

Zmiana nie wprowadza migracji, dodatkowych zapytań do portali ani zewnętrznych usług/modeli.
