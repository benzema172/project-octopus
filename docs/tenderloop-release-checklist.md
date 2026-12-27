# TenderLoop — wzór zmiany i definicja ukończenia

Użyj tego samego wzoru dla ulepszenia, naprawy, audytu i wydania. W PR wpisuj status spełniony / nie dotyczy z uzasadnieniem / częściowy z ograniczeniem. Nie zatwierdzaj testów, których nie przeprowadzono.

## Wzór zmiany

1. **Cel i przypadek użytkownika** — problem, oczekiwany rezultat, zakres (tylko TenderLoop).
2. **Przyczyna i dowody** — reprodukcja, dane wejściowe, źródło/rewizja, stan przed zmianą.
3. **Najprostsze rozwiązanie** — porównaj istniejące funkcje i logikę; jeżeli używasz AI, uzasadnij przewagę nad kodem, prywatność, budżet, walidację cytatu i zachowanie na błędzie/429. Zaznacz adaptację rynku wyłącznie, gdy faktycznie zbadano konkurencję.
4. **Powiązania i ryzyka** — aktualność danych, wpływ na dokumentację, mapę/listę, kosztorys, terminy, status, uprawnienia, konflikty i dane użytkownika.
5. **Kryteria akceptacji** — mierzalny efekt (np. kliknięcia, liczba odczytów, liczba błędnych rozpoznań), prawidłowy, błędny, brzegowy oraz niepełny przypadek; brak danych nie jest sukcesem.
6. **Testy** — identyfikowalna komenda, rzeczywiste wyniki, regresje, weryfikacja interfejsu 1440/1280/390/320 px, klawiatura/dotyk i dostępność; osobno fixtures i produkcja.
7. **Publikacja** — dokładny SHA, PR, pełna bramka lokalna, CI dla head i main, rzeczywiste wdrożenie na aliasie, odczyt po publikacji; plan wycofania w razie regresji.

## Bramka przed scaleniem

- [ ] Jedno rozwiązanie i jedno źródło prawdy, brak zbędnych kafli i funkcji; tylko TenderLoop.
- [ ] Reguły kosztów, źródeł, prywatności, terminów, zakresu i decyzji zachowane.
- [ ] Rzeczywiste przypadki oraz testy regresji pozytywne/negatywne/niepełne/graniczne; brak niejawnych domysłów.
- [ ] `npm test -- --reporter=dot --maxWorkers=2`; `npm run test:migrations`; `npm run typecheck`; `npm run lint`; `npm run check:hygiene`; `npm run check:stability`; `npm run build:app` zaliczone.
- [ ] Przegląd zachowania na 1440, 1280, 390, 320 px, bez utraty danych i nieuzasadnionego globalnego overflow; podstawowe ścieżki, fokus i czytelność.
- [ ] Dokładne CI push i pull_request dla tego samego head; wyjaśnij istniejące ostrzeżenia.

## Bramka po scaleniu

- [ ] Właściwe SHA i drzewo plików; pełne CI main, kontrola security.
- [ ] Vercel produkcja READY dla SHA i aktualny alias; rzeczywisty odczyt w punkcie wejścia użytkownika, test autoryzacji.
- [ ] Pomiar efektu przed/po i status danych: z potwierdzonym dowodem vs nadal nieustalone.
- [ ] Otwarte ograniczenie (np. źródło nie ujawnia kwoty, stale cache dostawcy, brak licencji) przedstawione wprost; dalszy krok, bez prezentowania częściowego wyniku jako pełnego sukcesu.
- [ ] Raport końcowy: zmiany, wyniki, dowód publikacji i ograniczenia. Po potwierdzeniu brak zbędnych komunikatów.

Nie zmieniaj globalnych reguł repo ani innych modułów dla tej checklisty.
