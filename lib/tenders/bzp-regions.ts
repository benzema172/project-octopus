/** Official SL.MT.007 dictionary, organization (buyer) province only.
 * https://ezamowienia.gov.pl/pl/integracja/ – Appendix 3.
 * Never infer the construction location from this value.
 */
export const BZP_PROVINCES={PL02:"dolnośląskie",PL04:"kujawsko-pomorskie",PL06:"lubelskie",PL08:"lubuskie",PL10:"łódzkie",PL12:"małopolskie",PL14:"mazowieckie",PL16:"opolskie",PL18:"podkarpackie",PL20:"podlaskie",PL22:"pomorskie",PL24:"śląskie",PL26:"świętokrzyskie",PL28:"warmińsko-mazurskie",PL30:"wielkopolskie",PL32:"zachodniopomorskie"} as const;
export type BzpProvince=keyof typeof BZP_PROVINCES;
export function isBzpProvince(value:unknown):value is BzpProvince{return typeof value==="string"&&Object.prototype.hasOwnProperty.call(BZP_PROVINCES,value);}
export const REGIONAL_WINDOW_DAYS=14;
