/** Verified NUTS 2024 statistical subdivision -> administrative counties.
 * Only use for TED BT-5071 place-of-performance fields, never organization NUTS.
 * Factual county membership from GUS statistical yearbooks (2024/25):
 * https://poznan.stat.gov.pl/files/gfx/poznan/pl/defaultaktualnosci/752/2/20/1/rocz_wlkp_2024.pdf#page=11
 * https://publikacje.new.stat.gov.pl/file/202980/download?token=yhBRNmeI#page=10
 * https://warszawa.stat.gov.pl/files/gfx/warszawa/pl/defaultaktualnosci/752/4/24/1/rocznik_woj_maz_2024_internet.pdf#page=10
 * https://szczecin.stat.gov.pl/files/gfx/szczecin/pl/defaultstronaopisowa/1292/1/1/rocznik_statystyczny_wojewodztwa_zachodniopomorskiego_2025.pdf#page=12
 * https://zielonagora.stat.gov.pl/files/gfx/zielona-gora/pl/defaultstronaopisowa/897/1/1/00_5_podzial_administracyjny_2.pdf#page=2
 * https://bialystok.stat.gov.pl/files/gfx/bialystok/pl/defaultaktualnosci/752/7/22/1/rocznik_statystyczny_wojewodztwa_podlaskiego_2025.pdf#page=11
 * https://rzeszow.stat.gov.pl/download/gfx/rzeszow/pl/defaultaktualnosci/752/5/21/1/rocznik_2024_pl.pdf#page=12
 * Unlisted codes fall back to NUTS2 province only (never guess counties).
 */
export const NUTS_COUNTIES:Readonly<Record<string,readonly string[]>>={
 PL411:["chodzieski","czarnkowsko-trzcianecki","pilski","wągrowiecki","złotowski"],
 PL414:["gnieźnieński","kolski","koniński","słupecki","turecki","wrzesiński","Konin"],PL415:["Poznań"],
 PL416:["jarociński","kaliski","kępiński","krotoszyński","ostrowski","ostrzeszowski","pleszewski","Kalisz"],
 PL417:["gostyński","grodziski","kościański","leszczyński","międzychodzki","nowotomyski","rawicki","wolsztyński","Leszno"],
 PL418:["obornicki","poznański","szamotulski","średzki","śremski"],
 PL613:["bydgoski","toruński","Bydgoszcz","Toruń"],PL616:["brodnicki","chełmiński","golubsko-dobrzyński","grudziądzki","rypiński","wąbrzeski","Grudziądz"],
 PL617:["inowrocławski","mogileński","nakielski","żniński"],PL618:["sępoleński","świecki","tucholski"],PL619:["aleksandrowski","lipnowski","radziejowski","włocławski","Włocławek"],
 PL911:["Warszawa"],PL912:["legionowski","miński","otwocki","wołomiński"],PL913:["grodziski","nowodworski","piaseczyński","pruszkowski","warszawski zachodni"],
 PL921:["białobrzeski","kozienicki","lipski","przysuski","radomski","szydłowiecki","zwoleński","Radom"],PL922:["ciechanowski","mławski","płoński","pułtuski","żuromiński"],PL923:["gostyniński","płocki","sierpecki","Płock"],
 PL924:["makowski","ostrołęcki","ostrowski","przasnyski","wyszkowski","Ostrołęka"],PL925:["garwoliński","łosicki","siedlecki","sokołowski","węgrowski","Siedlce"],PL926:["grójecki","sochaczewski","żyrardowski"],
 PL424:["Szczecin"],PL426:["białogardzki","kołobrzeski","koszaliński","sławieński","Koszalin"],PL427:["choszczeński","drawski","łobeski","myśliborski","pyrzycki","szczecinecki","świdwiński","wałecki"],PL428:["goleniowski","gryficki","gryfiński","kamieński","policki","stargardzki","Świnoujście"],
 PL431:["gorzowski","międzyrzecki","słubicki","strzelecko-drezdenecki","sulęciński","Gorzów Wielkopolski"],PL432:["krośnieński","nowosolski","świebodziński","wschowski","zielonogórski","żagański","żarski","Zielona Góra"],
 PL841:["białostocki","sokólski","Białystok"],PL842:["bielski","hajnowski","kolneński","łomżyński","siemiatycki","wysokomazowiecki","zambrowski","Łomża"],PL843:["augustowski","grajewski","moniecki","sejneński","suwalski","Suwałki"],
 PL821:["bieszczadzki","brzozowski","jasielski","krośnieński","leski","sanocki","Krosno"],PL822:["jarosławski","lubaczowski","przemyski","przeworski","Przemyśl"],PL823:["kolbuszowski","łańcucki","ropczycko-sędziszowski","rzeszowski","strzyżowski","Rzeszów"],PL824:["dębicki","leżajski","mielecki","niżański","stalowowolski","tarnobrzeski","Tarnobrzeg"],
};
