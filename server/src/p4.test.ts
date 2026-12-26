import { describe, expect, it } from 'vitest';
import { classifyLanguage, decide, isStop, type Language, type Proposal } from './policy.ts';

const clock = new Date('2026-12-21T10:00:00+05:30');
const turn = (text: string, lang: Language = 'en', prior?: Proposal, reason = 'CUSTOMER_NOT_REACHABLE', city?: string) =>
  decide(text, classifyLanguage(text, lang).lang, reason, prior, false, clock, city);

it.each(['Please stop sending me messages', 'Don’t text me again.', 'No more SMS, please.', 'मुझे और संदेश मत भेजें।', 'இனி எனக்கு செய்தி அனுப்ப வேண்டாம்.',
  'Ab koi text mat bhejna.', 'Mere number par contact mat kijiye.', 'Bas, calls band kar dijiye.', 'Mujhe aur msgs nahi chahiye.', 'Band karo SMS.', 'Ab STOP, mujhe aur texts bhejna bandh kar dijiye.', 'Please STOP SMS send karna band kar do.'])('latches explicit STOP: %s', input => expect(isStop(input)).toBe(true));
it.each(['Do not stop the delivery', 'She said stop calling me', 'what does “stop” mean?', 'please stop by tomorrow', 'If I say STOP, what happens?', 'Don’t stop messaging me',
  'Delivery band karo', 'Mujhe SMS band mat karo.', 'Usne bola message mat bhejo.', 'Band karo? What do you mean?', 'Can you stop by tomorrow?', 'Stop delivery bhejna band karo.', 'He said “stop, SMS bhejna band karo”.'])('does not mistake a mention for STOP: %s', input => expect(isStop(input)).toBe(false));

describe('P4 confirmation and changed intent', () => {
  it('proposes a natural-language window before booking; does not infer consent from alternatives or negation', () => {
    const expected = { date: '2026-12-22', slot: 'evening' } as const;
    expect(turn('Would tomorrow evening work for this delivery?')).toEqual({ copy: 'slotConfirm', proposal: { kind: 'slot', booking: expected } });
    expect(turn('Yes, that works.', 'en', { kind: 'slot', booking: expected })).toMatchObject({ effect: { action: 'reattempt', body: expected } });
    expect(turn('Yes, correct.', 'en', { kind: 'slot', booking: expected })).toMatchObject({ effect: { action: 'reattempt', body: expected } });
    expect(turn('Yes, but not tomorrow.', 'en', { kind: 'slot', booking: expected })).not.toHaveProperty('effect');
    expect(turn('I can’t do tomorrow morning or evening.')).not.toHaveProperty('proposal.booking');
    expect(turn('Tomorrow evening is not possible for delivery.')).not.toHaveProperty('proposal.booking');
    expect(turn('Someone said tomorrow evening.')).not.toHaveProperty('proposal.booking');
    expect(turn('What about tomorrow evening?', 'en')).toHaveProperty('proposal.booking', expected);
  });
  it('requires consent for interest in online payment and for an unrecognized shipment', () => {
    expect(turn('I have no cash. Can I use UPI instead?', 'en', undefined, 'COD_NOT_READY')).toEqual({ copy: 'prepaidConfirm', proposal: { kind: 'prepaid' } });
    expect(turn('No prepaid for this shipment.')).not.toHaveProperty('proposal.kind', 'prepaid');
    expect(turn('Yes, go ahead.', 'en', { kind: 'prepaid' })).toMatchObject({ effect: { action: 'payment-mode' } });
    expect(turn('I did not buy this shipment.')).toEqual({ copy: 'wrongOrder', proposal: { kind: 'wrong_order' } });
    expect(turn('Yes, go ahead.', 'en', { kind: 'wrong_order' })).toMatchObject({ effect: { action: 'rto' } });
    expect(turn('Yes, send the link.', 'en', { kind: 'wrong_order' })).not.toHaveProperty('effect');
    expect(turn('I never said that I did not order it.')).not.toHaveProperty('effect');
    expect(turn('I don’t want this parcel, send it back.')).toEqual({ copy: 'returnConfirm', proposal: { kind: 'return_request' } });
    expect(turn('I don’t want to return it.')).not.toHaveProperty('proposal.kind', 'return_request');
    expect(turn('Yes, correct.', 'en', { kind: 'return_request' })).toMatchObject({ effect: { action: 'rto' } });
    expect(turn('No.', 'en', { kind: 'wrong_order' })).not.toHaveProperty('effect');
  });
  it('preserves address segments and known city while correcting a short PIN', () => {
    const source = 'My address is Flat 72, Walnut Lane, near the Sample Clock, PIN 54321';
    expect(turn(source, 'en', undefined, 'ADDRESS_ISSUE', 'Testopolis')).toEqual({ copy: 'pin', proposal: { kind: 'address', awaiting: false,
      draft: { line1: 'Flat 72, Walnut Lane', landmark: 'the Sample Clock', city: 'Testopolis', pincode: undefined } } });
    const draft: Proposal = { kind: 'address', awaiting: false, draft: { line1: 'Flat 72, Walnut Lane', landmark: 'the Sample Clock', city: 'Testopolis' } };
    expect(turn('543210', 'en', draft, 'ADDRESS_ISSUE')).toEqual({ address: { ...draft.draft, pincode: '543210' }, confirmed: false });
    expect(turn('Sorry, 543210 is the correct one.', 'en', draft, 'ADDRESS_ISSUE')).toEqual({ address: { ...draft.draft, pincode: '543210' }, confirmed: false });
    expect(turn('Sorry, not 543210.', 'en', draft, 'ADDRESS_ISSUE')).not.toHaveProperty('address');
    expect(turn('yes', 'en', draft, 'ADDRESS_ISSUE')).not.toHaveProperty('address');
    expect(turn('My address is Flat 72, Walnut Lane, near the Sample Clock, PIN 543210', 'en', undefined, 'ADDRESS_ISSUE')).toHaveProperty('copy', 'address');
  });
});
