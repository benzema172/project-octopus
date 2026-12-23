# Verified BZP value indicators

## Immediate reliable source
A deduplicated local audit of 87 original public BZP contract notices found 7
with explicit section IV field 4.1.5 Wartość zamówienia in PLN and both separate
proceedings/partial bids marked No. This is a sample, not market coverage.
The statutory definition in [Pzp art. 28 / UZP commentary](https://ekomentarzpzp.uzp.gov.pl/prawo-zamowien-publicznych/art-28)
excludes VAT. Thus the original exact field can be recorded as official estimated
value, net, not funding budget or awarded price. Reject missing, conflicting,
partial, foreign-currency, and free-text values. No additional provider request.

## Potential future procurement-plan estimate, not the same metric
70/87 sampled originals contained an exact number/version in field 2.9 and one
plan position in 2.10. The plan is publicly posted, and by
[art. 23 / UZP commentary](https://ekomentarzpzp.uzp.gov.pl/prawo-zamowien-publicznych/art-23)
its orientation amount is only an approximate prospective value. The
[2020 plan form regulation, Dz.U. 2020 poz. 2362](https://dziennikustaw.gov.pl/D2020000236201.pdf#page=3)
requires tax-exclusive amount in column 5. The public official PDF shape is
visible, for example [BZP plan 2026/BZP 00001722/11/P](https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetTenderPlanFile?bzpNoticeNumber=2026%2FBZP+00001722%2F11%2FP#page=26).
The documented public BZP notice API does not enumerate plan notice types; the
separate PP API [integration materials](https://ezamowienia.gov.pl/pl/integracja/)
requires system/user authorization. One exact linked plan PDF request for
2026/BZP 00051981/11/P was unavailable through the web lookup; no retry.
Do not enable undocumented automatic plan requests or claim verified plan
value until actual linked version and unique position with exact scope/title,
currency, date, and buyer identity are proven. In general one plan item spans
multiple later contracts/stages or changes; do not assume same scope. A future
separate evidence type should say "planowana wartość orientacyjna netto –
nie budżet przetargu", show version/position/publication date and source,
and never overwrite official procedure or user-entered values.

## Budget and award
Budget funding disclosure is not guaranteed before the tender submission
deadline; it is due by opening, see [art. 222](https://ekomentarzpzp.uzp.gov.pl/prawo-zamowien-publicznych/art-222).
Award/contract data appear after proceedings; [art. 309](https://ekomentarzpzp.uzp.gov.pl/prawo-zamowien-publicznych/art-309).
Neither historic contract price, insurance, bond, EU threshold, wadium,
buyer HQ nor project financing reliably establishes a live tender value.
The UI should leave an unknown dollar tier unknown absent documentary evidence.
