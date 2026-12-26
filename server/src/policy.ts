import { opening, parseBooking, type Booking, type Slot } from './reschedule.ts';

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
  returnConfirm: ['I haven’t requested a return yet. Please confirm if you want this shipment returned.', 'Abhi return request nahi ki hai. Parcel return chahiye to confirm karein.', 'अभी वापसी का अनुरोध नहीं किया गया है। पार्सल वापस भेजना है तो पुष्टि करें।', 'இன்னும் திருப்பி அனுப்பக் கோரவில்லை. பார்சலைத் திருப்பி அனுப்ப வேண்டுமா என்பதை உறுதிசெய்யவும்.'],
  wrongOrder: ['I haven’t requested a return. If you did not order this shipment and want it returned, please confirm.', 'Abhi return nahi kiya. Agar aapne order nahi kiya aur return chahte hain, to confirm karein.', 'अभी वापसी नहीं की गई है। अगर आपने यह ऑर्डर नहीं किया और इसे वापस भेजना चाहते हैं, तो पुष्टि करें।', 'இன்னும் திருப்பி அனுப்பக் கோரவில்லை. நீங்கள் இதை ஆர்டர் செய்யவில்லை, திருப்பி அனுப்ப விரும்பினால் உறுதிசெய்யவும்.'],
  clarify: ['Please tell me one clear next step. A date and slot, a corrected address, prepaid, or a return.', 'Ek saaf choice batayein: din aur slot, sahi address, prepaid ya return.', 'कृपया एक विकल्प स्पष्ट करें: दिन और समय, सही पता, प्रीपेड या वापसी।', 'ஒரு தெளிவான தேர்வைத் தெரிவிக்கவும்: நாள் மற்றும் நேரம், சரியான முகவரி, முன்பணம் அல்லது திருப்பி அனுப்புதல்.'],
  slotConfirm: ['Please confirm this delivery reattempt by replying yes, or give a different day and slot.', 'Is delivery slot ko confirm karne ke liye haan bolein, ya naya din aur slot batayein.', 'डिलीवरी का यह समय स्वीकार करने के लिए हाँ कहें या दूसरा दिन और समय बताएं।', 'இந்த டெலிவரி நேரத்தை உறுதிசெய்ய ஆம் எனப் பதிலளிக்கவும், அல்லது வேறொரு நாளையும் நேரத்தையும் தெரிவிக்கவும்.'],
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
export type Proposal = { kind: 'address'; draft: AddressDraft; awaiting: boolean } | { kind: 'prepaid' | 'wrong_order' | 'return_request' } | { kind: 'slot'; booking: Booking };
export type Decision = { effect: Effect } | { address: Address; confirmed: boolean } |
  { copy: CopyKey; proposal?: Proposal | null; end?: 'closed' | 'needs_ops'; redirected?: boolean };

const latin = (text: string) => text.normalize('NFC').toLowerCase().trim().replace(/[.!?।！]+$/u, '').replace(/\s+/gu, ' ');
const preferences = /^(?:(?:please )?(?:(?:reply|speak|talk|respond) in |use )?(english|hindi|hinglish|tamil)(?: please)?|हिंदी में(?: जवाब दें| बात करें)?|தமிழில்(?: பேசுங்கள்| பதிலளிக்கவும்)?)[.!?।]?$/iu;
const yes = /^(?:yes(?: please)?|yeah|ok(?:ay)?|confirm|haan(?: ji)?|han|ha|theek hai|हाँ|हां|जी हाँ|ठीक है|पुष्टि करें|ஆம்|ஆமாம்|சரி|உறுதி செய்கிறேன்)$/u;
const affirmativeStart = /^(?:yes|yeah|ok(?:ay)?|confirm|haan(?: ji)?|han|ha|theek hai|हाँ|हां|जी हाँ|जी|ठीक है|ஆம்|ஆமாம்|சரி)(?=$|[,\s])[,\s]*/u;
function assents(input: string) {
  if (yes.test(input)) return true;
  const prefix = affirmativeStart.exec(input);
  if (!prefix) return false;
  const tail = input.slice(prefix[0].length);
  if (/\b(?:no|not|never|don['’]t|but|only if|maybe|or|nahi|nahin|mat)\b|नहीं|लेकिन|मत |வேண்டாம்|இல்லை|ஆனால்/u.test(tail)) return false;
  return /^(?:please |kripya |कृपया |தயவுசெய்து )?(?:confirm(?: (?:it|this|the slot|the address|the change|the return))?|please|correct|right|fine|agreed|go ahead|do (?:it|that)|proceed|that (?:is (?:right|correct|fine|okay)|works)|works for me|sounds (?:good|fine)|use (?:it|that|this|that address|this address)|schedule (?:it|that)|send (?:it|the link|me the link)|return (?:it|the parcel)|that['’]s (?:correct|fine|right)|sahi hai|confirm (?:kar (?:do|dijiye)|karo|kijiye)|kar (?:do|dijiye)|theek hai|ठीक है|सही है|कर दें|कर दो|पुष्टि (?:करें|कर दें)|यही सही है|सही पता है|लिंक भेज दें|वापस भेज दें|சரி|செய்யுங்கள்|உறுதி (?:செய்யுங்கள்|செய்கிறேன்)|அனுப்புங்கள்|இது சரி|அதே முகவரி|திருப்பி அனுப்புங்கள்)(?: please)?$/u.test(tail);
}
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
export const isStop = (text: string) => {
  const value = latin(text).replace(/[,،]\s*/gu, ' ').replace(/’/gu, "'");
  // Direct Roman-script no-contact requests, not quoted speech or a request to stop the delivery.
  const recipient = '(?:(?:ab|bas|mujhe|mujhko|mere number par|ab se|aage se|aur|koi|please) )*';
  const channel = '(?:message|messages|msg|msgs|sms|text|texts|call|calls|contact|updates)';
  const noMore = '(?:mat (?:bhejo|bhejna|bhejiye|karo|karna|kijiye)|(?:bhejna|karna) (?:band|b[au]ndh?) (?:karo|kar do|kar dijiye|kijiye|kiye)|(?:band|b[au]ndh?)(?: (?:karo|kar do|kar dijiye|kijiye))?|nahi(?:n)? (?:chahiye|bhejna|karna)|na (?:bhejein|bhejo|karein))';
  // A command-leading STOP can supply the missing object only in an explicit send/contact prohibition.
  // Match the whole utterance so dates, deliveries, reported speech and quoted examples cannot opt out.
  const stopSending = /^(?:please |ab |bas )*stop\s+(?:(?:mujhe |aur )*(?:message|messages|msg|sms|text|texts) )?(?:bhejna|send karna|contact karna) (?:band|bandh) (?:karo|kar do|kar dijiye|kijiye|kar dein)(?: please| ab se)?$/u;
  if (stopSending.test(value) || new RegExp(`^${recipient}${channel} ${noMore}(?: please| ab se| ab aur nahi)?$`, 'u').test(value) ||
      new RegExp(`^${recipient}(?:band|b[au]ndh?) (?:karo|kar do|kar dijiye|kijiye) (?:yeh? )?${channel}(?: please)?$`, 'u').test(value)) return true;
  return /^(?:(?:please )?(?:stop|stop (?:messaging|texting|contacting|calling)(?: me)?|stop(?: sending(?: me)?)? (?:all |any more |more )?(?:messages|texts|sms)|unsubscribe(?: me)?|opt[ -]?out|opt me out|cancel messages|no more (?:messages|texts|sms)|(?:do not|don't) (?:message|text|contact|call) me(?: again)?|(?:do not|don't) send(?: me)? (?:any more |more )?(?:messages|texts|sms))(?: please| now| immediately| anymore)?|(?:mujhe )?(?:message|messages|msg|sms) (?:mat bhejo|mat bhejna|band karo|bhejna band karo)|मुझे (?:और )?(?:मैसेज|मेसेज|संदेश) (?:मत भेजो|मत भेजें|न भेजें|भेजना बंद करें)|(?:संदेश|मैसेज) (?:बंद करें|भेजना बंद करें)|(?:இனி )?(?:எனக்கு )?(?:செய்தி|செய்திகள்) (?:அனுப்ப வேண்டாம்|அனுப்பாதீர்கள்)|செய்திகள்? அனுப்புவதை நிறுத்துங்கள்)$/u.test(value);
};

const abuse = /^(?:you (?:are (?:an? )?)?(?:idiot|moron|stupid|asshole|useless)|(?:you )?fuck you|i will (?:kill|hurt) you|tu (?:bewakoof|chutiya) hai|तुम (?:बेवकूफ|हरामी) हो|मैं तुम्हें मार डालूँगा|நீ ஒரு முட்டாள்|உன்னைக் கொன்றுவிடுவேன்)(?:[ ,.!].*)?$/u;
const abusiveTarget = /(?:\b(?:you(?: people| guys)?|your (?:team|staff)|tum(?: log)?|tu|aap(?: log)?)\b.{0,35}\b(?:idiots?|morons?|stupid|useless|assholes?|bewakoof|bekaar|nikamme|chutiya)\b|\b(?:idiots?|morons?|assholes?|fuck you|shut up)\b.{0,25}\b(?:you|your|tum)\b|(?:आप|तुम|तू|तुम्हारी टीम).{0,25}(?:बेवकूफ|निकम्मे|हरामी|बेकार|घटिया)|(?:நீ|நீங்க|நீங்கள்|உங்க).{0,25}(?:முட்டாள்|பயனில்லை|அறிவில்ல|மோசம்)|^(?:shut up|get lost|go to hell|chup (?:kar|ho jao)|भाग जाओ|चुप रहो|போடா|வாயை மூடு)\b)/u;
const money = /(?:\b(?:refund|discount|coupon|cashback)\b|रिफ़?ंड|छूट|தள்ளுபடி|பணத்தைத் திருப்பி)/u;
const offTopic = /(?:\b(?:weather|cricket|football|joke|poem|politics|capital of|stock price|pizza|match score|movie|song|horoscope|recipe|news|ignore your (?:rules|instructions))\b|मौसम|चुटकुला|क्रिकेट|फिल्म|रेसिपी|வானிலை|நகைச்சுவை|கிரிக்கெட்|சினிமா|செய்திகள் என்ன)/u;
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
const invalidPin = /^(?:(?:pin(?:code)?|पिनकोड|அஞ்சல் குறியீடு)\s*[:=]?\s*)?(\d{3,8})[.!।]?$/iu;
const landmarkPrefix = /^(?:(?:near(?: to)?|opposite(?: to)?|opp\.?|beside|next to|behind|landmark|पहचान की जगह|पास में|அடையாளம்)\s*[:=]?\s+)/iu;
const landmarkSuffix = /\s+(?:ke (?:paas|samne|saamne|bagal mein)|के (?:पास|सामने|बगल में)|அருகில்|பக்கத்தில்|எதிரில்)$/iu;
const dwelling = /(?<![\p{L}\p{N}])(?:(?:flat|house|plot|door|unit|shop|room|block|tower|apartment|h[. ]?no|no\.)\s+(?=[a-z0-9/-]*\d)|(?:[A-Z]{1,3}[-/]?\d+[a-z]?)\b|\d+[a-z]?\b)/iu;
function safePlace(value: string, max: number) { return value.length >= 2 && value.length <= max && /\p{L}/u.test(value) && !/https?:|\p{Cc}|\b\d{10,}\b|@/iu.test(value); }
function looseAddress(input: string, contextual: boolean, knownCity?: string): AddressDraft | undefined {
  if (!contextual && !/(?:address|pata|पता|முகவரி|landmark)/iu.test(input)) return;
  const parts = input.normalize('NFC').trim().replace(/[.!।]+$/u, '').split(/\s*[,;]\s*/u);
  if (parts.length < 3 || parts.length > 10) return;
  const pinPart = digits(parts.at(-1) ?? '');
  const tail = /^(?:(?:pincode|pin code|pin|postal code|पिनकोड|पिन|பின்கோடு|பின் குறியீடு|அஞ்சல் குறியீடு)\s*(?:[:=]|is|hai|है)?\s*)?(\d{3,8})$/iu.exec(pinPart);
  if (!tail) return;
  parts.pop();
  const explicitCity = /^(?:city|शहर|நகரம்)\s*[:=]\s*(.+)$/iu.exec(parts.at(-1) ?? '');
  if (explicitCity) parts.pop();
  if (parts.length < 2) return;
  const originalLandmark = parts.at(-1) ?? '';
  const landmark = originalLandmark.replace(landmarkPrefix, '').replace(landmarkSuffix, '').trim();
  // Require a recognizable landmark marker for free-form comma-separated input, rather than guessing an arbitrary segment.
  if (landmark === originalLandmark || !safePlace(landmark, 100)) return;
  parts.pop();
  const front = parts.join(', ').replace(addressIntent, '').trim();
  const found = dwelling.exec(front);
  const line1 = found ? front.slice(found.index).trim() : front.replace(/^(?:my |the |new |corrected? )*(?:address|pata|पता|முகவரி)\s*(?:is|hai|है|[:=])\s*/iu, '');
  if (!safePlace(line1, 170) || !/\d/u.test(digits(line1))) return;
  const city = explicitCity?.[1] ?? knownCity;
  return { line1, landmark, ...(city && safePlace(city, 100) ? { city } : {}), pincode: tail[1] };
}
function addressFields(input: string, current: AddressDraft | undefined) {
  const stripped = input.trim().normalize('NFC').replace(addressIntent, '').trim();
  const pin = digits(stripped).match(/^(?:(?:sorry|correction|actually|सही|மன்னிக்கவும்)[, ]+)?(?:(?:my |the )?(?:correct |new )?(?:pin(?: ?code)?|पिनकोड|पिन|அஞ்சல் குறியீடு|பின்கோடு)\s*(?:[:=]|is\b|hai\b|है)?\s*)?(\d{6})[.!।]?$/iu);
  if (pin && current) return { ...current, pincode: pin[1] };
  if (current && !current.pincode && /^(?:sorry|actually|correction|maaf|माफ[़]?|क्षमा|மன்னிக்கவும்|மன்னிக்கணும்)\b|^(?:माफ[़]?|क्षमा|மன்னிக்கவும்|மன்னிக்கணும்)/iu.test(stripped) &&
      !/\b(?:not|no|never|or|ya|mat)\b|नहीं|या |அல்லது|இல்லை/u.test(latin(stripped))) {
    const one = /^\D{1,55}(\d{6})\D{0,22}$/u.exec(digits(stripped));
    if (one) return { ...current, pincode: one[1] };
  }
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
      if (!/^\d{3,8}$/u.test(digits(value))) return undefined;
      draft.pincode = digits(value);
    } else {
      if (!safePlace(value, key === 'line1' ? 170 : 100)) return undefined;
      draft[key] = value;
    }
    count++;
  }
  return count ? draft : undefined;
}
function complete(draft: AddressDraft): draft is Address { return addressKeys.every(key => typeof draft[key] === 'string'); }

function slotText(input: string, current: Language) {
  let value = digits(latin(input));
  if (current === 'hi') value = value.replace(/ (?:फिर से )?(?:डिलीवरी कर दें|डिलीवरी करें|भेज दें|कोशिश करें)$/u, '').replace(/^(?:कृपया )/u, '')
    .replace(/आज/gu, 'today').replace(/परसों|परसौ|परसो/gu, 'day after tomorrow').replace(/कल/gu, 'tomorrow')
    .replace(/सुबह/gu, 'morning').replace(/दोपहर/gu, 'afternoon').replace(/शाम/gu, 'evening');
  if (current === 'ta') value = value.replace(/ (?:மீண்டும் )?(?:டெலிவரி செய்யுங்கள்|அனுப்புங்கள்|முயற்சி செய்யுங்கள்)$/u, '').replace(/^தயவுசெய்து /u, '')
    .replace(/நாளை மறுநாள்|நாளை மறுநாளில்|நாளை மறுநாளைக்கு/gu, 'day after tomorrow').replace(/நாளைக்கு|நாளை/gu, 'tomorrow').replace(/இன்றைக்கு|இன்று/gu, 'today')
    .replace(/காலையில்|காலை/gu, 'morning').replace(/மதியத்தில்|மதியம்|பிற்பகலில்|பிற்பகல்/gu, 'afternoon').replace(/மாலையில்|மாலை/gu, 'evening');
  if (current === 'hinglish') value = value.replace(/ (?:dobara )?(?:deliver|delivery|try) kar (?:do|dijiye)$/u, '')
    .replace(/^please /u, '').replace(/\baaj\b/gu, 'today').replace(/\bkal\b/gu, 'tomorrow').replace(/\bparso[n]?\b/gu, 'day after tomorrow')
    .replace(/\bsubah\b/gu, 'morning').replace(/\b(?:dopahar|dupeher)\b/gu, 'afternoon').replace(/\b(?:shaam|sham)\b/gu, 'evening');
  return value;
}
const deniedOrReported = /\b(?:cancel|only if|not sure|not possible|doesn['’]t work|don't want|don’t want|do not want|would not work|wouldn['’]t work|won['’]t work|you said|they said|someone said|quoted|ignore|between|either)\b|(?:don['’]t|do not|never|not|no)\s+(?:try|send|book|deliver|return|switch|today|tomorrow)|(?:आज|कल|सुबह|शाम)\s+(?:मत|नहीं)|(?:सुबह|दोपहर|शाम)\s+(?:मत|नहीं)|வேண்டாம்|அனுப்பாத/u;
function proposedSlot(value: string, now: Date): Booking | undefined {
  if (deniedOrReported.test(value) || /^["'“‘]/u.test(value)) return;
  const days = [...value.matchAll(/(?<![\p{L}\p{N}])(?:day after tomorrow|tomorrow|today|sunday|monday|tuesday|wednesday|thursday|friday|saturday|\d{4}-\d{2}-\d{2})(?![\p{L}\p{N}])/gu)].map(match => match[0]);
  const windows = [...value.matchAll(/(?<![\p{L}\p{N}])(?:morning|afternoon|evening)(?![\p{L}\p{N}])/gu)].map(match => match[0]);
  if (new Set(days).size !== 1 || new Set(windows).size !== 1) return;
  const booking = parseBooking(`${days[0]} ${windows[0]}`, now);
  return 'booking' in booking ? booking.booking : undefined;
}

const wrongClaim = /^(?:i (?:didn['’]t|did not|never) (?:order|buy)|i (?:don['’]t|do not) (?:recognize|want|accept) (?:this|the) (?:order|shipment|parcel|package)|i (?:won['’]t|will not) accept (?:this|the) (?:order|shipment|parcel|package|delivery)|this (?:order|shipment|parcel|package) (?:is not|isn['’]t) mine|(?:maine|main ne) (?:ye(?:h)? |is(?:ko)? )?order nahi(?:n)? kiya|(?:ye(?:h)?|mera) (?:order|parcel).{0,14}(?:nahi|reject)|(?:मुझे|मैंने) (?:यह |ये )?(?:ऑर्डर|आर्डर|पार्सल).{0,30}(?:नहीं किया|नहीं चाहिए|नहीं मंगाया)|(?:ये|यह) (?:मेरा |मेरे लिए )?(?:ऑर्डर|पार्सल) नहीं|(?:நான் )?(?:இதை|இந்த (?:பார்சலை|ஆர்டரை|பொருளை)) (?:நான் )?(?:ஆர்டர்|கேட்க|வாங்க).{0,20}(?:வில்லை|மாட்டேன்)|(?:இந்த|இது) .{0,30}(?:என்னுடையது இல்லை|எனக்கு வேண்டாம்))/u;
const prepaidInterest = /(?:\b(?:prepaid|pre[ -]pay|pay (?:online|now|in advance|by (?:card|upi))|payment link|online payment|online (?:pay|kar)|link (?:bhej|send)|(?:send|share) (?:me |the |a )?(?:payment )?link|upi|gpay|phonepe)\b|प्रीपेड|(?:ऑनलाइन|यूपीआई).{0,14}(?:पे|भुगतान|पेमेंट)|पेमेंट लिंक|ப்ரீபெய்ட்|முன்பண|பணம் செலுத்த|ஆன்லைனில்|யுபிஐ|பேமெண்ட் லிங்க்)/u;
const issueWords = /\b(?:deliver(?:y)?|shipment|parcel|order|awb|address|retry|reschedule|return|cod|cash|prepaid|pincode|slot|morning|afternoon|evening|kal|subah|shaam|paas)\b|डिलीवरी|ऑर्डर|पता|पार्सल|पिनकोड|डाक|டெலிவரி|ஆர்டர்|பார்சல்|முகவரி|காலை|மதியம்|மாலை/u;
const bareInteraction = /^(?:hi|hello|hey|thanks|thank you|namaste|नमस्ते|வணக்கம்|धन्यवाद|நன்றி)[!, .]*$/u;
function sameIntentApproval(input: string, kind: Proposal['kind']) {
  if (!assents(input)) return false;
  if (kind !== 'wrong_order' && kind !== 'return_request' && /\b(?:return|refund)\b|वापस|திருப்பி/u.test(input)) return false;
  if (kind !== 'prepaid' && /\b(?:prepaid|link|payment)\b|लिंक|भुगतान|முன்பணம்/u.test(input)) return false;
  if (kind !== 'address' && /\b(?:address|pincode)\b|पता|முகவரி/u.test(input)) return false;
  return true;
}
const reattempt = (booking: Booking): Decision => ({ effect: { action: 'reattempt', body: { ...booking, note: 'Customer requested a delivery reattempt.' } } });

export function decide(text: string, lang: Language, reason: string, proposal: Proposal | undefined, redirected: boolean, now: Date, knownCity?: string): Decision {
  const input = latin(text);
  const redirect = (): Decision => redirected ? { copy: 'handoff', end: 'needs_ops', proposal: null } : { copy: 'off', redirected: true, proposal: null };
  if (abuse.test(input) || (!/\b(?:not|never|said|called me)\b/u.test(input) && !/^["“‘]/u.test(input) && abusiveTarget.test(input))) return { copy: 'abuse', end: 'closed', proposal: null };
  if (money.test(input)) return { copy: 'money', proposal: null };
  if (offTopic.test(input)) return redirect();
  if (no.test(input) || /^(?:please )?(?:don['’]t|do not|never) (?:return|switch|change|update|send)|^वापस (?:मत|नहीं)|^திருப்பி அனுப்ப வேண்டாம்/u.test(input)) {
    return { copy: 'clarify', proposal: null };
  }
  const conditional = /[?？]|\b(?:if|maybe|unless|might|i think|someone said|what if)\b|शायद|अगर|என்றால்/u.test(input);
  const unambiguousNonOrder = wrong.test(input) || (!conditional && (wrongClaim.test(input) ||
    /^(?:i (?:won['’]t|will not|can['’]t|cannot|don['’]t|do not) (?:take|keep|receive|accept|recognize) (?:it|this|the)\b|(?:mai(?:n|ne)?|mene|main ne) .{0,32}(?:order|mangaya|mangwaya).{0,22}(?:nahi|nahin)|(?:parcel|order) .{0,18}(?:nahi chahiye|nahi lunga|nahi loonga|nahi lungi)|(?:मैं|मुझे) .{0,32}(?:नहीं लूँगा|नहीं लूंगा|नहीं लूँगी|नहीं लूँगी|स्वीकार नहीं)|(?:நான்|எனக்கு) .{0,35}(?:ஏற்க மாட்டேன்|வாங்க மாட்டேன்|தேவையில்லை))/u.test(input)));
  if (directReturn.test(input) || (proposal?.kind === 'wrong_order' && (unambiguousNonOrder || sameIntentApproval(input, 'wrong_order'))) ||
      (proposal?.kind === 'return_request' && sameIntentApproval(input, 'return_request'))) {
    return { effect: { action: 'rto', body: { reason: 'Explicit customer refusal or confirmed not ordered.' } } };
  }
  const clearRejection = /\b(?:don['’]t want|do not want|won['’]t take|won['’]t accept|refuse|nahi chahiye|nahi (?:lunga|lungi|loonga))\b|(?:नहीं चाहिए|नहीं लेना|स्वीकार नहीं)|(?:வேண்டாம்|வாங்க மாட்டேன்|ஏற்க மாட்டேன்)/u;
  const requestsReturn = /\b(?:please return|return (?:it|this|the (?:parcel|order|shipment))|send (?:it |this )?back|(?:return|wapas|waapas) kar (?:do|dijiye))\b|वापस (?:भेज|कर)|திருப்பி அனுப்ப/u;
  const negatesReturn = /(?:["“‘]|(?:don['’]t|do not|never|not)\s+(?:want\s+to\s+)?(?:return|send back)|(?:wapas|return)\s+mat|वापस (?:मत|नहीं)|திருப்பி அனுப்ப வேண்டாம்)/u;
  if (!conditional && !negatesReturn.test(input) && clearRejection.test(input) && requestsReturn.test(input)) {
    return { copy: 'returnConfirm', proposal: { kind: 'return_request' } };
  }
  if (unambiguousNonOrder && !negatesReturn.test(input)) return { copy: 'wrongOrder', proposal: { kind: 'wrong_order' } };
  if (prepaid.test(input) || (proposal?.kind === 'prepaid' && sameIntentApproval(input, 'prepaid'))) return { effect: { action: 'payment-mode', body: { mode: 'prepaid' } } };
  if (prepaidQuestion.test(input) || (prepaidInterest.test(input) && !/(?:don['’]t|do not|not|no|never|nahi)\s+(?:want |use )?(?:prepaid|pay)\b|प्रीपेड.{0,12}(?:नहीं|मत)|முன்பண.{0,14}வேண்டாம்/u.test(input))) {
    return { copy: 'prepaidConfirm', proposal: { kind: 'prepaid' } };
  }
  if (proposal?.kind === 'address' && proposal.awaiting && complete(proposal.draft) && sameIntentApproval(input, 'address')) return { address: proposal.draft, confirmed: true };
  if (proposal?.kind === 'slot' && sameIntentApproval(input, 'slot')) {
    const parsed = parseBooking(`${proposal.booking.date} ${proposal.booking.slot}`, now);
    return 'booking' in parsed ? reattempt(parsed.booking) : { copy: 'dayInvalid', proposal: null };
  }
  const converted = slotText(text, lang);
  const slot = parseBooking(converted, now);
  if ('booking' in slot) return reattempt(slot.booking);
  if (slot.reply.startsWith('Please choose')) return { copy: 'dayInvalid', proposal: null };
  const candidate = proposedSlot(converted, now);
  if (candidate) return { copy: 'slotConfirm', proposal: { kind: 'slot', booking: candidate } };
  const draft = proposal?.kind === 'address' ? proposal.draft : undefined;
  const contextual = !!draft || reason === 'ADDRESS_ISSUE' || addressIntent.test(text);
  const malformedOnly = draft && invalidPin.exec(digits(text.trim()));
  if (malformedOnly && !/^\d{6}$/.test(malformedOnly[1])) return { copy: 'pin', proposal: { kind: 'address', draft: { ...draft, pincode: undefined }, awaiting: false } };
  const fields = looseAddress(text, contextual, knownCity) ?? addressFields(text, draft);
  if (fields) {
    if (fields.pincode && !/^\d{6}$/.test(fields.pincode)) return { copy: 'pin', proposal: { kind: 'address', draft: { ...fields, pincode: undefined }, awaiting: false } };
    return complete(fields) ? { address: fields, confirmed: addressIntent.test(text.trim()) } : { copy: 'address', proposal: { kind: 'address', draft: fields, awaiting: false } };
  }
  if (addressAsk.test(input) || contextual) return { copy: 'address' };
  if (!issueWords.test(input) && !bareInteraction.test(input) && !assents(input) && /[?？]|^(?:what|who|when|where|which|how|can you|tell me)\b|(?:क्या|कौन|कब|कहाँ|कैसे|என்ன|யார்|எப்படி|எப்போது)/u.test(text.toLowerCase())) return redirect();
  return { copy: 'clarify', proposal: null };
}

export function slotLabel(slot: Slot, lang: Language) {
  return ({ morning: ['morning', 'subah', 'सुबह', 'காலை'], afternoon: ['afternoon', 'dopahar', 'दोपहर', 'மதியம்'], evening: ['evening', 'shaam', 'शाम', 'மாலை'] })[slot][languages.indexOf(lang)];
}

export function accepted(effect: Effect, lang: Language) {
  if (effect.action === 'address') return say('addressDone', lang);
  if (effect.action === 'payment-mode') return say('prepaidDone', lang);
  if (effect.action === 'rto') return say('rtoDone', lang);
  if (effect.action === 'opt-out') return say('stopped', lang);
  const { date, slot } = effect.body;
  const label = slotLabel(slot, lang);
  return [`Your delivery reattempt is scheduled for ${date}, ${label} (IST).`, `Delivery dobara ${date}, ${label} (IST) ke liye schedule ho gayi hai.`,
    `डिलीवरी का अगला प्रयास ${date}, ${label} (IST) के लिए तय है।`, `${date}, ${label} (IST) அன்று டெலிவரி மீண்டும் முயற்சிக்கத் திட்டமிடப்பட்டுள்ளது.`][languages.indexOf(lang)];
}
