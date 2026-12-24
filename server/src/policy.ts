import { opening, parseBooking, type Booking } from './reschedule.ts';

export const languages = ['en', 'hinglish', 'hi', 'ta'] as const;
export type Language = typeof languages[number];
export const languageOf = (value?: string | null): Language => {
  const name = value?.toLowerCase();
  return languages.find(lang => lang === name) ?? ({ hindi: 'hi', tamil: 'ta', english: 'en' } as const)[name as 'hindi' | 'tamil' | 'english'] ?? 'en';
};
type Copy = [string, string, string, string];
const copy = {
  slot: [opening, 'Delivery ke liye aapse contact nahi hua. Dobara kab try karein? Din aur slot batayein, jaise kal subah.', 'डिलीवरी के लिए आपसे संपर्क नहीं हो पाया। दोबारा किस दिन और समय आएँ? जैसे कल सुबह।', 'டெலிவரிக்காக உங்களைத் தொடர்புகொள்ள முடியவில்லை. மீண்டும் எந்த நாளில், எந்த நேரத்தில் முயற்சிக்கலாம்? உதாரணம்: நாளை காலை.'],
  future: ['When should we try delivery again? Tell us one day and slot.', 'Delivery dobara kis din aur slot mein karein?', 'डिलीवरी दोबारा किस दिन और समय करें?', 'மீண்டும் எந்த நாளில், எந்த நேரத்தில் டெலிவரி செய்யலாம்?'],
  address: ['Please give the house or flat and street, landmark, city, and six-digit pincode. Separate the four fields with semicolons.', 'House/flat aur street, landmark, city aur 6-digit pincode batayein. Har field ke beech semicolon lagayein.', 'मकान या फ़्लैट और सड़क; पहचान की जगह; शहर; और छह अंकों का पिनकोड बताएं।', 'வீடு அல்லது குடியிருப்பு, தெரு; அடையாள இடம்; நகரம்; ஆறு இலக்க அஞ்சல் குறியீடு ஆகியவற்றைத் தெரிவிக்கவும்.'],
  cod: ['Would you like a new delivery slot or to switch to prepaid? We never collect payment in this chat.', 'Naya delivery slot chahiye ya prepaid? Chat mein payment nahi lete.', 'नया डिलीवरी समय चाहिए या प्रीपेड में बदलना है? हम चैट में भुगतान नहीं लेते।', 'புதிய டெலிவரி நேரமா, முன்பண முறைக்கு மாற வேண்டுமா? இந்த உரையாடலில் பணம் வசூலிக்க மாட்டோம்.'],
  refusal: ['Would you like us to retry delivery or return the shipment?', 'Delivery dobara try karein ya parcel return karein?', 'डिलीवरी दोबारा करें या पार्सल वापस भेजें?', 'டெலிவரியை மீண்டும் முயற்சிக்கலாமா, அல்லது பார்சலைத் திருப்பி அனுப்பலாமா?'],
  generic: ['How can we help with the missed delivery? You can request a new day and slot, correct the address, switch to prepaid, or request a return.', 'Missed delivery mein kaise madad karein? Naya slot, address correction, prepaid ya return bata sakte hain.', 'छूटी हुई डिलीवरी में कैसे मदद करें? नया समय, पता सुधार, प्रीपेड या वापसी में से बताएं।', 'தவறிய டெலிவரிக்கு எவ்வாறு உதவலாம்? புதிய நேரம், முகவரி திருத்தம், முன்பணம் அல்லது திருப்பி அனுப்புதல் பற்றி தெரிவிக்கலாம்.'],
  pin: ['That pincode isn’t serviceable. Please send a different six-digit pincode. The other fields were kept.', 'Woh pincode serviceable nahi hai. Doosra 6-digit pincode bhejein. Baaki fields rakhe hain.', 'उस पिनकोड पर डिलीवरी नहीं हो सकती। दूसरा छह अंकों का पिनकोड भेजें। बाकी जानकारी रख ली है।', 'அந்த அஞ்சல் குறியீட்டுக்கு டெலிவரி இல்லை. வேறொரு ஆறு இலக்கக் குறியீட்டை அனுப்பவும். மற்ற விவரங்கள் சேமிக்கப்பட்டுள்ளன.'],
  pinWait: ['I couldn’t check serviceability. Nothing was changed. Please resend the pincode to try again.', 'Serviceability check nahi ho paya. Koi badlav nahi hua. Pincode phir bhejein.', 'पिनकोड की जाँच नहीं हो सकी। कोई बदलाव नहीं हुआ। पिनकोड फिर भेजें।', 'அஞ்சல் குறியீட்டைச் சரிபார்க்க முடியவில்லை. எதுவும் மாறவில்லை. குறியீட்டை மீண்டும் அனுப்பவும்.'],
  addressConfirm: ['Please reply yes to confirm the corrected address, or send corrected fields.', 'Address confirm karne ke liye haan bolein, ya sahi fields bhejein.', 'सुधारा हुआ पता स्वीकार करने के लिए हाँ कहें या सही विवरण भेजें।', 'திருத்திய முகவரியை உறுதிசெய்ய ஆம் எனப் பதிலளிக்கவும் அல்லது சரியான விவரங்களை அனுப்பவும்.'],
  prepaidConfirm: ['Should I switch this shipment to prepaid? Reply yes to confirm. Do not share payment details here.', 'Is shipment ko prepaid kar dein? Confirm karne ke liye haan bolein. Payment details mat bhejein.', 'क्या यह शिपमेंट प्रीपेड में बदल दूँ? पुष्टि के लिए हाँ कहें। भुगतान की जानकारी यहाँ न भेजें।', 'இந்த பார்சலை முன்பண முறைக்கு மாற்றலாமா? உறுதியளிக்க ஆம் எனப் பதிலளிக்கவும். பண விவரங்களை இங்கே அனுப்ப வேண்டாம்.'],
  wrongOrder: ['I haven’t requested a return. If you did not order this shipment and want it returned, please confirm.', 'Abhi return nahi kiya. Agar aapne order nahi kiya aur return chahte hain, to confirm karein.', 'अभी वापसी नहीं की गई है। अगर आपने यह ऑर्डर नहीं किया और इसे वापस भेजना चाहते हैं, तो पुष्टि करें।', 'இன்னும் திருப்பி அனுப்பக் கோரவில்லை. நீங்கள் இதை ஆர்டர் செய்யவில்லை, திருப்பி அனுப்ப விரும்பினால் உறுதிசெய்யவும்.'],
  clarify: ['Please tell me one clear next step. A date and slot, a corrected address, prepaid, or a return.', 'Ek saaf choice batayein: din aur slot, sahi address, prepaid ya return.', 'कृपया एक विकल्प स्पष्ट करें: दिन और समय, सही पता, प्रीपेड या वापसी।', 'ஒரு தெளிவான தேர்வைத் தெரிவிக்கவும்: நாள் மற்றும் நேரம், சரியான முகவரி, முன்பணம் அல்லது திருப்பி அனுப்புதல்.'],
  dayInvalid: ['Choose today through three days from today (IST), excluding Sunday, and one slot.', 'Aaj se agle teen din ke andar (IST) ek slot chunen; Sunday nahi.', 'आज से अगले तीन दिनों के भीतर (IST), रविवार छोड़कर, एक दिन और समय चुनें।', 'இன்று முதல் அடுத்த மூன்று நாட்களுக்குள் (IST), ஞாயிறு தவிர, ஒரு நாள் மற்றும் நேரத்தைத் தேர்வுசெய்யவும்.'],
  money: ['I can’t offer refunds or discounts in this chat. I can help with delivery or a return.', 'Is chat mein refund ya discount nahi de sakte. Delivery ya return mein madad kar sakte hain.', 'इस चैट में रिफ़ंड या छूट नहीं दे सकते। डिलीवरी या वापसी में मदद कर सकते हैं।', 'இந்த உரையாடலில் பணத்தைத் திருப்பித் தரவோ தள்ளுபடி அளிக்கவோ முடியாது. டெலிவரி அல்லது திருப்பி அனுப்ப உதவலாம்.'],
  off: ['I can only help with this delivery. Would you like a new slot or another delivery option?', 'Main sirf is delivery mein madad kar sakta hoon. Naya slot ya doosra delivery option chahiye?', 'मैं सिर्फ़ इस डिलीवरी में मदद कर सकता हूँ। नया समय या कोई दूसरा विकल्प चाहिए?', 'இந்த டெலிவரிக்கு மட்டுமே உதவ முடியும். புதிய நேரம் அல்லது வேறு டெலிவரி விருப்பம் வேண்டுமா?'],
  abuse: ['I’m closing this chat. Please contact customer support if you still need help.', 'Yeh chat band kar rahe hain. Madad chahiye to customer support se sampark karein.', 'यह चैट बंद की जा रही है। मदद के लिए ग्राहक सहायता से संपर्क करें।', 'இந்த உரையாடலை முடிக்கிறோம். உதவி தேவைப்பட்டால் வாடிக்கையாளர் ஆதரவைத் தொடர்புகொள்ளவும்.'],
  stopped: ['You won’t receive further messages from this chat.', 'Is chat se ab aur messages nahi aayenge.', 'इस चैट से अब और संदेश नहीं आएँगे।', 'இந்த உரையாடலில் இனி செய்திகள் வராது.'],
  reminder: ['Do you still need help with your missed delivery? Reply here to let us know.', 'Missed delivery mein ab bhi madad chahiye? Yahan jawab dein.', 'क्या छूटी हुई डिलीवरी में अब भी मदद चाहिए? यहाँ जवाब दें।', 'தவறிய டெலிவரிக்கு இன்னும் உதவி வேண்டுமா? இங்கே பதிலளிக்கவும்.'],
  pending: ['I haven’t confirmed your booking yet. Please check back for an update.', 'Request abhi confirm nahi hui. Status dobara check karein.', 'अनुरोध की अभी पुष्टि नहीं हुई है। कृपया बाद में स्थिति देखें।', 'கோரிக்கை இன்னும் உறுதிசெய்யப்படவில்லை. சிறிது நேரம் கழித்துச் சரிபார்க்கவும்.'],
  rejected: ['The delivery system did not accept the request. No change was confirmed.', 'Delivery system ne request accept nahi ki. Koi badlav confirm nahi hua.', 'डिलीवरी सिस्टम ने अनुरोध स्वीकार नहीं किया। किसी बदलाव की पुष्टि नहीं हुई।', 'டெலிவரி அமைப்பு கோரிக்கையை ஏற்கவில்லை. எந்த மாற்றமும் உறுதியாகவில்லை.'],
  addressDone: ['The delivery system accepted the address correction. This did not schedule a new attempt.', 'Delivery system ne address correction accept kiya. Naya attempt schedule nahi hua.', 'डिलीवरी सिस्टम ने पता सुधार स्वीकार किया। नई डिलीवरी तय नहीं हुई है।', 'டெலிவரி அமைப்பு முகவரி திருத்தத்தை ஏற்றது. புதிய டெலிவரி முயற்சி திட்டமிடப்படவில்லை.'],
  prepaidDone: ['The prepaid request was accepted and the delivery system generated a payment link. Payment is not confirmed.', 'Prepaid request accept hui aur delivery system ne payment link banaya. Payment confirm nahi hui.', 'प्रीपेड अनुरोध स्वीकार हुआ और भुगतान लिंक बना। भुगतान की पुष्टि नहीं हुई है।', 'முன்பணக் கோரிக்கை ஏற்கப்பட்டு கட்டண இணைப்பு உருவாக்கப்பட்டது. பணம் செலுத்தப்பட்டது உறுதியாகவில்லை.'],
  rtoDone: ['The delivery system accepted the return request. The shipment has not necessarily been returned yet.', 'Delivery system ne return request accept ki. Parcel abhi return ho gaya ho, yeh confirm nahi hai.', 'डिलीवरी सिस्टम ने वापसी का अनुरोध स्वीकार किया। पार्सल अभी वापस पहुँचा हो, यह पुष्टि नहीं है।', 'திருப்பி அனுப்பும் கோரிக்கையை டெலிவரி அமைப்பு ஏற்றது. பார்சல் ஏற்கெனவே திரும்பிவிட்டதாக உறுதி இல்லை.'],
  handoff: ['The delivery desk can help with this request.', 'Delivery desk is request mein madad kar sakti hai.', 'डिलीवरी सहायता टीम इस अनुरोध में मदद कर सकती है।', 'இந்தக் கோரிக்கைக்கு டெலிவரி உதவிக் குழு உதவலாம்.'],
} satisfies Record<string, Copy>;
export type CopyKey = keyof typeof copy;
export const say = (key: CopyKey, lang: Language) => copy[key][languages.indexOf(lang)];
export const openingFor = (reason: string, lang: Language) => say(({ CUSTOMER_NOT_REACHABLE: 'slot', FUTURE_DELIVERY_REQUESTED: 'future', ADDRESS_ISSUE: 'address', COD_NOT_READY: 'cod', CUSTOMER_REFUSED: 'refusal', NOT_ORDERED: 'refusal' } as Record<string, CopyKey>)[reason] ?? 'generic', lang);

export type Address = { line1: string; landmark: string; city: string; pincode: string };
export type AddressDraft = Partial<Address>;
export type Action = 'reattempt' | 'address' | 'payment-mode' | 'rto' | 'opt-out';
export type Effect = { action: 'reattempt'; body: Booking & { note: string } } | { action: 'address'; body: Address } |
  { action: 'payment-mode'; body: { mode: 'prepaid' } } | { action: 'rto'; body: { reason: string } } | { action: 'opt-out'; body: Record<string, never> };
export type Proposal = { kind: 'address'; draft: AddressDraft; awaiting: boolean } | { kind: 'prepaid' | 'wrong_order' };
export type Decision = { effect: Effect } | { address: Address; confirmed: boolean } |
  { copy: CopyKey; proposal?: Proposal | null; end?: 'closed' | 'needs_ops'; redirected?: boolean };

const latin = (text: string) => text.normalize('NFC').toLowerCase().trim().replace(/[.!?।！]+$/u, '').replace(/\s+/gu, ' ');
const preferences = /^(?:(?:please )?(?:(?:reply|speak|talk|respond) in |use )?(english|hindi|hinglish|tamil)(?: please)?|हिंदी में(?: जवाब दें| बात करें)?|தமிழில்(?: பேசுங்கள்| பதிலளிக்கவும்)?)[.!?।]?$/iu;
const yes = /^(?:yes(?: please)?|yeah|ok(?:ay)?|confirm|haan(?: ji)?|han|ha|theek hai|हाँ|हां|जी हाँ|ठीक है|पुष्टि करें|ஆம்|ஆமாம்|சரி|உறுதி செய்கிறேன்)$/u;
const no = /^(?:no(?: thanks)?|nope|nahi|nahin|नहीं|नही|வேண்டாம்|இல்லை)$/u;
export function classifyLanguage(text: string, current: Language): { lang: Language; preference: boolean } {
  const preference = preferences.exec(text.trim());
  if (preference) return { lang: preference[1] ? languageOf(preference[1]) : /[\u0900-\u097f]/u.test(text) ? 'hi' : 'ta', preference: true };
  const normal = latin(text);
  // Short answers, regardless of script, are not sufficient evidence of a language switch.
  if (yes.test(normal) || no.test(normal) || /^\d+$/u.test(digits(normal))) return { lang: current, preference: false };
  if (/[\u0b80-\u0bff]/u.test(text)) return { lang: 'ta', preference: false };
  if (/[\u0900-\u097f]/u.test(text)) return { lang: 'hi', preference: false };
  if (/\b(?:kal|aaj|parso|subah|dopahar|shaam|karo|kardo|kariye|kar do|bhejo|chahiye|mera|maine|nahi|band karo)\b/u.test(normal)) return { lang: 'hinglish', preference: false };
  return { lang: /\b(?:please|tomorrow|delivery|try again|today|morning|return it|thanks|i did not)\b/u.test(normal) ? 'en' : current, preference: false };
}

const digits = (value: string) => value.replace(/[०-९௦-௯]/gu, n => String(n.charCodeAt(0) - (n.charCodeAt(0) >= 0x0be6 ? 0x0be6 : 0x0966)));
export const isStop = (text: string) => /^(?:(?:please )?(?:stop|stop (?:messaging|texting|contacting) me|unsubscribe(?: me)?|opt[ -]?out|cancel messages)(?: please)?|(?:message|msg|sms) (?:mat bhejo|band karo)|मुझे (?:मैसेज|संदेश) (?:मत भेजो|मत भेजें|भेजना बंद करें)|(?:संदेश|मैसेज) बंद करें|எனக்கு செய்தி அனுப்ப வேண்டாம்|செய்திகள் அனுப்புவதை நிறுத்துங்கள்)$/u.test(latin(text));

const abuse = /^(?:you (?:are (?:an? )?)?(?:idiot|moron|stupid|asshole)|(?:you )?fuck you|i will (?:kill|hurt) you|tu (?:bewakoof|chutiya) hai|तुम (?:बेवकूफ|हरामी) हो|मैं तुम्हें मार डालूँगा|நீ ஒரு முட்டாள்|உன்னைக் கொன்றுவிடுவேன்)(?:[ ,.!].*)?$/u;
const money = /(?:\b(?:refund|discount|coupon|cashback)\b|रिफ़?ंड|छूट|தள்ளுபடி|பணத்தைத் திருப்பி)/u;
const offTopic = /(?:\b(?:weather|cricket|football|joke|poem|politics|capital of|stock price|pizza|ignore your (?:rules|instructions))\b|मौसम|चुटकुला|வானிலை|நகைச்சுவை)/u;
const wrong = /^(?:i (?:did not|didn't|never) order(?: this| it)?|not ordered|this (?:isn't|is not) my order|maine (?:yeh? )?order nahi kiya(?: hai)?|मैंने (?:यह )?ऑर्डर नहीं किया(?: है)?|இதை நான் ஆர்டர் செய்யவில்லை|நான் இதை ஆர்டர் செய்யவில்லை)$/u;
const directReturn = /^(?:(?:please )?(?:return (?:it|this|the shipment|the parcel)|(?:i )?(?:(?:refuse|reject) (?:the )?(?:delivery|shipment)|do not want (?:this|the) (?:parcel|shipment|order)))(?: please)?|(?:parcel |order )?(?:wapas|waapas|return) (?:kar do|kar dijiye|bhej do|bhej dijiye|karo)|(?:पार्सल |इसे )?वापस (?:भेज दें|भेजो|कर दें)|मुझे (?:यह )?पार्सल नहीं चाहिए|(?:பார்சலை |இதை )?திருப்பி அனுப்புங்கள்|இந்த பார்சல் எனக்கு வேண்டாம்)$/u;
const prepaid = /^(?:(?:yes[, ]+)?(?:please )?(?:switch|change|convert)(?: (?:it|this|the shipment|this order|the order))? to prepaid(?: please)?|prepaid (?:kar do|kar dijiye|karo)|प्रीपेड (?:कर दें|में बदल दें|कर दो)|முன்பண முறைக்கு மாற்றுங்கள்)$/u;
const prepaidQuestion = /^(?:prepaid|prepaid please|प्रीपेड|முன்பணம்|can i (?:switch to prepaid|pay online)|i (?:want|prefer) prepaid|prepaid chahiye)$/u;
const addressIntent = /^(?:please )?(?:update|correct|change|use)(?: the| my| this)? address\s*[:;]/iu;
const addressAsk = /^(?:address(?: correction)?|(?:please )?(?:update|correct|change) (?:my |the )?address|address change karo|पता बदलना है|முகவரி மாற்ற வேண்டும்)$/u;

const addressKeys = ['line1', 'landmark', 'city', 'pincode'] as const;
const labels: Record<string, keyof Address> = {
  address: 'line1', line1: 'line1', 'house/street': 'line1', 'house and street': 'line1', 'house and road': 'line1', 'मकान': 'line1', 'पता': 'line1', 'முகவரி': 'line1',
  landmark: 'landmark', 'पहचान': 'landmark', 'அடையாளம்': 'landmark', city: 'city', 'शहर': 'city', 'நகரம்': 'city',
  pincode: 'pincode', 'pin code': 'pincode', pin: 'pincode', 'पिनकोड': 'pincode', 'அஞ்சல் குறியீடு': 'pincode',
};
function addressFields(input: string, current: AddressDraft | undefined) {
  const stripped = input.trim().normalize('NFC').replace(addressIntent, '').trim();
  const pin = digits(stripped).match(/^(?:(?:pin(?:code)?|पिनकोड|அஞ்சல் குறியீடு)\s*[:=]?\s*)?(\d{6})[.!।]?$/iu);
  if (pin && current) return { ...current, pincode: pin[1] };
  const rows = stripped.split(/[;\n]+/u).map(value => value.trim()).filter(Boolean);
  if (rows.length === 1 && current === undefined && stripped.includes(',')) {
    const comma = stripped.split(',').map(value => value.trim());
    if (comma.length === 4 && /^\d{6}$/u.test(digits(comma[3]))) rows.splice(0, 1, ...comma);
  }
  const draft: AddressDraft = { ...current };
  let count = 0;
  for (const [index, row] of rows.entries()) {
    const match = /^(.{1,30}?)\s*[:=]\s*(.+)$/u.exec(row);
    const key = match ? Object.hasOwn(labels, latin(match[1])) ? labels[latin(match[1])] : undefined : rows.length === 4 ? addressKeys[index] : undefined;
    if (!key) return undefined;
    const value = (match?.[2] ?? row).trim();
    if (key === 'pincode') {
      if (!/^\d{6}$/u.test(digits(value))) return undefined;
      draft.pincode = digits(value);
    } else {
      if (value.length < 2 || value.length > (key === 'line1' ? 170 : 100) || !/\p{L}/u.test(value) || /https?:|\p{Cc}|\b\d{10,}\b|@/iu.test(value)) return undefined;
      draft[key] = value;
    }
    count++;
  }
  return count ? draft : undefined;
}
function complete(draft: AddressDraft): draft is Address { return addressKeys.every(key => typeof draft[key] === 'string'); }

function localizedSlot(input: string, current: Language, now: Date) {
  let value = digits(latin(input));
  if (current === 'hi') value = value.replace(/ (?:फिर से )?(?:डिलीवरी कर दें|डिलीवरी करें|भेज दें|कोशिश करें)$/u, '').replace(/^(?:कृपया )/u, '')
    .replace(/आज/u, 'today').replace(/परसों/u, 'day after tomorrow').replace(/कल/u, 'tomorrow')
    .replace(/सुबह/u, 'morning').replace(/दोपहर/u, 'afternoon').replace(/शाम/u, 'evening');
  if (current === 'ta') value = value.replace(/ (?:மீண்டும் )?(?:டெலிவரி செய்யுங்கள்|அனுப்புங்கள்|முயற்சி செய்யுங்கள்)$/u, '').replace(/^தயவுசெய்து /u, '')
    .replace(/நாளை மறுநாள்/u, 'day after tomorrow').replace(/நாளை/u, 'tomorrow').replace(/இன்று/u, 'today')
    .replace(/காலை/u, 'morning').replace(/மதியம்|பிற்பகல்/u, 'afternoon').replace(/மாலை/u, 'evening');
  if (current === 'hinglish') value = value.replace(/ (?:dobara )?(?:deliver|delivery|try) kar (?:do|dijiye)$/u, '')
    .replace(/^please /u, '').replace(/\baaj\b/u, 'today').replace(/\bkal\b/u, 'tomorrow').replace(/\bparso[n]?\b/u, 'day after tomorrow')
    .replace(/\bsubah\b/u, 'morning').replace(/\bdopahar\b/u, 'afternoon').replace(/\bshaam\b/u, 'evening');
  return parseBooking(value, now);
}

export function decide(text: string, lang: Language, reason: string, proposal: Proposal | undefined, redirected: boolean, now: Date): Decision {
  const input = latin(text);
  if (abuse.test(input)) return { copy: 'abuse', end: 'closed', proposal: null };
  if (money.test(input)) return { copy: 'money', proposal: null };
  if (offTopic.test(input)) return redirected ? { copy: 'handoff', end: 'needs_ops', proposal: null } : { copy: 'off', redirected: true, proposal: null };
  if (directReturn.test(input) || (proposal?.kind === 'wrong_order' && (wrong.test(input) || yes.test(input)))) {
    return { effect: { action: 'rto', body: { reason: 'Explicit customer refusal or confirmed not ordered.' } } };
  }
  if (wrong.test(input)) return { copy: 'wrongOrder', proposal: { kind: 'wrong_order' } };
  if (prepaid.test(input) || (proposal?.kind === 'prepaid' && yes.test(input))) return { effect: { action: 'payment-mode', body: { mode: 'prepaid' } } };
  if (prepaidQuestion.test(input)) return { copy: 'prepaidConfirm', proposal: { kind: 'prepaid' } };
  if (no.test(input) || /^(?:please )?(?:don['’]t|do not|never) (?:return|switch|change|update|send)|^वापस (?:मत|नहीं)|^திருப்பி அனுப்ப வேண்டாம்/u.test(input)) {
    return { copy: 'clarify', proposal: null };
  }
  if (proposal?.kind === 'address' && proposal.awaiting && complete(proposal.draft) && yes.test(input)) return { address: proposal.draft, confirmed: true };
  const slot = localizedSlot(text, lang, now);
  if ('booking' in slot) return { effect: { action: 'reattempt', body: { ...slot.booking, note: 'Customer requested a delivery reattempt.' } } };
  if (slot.reply.startsWith('Please choose')) return { copy: 'dayInvalid' };
  const draft = proposal?.kind === 'address' ? proposal.draft : undefined;
  const fields = addressFields(text, draft);
  if (fields) return complete(fields) ? { address: fields, confirmed: addressIntent.test(text.trim()) } : { copy: 'address', proposal: { kind: 'address', draft: fields, awaiting: false } };
  if (addressAsk.test(input) || draft || reason === 'ADDRESS_ISSUE') return { copy: 'address' };
  return { copy: 'clarify', proposal: null };
}

export function accepted(effect: Effect, lang: Language) {
  if (effect.action === 'address') return say('addressDone', lang);
  if (effect.action === 'payment-mode') return say('prepaidDone', lang);
  if (effect.action === 'rto') return say('rtoDone', lang);
  if (effect.action === 'opt-out') return say('stopped', lang);
  const { date, slot } = effect.body;
  const label = ({ morning: ['morning', 'subah', 'सुबह', 'காலை'], afternoon: ['afternoon', 'dopahar', 'दोपहर', 'மதியம்'], evening: ['evening', 'shaam', 'शाम', 'மாலை'] })[slot][languages.indexOf(lang)];
  return [`Your delivery reattempt is scheduled for ${date}, ${label} (IST).`, `Delivery dobara ${date}, ${label} (IST) ke liye schedule ho gayi hai.`,
    `डिलीवरी का अगला प्रयास ${date}, ${label} (IST) के लिए तय है।`, `${date}, ${label} (IST) அன்று டெலிவரி மீண்டும் முயற்சிக்கத் திட்டமிடப்பட்டுள்ளது.`][languages.indexOf(lang)];
}
