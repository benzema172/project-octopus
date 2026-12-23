# Wieczorny raport w TenderLoop

Raport pokazuje ostatni zapisany skan **daily**, a nie ostatni ręczny lub regionalny skan. Używa istniejącego, autoryzowanego indeksu firmy. Nie pobiera ponownie żadnego portalu i nie zmienia harmonogramu.

- Migawka zapisanego obszaru/promienia, status źródeł z licznikami, nowe sprawy, zmiany, kolejka i wyniki geolokalizacji. Brak danych to „–”, nie zero.
- Do 12 faktycznie zapisanych spraw z przebiegu (pierwsze 5 od razu). Najpierw zarejestrowane zmiany ogłoszeń, potem nowe według potwierdzonego zasięgu i terminu. Dokładne ID sprawy deduplikuje nowy wpis i jego późniejszą zmianę; zachowujemy źródło pierwotne i link do zmiany osobno. Karta otwiera aktualne dane, raport pozostaje migawką. Starsze przebiegi bez migawki nie otrzymują sztucznej historii.
- Najważniejsze dane formalne w kartach: wskazówka branżowa z tytułu, zapis wadium, wizja, referencje i uprawnienia z macierzy wraz z odwołaniem, udokumentowana wartość lub osobno wartość planu. Brak wymagania nie jest wywnioskowany z brakujących danych; warunki wymagają weryfikacji.
- Open Nexus: odczyt wyłącznie zapisanych, znormalizowanych danych publicznych i dopuszczonych źródeł. Podgląd ukrywa domyślnie pozycje mające dokładne powiązanie URL z rejestrem, pozwala je pokazać i priorytetyzuje wskazówki tytułowe zgodne z branżami profilu. Brak powiązania URL nie dowodzi unikalności; kandydatury nie są automatycznie przyjmowane. Wadium, wizje i referencje nie są wywnioskowane z CSV.
- Status dziennego odczytu CSV dotyczy jednego okna; pełne pokrycie godzinowe jest niezależnie dostępne w ustawieniach źródła.

Zmiana nie wprowadza migracji, dodatkowych zapytań do portali ani zewnętrznych usług/modeli.

## Odczyt warunków BZP

Nowa sprawa może mieć automatyczny odczyt wyłącznie numerowanych pól pierwotnego ogłoszenia BZP z już pobranego htmlBody: 4.1.8 (oferty częściowe), 5.3 (warunki udziału), 5.4/5.7 (fragmenty kwalifikacji), 5.11/4.2.2/3.6 (wzmianka o wizji lokalnej), 6.4/6.4.1 (wadium), 6.5 (zabezpieczenie). Struktura zweryfikowana w historycznych oficjalnych formularzach: [BZP 2026/BZP 00581579](https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetNoticePdfById?noticeId=08df545a-470b-0255-70de-230001fc498d), [BZP 2025/BZP 00239198](https://www.gov.pl/attachment/ee63d339-96d3-4d90-9b73-1129fcf16eae). Tylko jednoznaczna kwota PLN z pola 6.4.1, jawnie bez ofert częściowych; wieloznaczności, kwot części i brakujące dane nie są sumowane ani domyślane. Zapisane migawki nie zmieniają wadium w karcie, macierzy kwalifikacji, etapu ani terminów. Fragmenty są ograniczone i pomijają dane kontaktowe/płatnicze. Po zmianie ogłoszenia migawka raportu nie pokazuje nieaktualnych warunków jako obowiązujących; oryginalny odczyt zachowuje się w historii z ostrzeżeniem. Nie pobiera dodatkowo dokumentów z platform. TED i Open Nexus nie mają tego odczytu, chyba że udokumentowane informacje są zapisane ręcznie w karcie.

## Kolejka lokalizacji

Limit zapytań do urzędowego rejestru pozostaje bez zmian. Pozycja, która czekała ze względu na budżet zapytań, nie zużywa próby i nie jest z tego powodu przenoszona do nierozpoznanych. Nadal zachowuje przybliżoną lokalizację, jeśli była już potwierdzona, oraz otrzymuje termin kolejnego przeglądu. Raport osobno pokazuje rekordy odłożone z tego powodu. Dokładne identyfikatory duplikatów BZP z rozbieżnymi warunkami nie otrzymują arbitralnie ostatniej wartości.

## Kolejne źródła planów BIP (V42)

Do dotychczasowych trzech jawnych indeksów dodano [Gminę Rogoźno](https://bip.rogozno.pl/zamowienia-publiczne.html) i [Gminę Damasławek](https://damaslawek.nowoczesnagmina.pl/kategorie/118-plan-postepowan). W trakcie pojedynczego wieczornego przeglądu podążamy tylko za jawnie podlinkowanymi stronami aktualnego i następnego roku (bez zgadywania wersji), maksymalnie jednym najwyższym jednoznacznie oznaczonym PDF na gminę i rok. Prawdziwy numer BZP, datę, wersję, rok planu i nazwę gminy odczytuje się z pierwszej strony oficjalnego formularza PDF. Niespójność etykiety, nagłówka, roku, nazwy gminy, niejednoznaczne linki lub niedostępny plik nie są traktowane jako potwierdzenie. Damasławek obsługuje wyłącznie potwierdzone przekierowanie między dwiema dokładnymi domenami CMS, zawsze dla tego samego identyfikatora; Rogoźno bez przekierowań. Limity 2 MB, czas połączenia 9 s, nagłówek maks. 25 tys. znaków. Nie pobieramy wszystkich wersji, treści przetargów ani załączników Open Nexus.

Przetestowano rzeczywiste historyczne źródła i nagłówki publicznych PDF: Rogoźno 2026/BZP 00058712/06/P (22.10.2026), Damasławek 2026/BZP 00036987/06/P (14.09.2026). Są to zaobserwowane wersje z oficjalnych BIP, nie gwarancja najnowszej wersji w całym rynku ani potwierdzenie miejsca robót. Podgląd pozycji z oficjalnego planu i potwierdzony zapis nadal stanowią odrębne kroki. Żadna nowa pozycja nie jest automatycznie przyjmowana do rejestru.
