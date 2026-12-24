export const slots = ['morning', 'afternoon', 'evening'] as const;
export type Slot = typeof slots[number];
export type Booking = { date: string; slot: Slot };

export const opening = 'We couldn’t reach you for delivery. Would you like us to try again? Reply with a day and slot, for example: “Please try again tomorrow morning.” Slots: morning, afternoon, evening.';
export const pending = 'I haven’t confirmed your booking yet. Please check back for an update.';
export const rejected = 'The delivery system did not accept the booking. No reschedule was confirmed.';
export const confirmation = ({ date, slot }: Booking) => `Your delivery reattempt is scheduled for ${date}, ${slot} (IST).`;

export function istDay(now: Date) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const dayPattern = `today|tomorrow|day after tomorrow|${weekdays.join('|')}|\\d{4}-\\d{2}-\\d{2}`;
// Whole-line grammar: a date/slot alone answers the opening, or a short affirmative request.
// Do not extract a booking out of quotes, negations, alternatives, or unrelated instructions.
const bookingPattern = new RegExp(`^(?:(?:yes[, ]+)?(?:please )?(?:(?:try again|reattempt|reschedule|redeliver|deliver)(?: (?:on|for))? |on )?)?(${dayPattern})[, ]+(?:in the )?(${slots.join('|')})(?: please)?[.!]?$`);

export function parseBooking(input: string, now: Date): { booking: Booking } | { reply: string } {
  const match = bookingPattern.exec(input.toLowerCase().trim().replace(/\s+/g, ' '));
  if (!match) return { reply: 'Please give one day and one slot, for example “tomorrow morning” or “2026-12-26 afternoon”.' };
  const [, day, slot] = match;
  const today = new Date(`${istDay(now)}T00:00:00Z`);
  const offset = day === 'today' ? 0 : day === 'tomorrow' ? 1 : day === 'day after tomorrow' ? 2
    : weekdays.includes(day) ? (weekdays.indexOf(day) - today.getUTCDay() + 7) % 7 : undefined;
  const date = offset === undefined ? new Date(`${day}T00:00:00Z`) : new Date(today.getTime() + offset * 86_400_000);
  if (!Number.isFinite(date.getTime()) || (offset === undefined && date.toISOString().slice(0, 10) !== day) ||
      date < today || date.getTime() > today.getTime() + 3 * 86_400_000 || date.getUTCDay() === 0) {
    return { reply: 'Please choose today through three days from today (IST), excluding Sunday, and give a slot.' };
  }
  return { booking: { date: date.toISOString().slice(0, 10), slot: slot as Slot } };
}
