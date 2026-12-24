# TenderLoop: odzyskiwanie ogłoszeń TED po niepełnym skanie

To **lokalny, tylko do odczytu** tryb awaryjny dla operatora, nie nowy skaner
produkcyjny, integracja API, automatyczny import ani harmonogram. Nie wymaga
klucza API, połączenia z bazą Octopusa ani uruchamiania serwera. Nie obchodzi
limitów Search API: używa już pobranego oficjalnego pakietu dziennego XML.

## Uruchomienie

1. Sprawdź najpierw wynik istniejącego wieczornego skanu i rzeczywiste wydanie
   OJ S. W dni bez wydania nie twórz fikcyjnego okna archiwum.
2. Pobierz dany pakiet **raz** z oficjalnego [katalogu TED](https://ted.europa.eu/en/simap/xml-bulk-download),
   tylko gdy to potrzebne dla odzyskania braków. Format i bezpośrednie linki:
   [TED Developer Docs](https://docs.ted.europa.eu/ODS/latest/reuse/download-direct.html).
   Zachowaj źródło i plik poza publicznym repozytorium.
3. Na komputerze z Node 24 i zainstalowanymi zależnościami projektu wykonaj np.:

   ```sh
   node scripts/tender-ted-archive-review.mjs S249.tar.gz 2026-12-23 249/2026 > review.json
   ```

   Poprawne wyjście to JSON, błędne kończy się kodem różnym od zera; nie używaj
   częściowego raportu. SHA-256 dotyczy bajtów archiwum, a nie podpisu zaufanego
   wydawcy. Autentyczność wymaga pobrania z oficjalnego źródła HTTPS.

## Co sprawdza

- Spójność daty wydania, numeru gazety, nazwy katalogu/plików, numeru publikacji.
- Strumieniowy TAR/GZIP, suma kontrolna nagłówka, unikalne wpisy i zakończenie
  archiwum, bez wypakowywania plików; XML UTF-8 bez DTD, zgodne przestrzenie nazw.
  Limity: 40 MB skompresowane, 400 MB rozpakowane, 24 MB/XML, 8000 wpisów,
  głębokość 96, 60 s przetwarzania archiwum. Odmowa przy nieobsługiwanej strukturze.
- Zlicza wszystkie zweryfikowane współczesne eForms w paczce. Jeden uszkodzony
  wpis unieważnia raport; to nie jest potwierdzenie kompletności całego TED.
- Wyłącznie ogłoszenia konkurencyjne i zmiany w ośmiu NUTS miejsc wykonania
  przecinających 60 km od Wągrowca. NUTS zamawiającego nie jest miejscem robót.
- Stosuje ten sam klasyfikator branż i rejestr miejscowości PRNG co TenderLoop;
  niepełne miejsca części/obszary pozostają do weryfikacji. Nie geokoduje przez
  zewnętrzne API. Przekroczony/nieznany promień lub branża są jawne.
- Termin tylko przy zgodnych, jednoznacznych terminach wszystkich części z
  poprawną strefą czasową; kwota PLN jest wartością szacunkową, nie budżetem.
  Opisy są ograniczonym podglądem, nie kompletnym SWZ.

## Uzgodnienie wyniku z bazą

Każdy wynik ma numer wydrukowany i kanoniczny (bez początkowych zer), URL
ogłoszenia, numer poprzednika (jeśli dokładnie podany), UUID procedury oraz datę.
Nie wstawiaj automatycznie żadnego wiersza. Zwykłe „Dodaj postępowanie ręcznie” tworzy odrębny identyfikator manual i nie stanowi uzgodnienia źródła TED; nie używaj go jako automatycznego importu odzyskanych ogłoszeń. Najpierw porównaj rzeczywiste rekordy
w rejestrze, uwzględniając obie formy numeru i UUID, nie sam tytuł.

- `review_original` – zweryfikuj oryginał, aktywny termin, rzeczywiste miejsce
  i istniejącą sprawę; ewentualny zapis w ramach normalnego procesu.
- `reconcile_change` – odszukaj i porównaj oryginał, poprzednie zmiany i
  aktualną rewizję. Zmiana nie jest nowym postępowaniem. W przypadku braku
  oryginału nie dodawaj jej jako nowej pozycji. Nie zmieniaj statusu udziału.
- `verify_worksite` – nie dodawaj do lokalnych wyników bez potwierdzenia.
- `outside_radius` lub `outside_industry` – nie dodawaj do nowych lokalnych
  propozycji; istniejąca obserwacja zaakceptowanego postępowania pozostaje.

Brak NUTS wykonania lub niepasujący NUTS oznacza brak kandydata w tym trybie;
to nie pełne pokrycie. Nie obsługuje dotychczasowego formatu TED sprzed eForms.
Pakiet obejmuje całą UE, ale raport kandydatów ogranicza się do powyższego zakresu.
Nie służy do automatycznego wgrywania dużych plików na Vercel. Nie zwiększaj
częstotliwości skanowania BZP/TED/BIP ani Open Nexus.

## Dokładny zapis jednej odzyskanej publikacji w aplikacji (V63)

W zakładce **Skanowanie źródeł → Odzyskaj pojedyncze ogłoszenie TED z
archiwum** operator uprawniony do zapisu podaje numer oryginalnego ogłoszenia
i opcjonalnie numer **jednej, bezpośrednio powiązanej zmiany**. Serwer odczytuje
wyłącznie oficjalne XML tych numerów (bez Search API, bez przekierowań, do 2 MB
na plik i 10 s na pobranie), weryfikuje tożsamość, datę, UUID, miejsca wykonania,
branżę, jednoznaczne terminy i zapisany lokalny promień maks. 60 km.
Przy wyraźnej akceptacji ponownie weryfikuje te dwa pliki i ich skróty oraz
wersję profilu. Zmiana treści wymaga nowego podglądu. Istniejący rekord lub
kolejka weryfikacji nie są nadpisywane; zapis oryginału i zdarzenia źródłowe
stanowią jedną transakcję. Numer z zerami i bez nich nie tworzy duplikatu.
Nie jest to przeszukanie pełnego łańcucha zmian; zmiana wskazująca inną
zmianę, wiele miejsc, brak terminu, graniczna lokalizacja lub inny profil
wymagają ręcznego uzgodnienia. Nie składa oferty i nie zmienia statusu udziału.
