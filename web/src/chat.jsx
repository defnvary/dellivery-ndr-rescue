import { useCallback, useEffect, useState } from 'react';
import { chatSchema, replySchema } from '@dellivery/shared/chat';

export const timelineLabels = {
  opened: 'Conversation opened', reattempt_queued: 'Reattempt requested', reattempt_unknown: 'Booking not yet confirmed',
  reattempt_rejected: 'Booking not accepted', reattempt_committed: 'Reattempt booked',
  address_queued: 'Address correction requested', address_unknown: 'Address correction not yet confirmed', address_rejected: 'Address correction not accepted', address_committed: 'Address correction accepted',
  prepaid_queued: 'Prepaid requested', prepaid_unknown: 'Prepaid request not yet confirmed', prepaid_rejected: 'Prepaid request not accepted', prepaid_committed: 'Prepaid request accepted',
  rto_queued: 'Return requested', rto_unknown: 'Return request not yet confirmed', rto_rejected: 'Return request not accepted', rto_committed: 'Return request accepted',
  opt_out_queued: 'Opt-out queued', opt_out_unknown: 'Opt-out pending in TMS', opt_out_rejected: 'Opt-out not accepted by TMS', opt_out_committed: 'Opt-out synced to TMS',
  reminder_sent: 'Reminder sent', needs_ops: 'Handed off to the delivery desk', closed: 'Chat closed', stopped: 'Messages stopped locally', human_reply: 'Delivery desk replied',
  takeover: 'Human takeover', release: 'Released to automation', human_resolved: 'Resolved by delivery desk', ops_note: 'Internal note added',
};

/** @param {{ id: string }} props */
export function Chat({ id }) {
  const path = `/api/chat/${id}`;
  const [view, setView] = useState(/** @type {import('@dellivery/shared/chat').ChatView | null} */ (null));
  const [text, setText] = useState('');
  const [feedback, setFeedback] = useState('Loading conversation…');
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async (signal = AbortSignal.timeout(12_000)) => {
    const response = await fetch(path, { cache: 'no-store', signal });
    if (!response.ok) throw new Error('Could not load conversation');
    const data = chatSchema.parse(await response.json());
    if (!signal.aborted) setView(data);
  }, [path]);
  useEffect(() => {
    const controller = new AbortController();
    void refresh(AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]))
      .then(() => { if (!controller.signal.aborted) setFeedback(''); })
      .catch(() => { if (!controller.signal.aborted) setFeedback('This conversation couldn’t be loaded.'); });
    return () => controller.abort();
  }, [refresh]);

  /** @param {import('react').FormEvent<HTMLFormElement>} event */
  async function send(event) {
    event.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setFeedback('Checking your request…');
    try {
      const response = await fetch(`${path}/messages`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }), signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) throw new Error('Request unavailable');
      const result = replySchema.parse(await response.json());
      setText('');
      await refresh().catch(() => {});
      setFeedback(result.messages.map(message => message.text).join(' '));
    } catch { setFeedback('Couldn’t verify the result. Use “Check status” before sending again.'); }
    finally { setBusy(false); }
  }

  return <main className="container page">
    <h1>Delivery support</h1>
    <div aria-live="polite">
      {view?.messages.map((message, index) => <p key={index}><strong>{message.role === 'customer' ? 'You' : message.role === 'human' ? 'Delivery desk' : 'Delivery'}:</strong> {message.text}</p>)}
    </div>
    <form onSubmit={send}>
      <label htmlFor="reply">Your reply</label>{' '}
      <textarea id="reply" value={text} onChange={event => setText(event.target.value)} maxLength={600} disabled={!view || busy || view.status === 'stopped'} required />{' '}
      <button type="submit" disabled={!view || busy || view.status === 'stopped'}>Send</button>
    </form>
    <p role="status">{feedback || (view?.status === 'pending' ? 'The request is not confirmed yet.' : '')}</p>
    <button type="button" className="button-outline" disabled={busy} onClick={() => { void refresh().then(() => setFeedback('')).catch(() => setFeedback('Couldn’t refresh the conversation.')); }}>Check status</button>
    {view && <section><h2>Shipment timeline</h2><ol>
      {view.timeline.map((entry, index) => <li key={index}>{timelineLabels[entry.kind]}{entry.booking ? ` — ${entry.booking.date}, ${entry.booking.slot} (IST)` : ''}</li>)}
    </ol></section>}
  </main>;
}
