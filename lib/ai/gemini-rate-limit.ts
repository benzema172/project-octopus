export type GeminiRateLimitInfo = {
  retryAfterMs: number;
  retryAt: string;
  rawMessage: string;
};

const DEFAULT_RETRY_MS = 60_000;
const MIN_RETRY_MS = 5_000;
const MAX_JS_DATE_MS=8.64e15;
const INVALID_LONG_DELAY_MS=24*60*60*1000;

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "";
}

function clampRetry(milliseconds:number,now=Date.now()) {
  if (!Number.isFinite(milliseconds)||milliseconds<=0) return DEFAULT_RETRY_MS;
  // Respect long valid provider cooldowns, not an arbitrary five-minute cap.
  // An unrepresentable date cannot be a legitimate timestamp; fail conservatively.
  if(milliseconds>MAX_JS_DATE_MS-now)return INVALID_LONG_DELAY_MS;
  return Math.max(MIN_RETRY_MS,Math.ceil(milliseconds));
}
function retryAfterHeaderMs(value:string|null,now:number){
  const raw=value?.trim()??"";
  if(/^\d+(?:\.\d+)?$/.test(raw)){const seconds=Number(raw);return Number.isFinite(seconds)?seconds*1000:0;}
  if(!/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(raw))return 0;
  const time=Date.parse(raw);return Number.isFinite(time)?Math.max(0,time-now):0;
}
async function boundedErrorBody(response:Response){
  if(!response.body)return "";
  const reader=response.body.getReader(),decoder=new TextDecoder();let total=0,text="";
  try{while(total<16384){const part=await reader.read();if(part.done)break;const bytes=part.value.subarray(0,16384-total);total+=bytes.length;text+=decoder.decode(bytes,{stream:true});}return text+decoder.decode();}
  catch{return text;}finally{await reader.cancel().catch(()=>undefined);reader.releaseLock();}
}
const PACIFIC_DAY=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"});
function civilParts(timestamp:number){
 const fields=Object.fromEntries(PACIFIC_DAY.formatToParts(new Date(timestamp)).map(x=>[x.type,x.value]));
 return {year:Number(fields.year),month:Number(fields.month),day:Number(fields.day),hour:Number(fields.hour)};
}
/** Google documents daily quota resets at midnight Pacific. Only use this
 * longer schedule for a structured daily QuotaFailure, not a generic 429. */
export function dailyGeminiQuotaDelay(body:string,now:number){
 try{
  const payload=JSON.parse(body) as {error?:{details?:Array<{"@type"?:string;violations?:Array<{quotaId?:string;quotaMetric?:string}>}>}};
  const daily=payload.error?.details?.some(d=>d["@type"]==="type.googleapis.com/google.rpc.QuotaFailure"&&Array.isArray(d.violations)&&d.violations.some(v=>[v.quotaId,v.quotaMetric].some(k=>typeof k==="string"&&/per[_-]?day/i.test(k))));
  if(!daily)return 0;
  const today=civilParts(now),tomorrow=new Date(Date.UTC(today.year,today.month-1,today.day+1));
  for(const utcHour of [7,8]){
   const candidate=Date.UTC(tomorrow.getUTCFullYear(),tomorrow.getUTCMonth(),tomorrow.getUTCDate(),utcHour);
   const p=civilParts(candidate);
   if(p.year===tomorrow.getUTCFullYear()&&p.month===tomorrow.getUTCMonth()+1&&p.day===tomorrow.getUTCDate()&&p.hour===0&&candidate>now)return candidate-now+120000;
  }
  return 26*60*60*1000;
 }catch{return 0;}
}
/** Convert quota responses to a sanitized error for the durable queue, retaining
 * provider Retry-After or RetryInfo but never logging the response body. */
export async function geminiQuotaError(response:Response,label:string,now=Date.now()){
  const body=await boundedErrorBody(response);
  const delay=Math.max(retryAfterHeaderMs(response.headers.get("retry-after"),now),(secondsFromMessage(body)??0)*1000,dailyGeminiQuotaDelay(body,now));
  return new Error(`${label}: HTTP 429 retryDelay: ${Math.ceil(clampRetry(delay,now)/1000)}s`);
}

function secondsFromMessage(message: string) {
  const candidates = [
    /"retryDelay"\s*:\s*"([0-9.]+)s"/i,
    /retryDelay[^0-9]*([0-9.]+)s/i,
    /retry\s+(?:in|after)\s+([0-9.]+)\s*s/i,
    /spr[oó]buj ponownie za\s+([0-9.]+)\s*s/i
  ];
  for (const pattern of candidates) {
    const match = message.match(pattern);
    if (!match?.[1]) continue;
    const seconds = Number(match[1]);
    if (Number.isFinite(seconds) && seconds > 0) return seconds;
  }
  return null;
}

export function geminiRateLimitInfo(error: unknown, now = Date.now()): GeminiRateLimitInfo | null {
  const message = errorMessage(error);
  if (!message) return null;
  const normalized = message.toLowerCase();
  const rateLimited = normalized.includes("http 429")
    || normalized.includes("resource_exhausted")
    || normalized.includes("quota exceeded")
    || normalized.includes("rate limit");
  if (!rateLimited) return null;

  const seconds = secondsFromMessage(message);
  const retryAfterMs = clampRetry(seconds == null ? DEFAULT_RETRY_MS : seconds * 1000,now);
  return {
    retryAfterMs,
    retryAt: new Date(now + retryAfterMs).toISOString(),
    rawMessage: message
  };
}

export function geminiRateLimitMessage(info: GeminiRateLimitInfo) {
  const seconds = Math.max(1, Math.ceil(info.retryAfterMs / 1000));
  return `Limit Gemini jest chwilowo wykorzystany. Analiza pozostaje w kolejce i może zostać wznowiona automatycznie za około ${seconds} s.`;
}

export function millisecondsUntil(value: string | null | undefined, now = Date.now()) {
  if (!value) return 0;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return 0;
  return Math.max(0, timestamp - now);
}

export function wait(milliseconds: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, milliseconds)));
}
