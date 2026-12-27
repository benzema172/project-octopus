# TenderLoop — standard pracy projektowej

Te instrukcje dotyczą wyłącznie modułu **Przetargi / TenderLoop**, w tym jego komponentów, logiki, API, testów, migracji i dokumentacji. Nie narzucają zmian pozostałym modułom Project Octopus.

Przed każdą zmianą TenderLoop przeczytaj [Standard rozwoju TenderLoop v1.0](docs/tenderloop-standard.md) oraz stosuj [definicję ukończenia i szablon przeglądu](docs/tenderloop-release-checklist.md).

- Najpierw potwierdź przyczynę i źródło prawdy, potem wybierz najprostsze rozwiązanie. Projektuj od czynności użytkownika, nie od liczby funkcji.
- Używaj AI tylko gdy daje mierzalną przewagę nad regułami deterministycznymi, z dowodami, limitami, kontrolą uprawnień i bez płatnego fallbacku. Nie przedstawiaj niepotwierdzonych danych jako faktów.
- Zachowaj uzgodniony promień skanowania 60 km od Wągrowca i harmonogram źródeł, wybór udziału/analizy przez człowieka, dokładnie trzy warianty kosztorysu oraz prywatność danych.
- Nie rozbijaj informacji na zbędne kafle. Każda nowa kontrolka ma rzeczywiste działanie, stan błędu i uzasadnienie. Sprawdzaj 1440, 1280, 390 i 320 px.
- Publikuj po pełnych testach i rzeczywistym sprawdzeniu wersji produkcyjnej. Nie nazywaj funkcji gotową, gdy wdrożenie, dane, uprawnienia lub zachowanie użytkowe są niepotwierdzone.
- Każde ograniczenie źródła, licencji, kosztu lub infrastruktury zapisz jako ograniczenie; nie obchodź go ani nie uzupełniaj danych sztucznie.
