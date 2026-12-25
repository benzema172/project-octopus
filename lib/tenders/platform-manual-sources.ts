export const PLATFORM_MANUAL_SOURCES={
 oneplace:{label:"OnePlace / Marketplanet",home:"https://oneplace.marketplanet.pl/",docs:"https://oneplace.marketplanet.pl/pl/cennik",state:"commercial_api",explanation:"Integrację API oferuje pakiet komercyjny Enterprise; nie uruchamiamy bezpłatnego automatycznego adaptera."},
 propublico:{label:"e-ProPublico",home:"https://e-propublico.pl/",docs:"https://propublico.pl/o-programie/funkcje-uzytkowe/integracje/",state:"unverified_public_api",explanation:"Opis REST dotyczy wymiany danych programu zamawiającego, nie publicznej wyszukiwarki postępowań. Brak zweryfikowanego dozwolonego API automatycznego skanu."}
} as const;
export type PlatformManualSource=keyof typeof PLATFORM_MANUAL_SOURCES;
