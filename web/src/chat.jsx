import { useCallback, useEffect, useState } from 'react';
import { chatSchema, replySchema } from '@dellivery/shared/chat';

const labels = {
  opened: 'Conversation opened', reattempt_queued: 'Reattempt requested', reattempt_unknown: 'Booking not yet confirmed',
  reattempt_rejected: 'Booking not accepted', reattempt_committed: 'Reattempt booked',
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

  return <main>
    <h1>Delivery reattempt</h1>
    <div aria-live="polite">
      {view?.messages.map((message, index) => <p key={index}><strong>{message.role === 'agent' ? 'Delivery' : 'You'}:</strong> {message.text}</p>)}
    </div>
    <form onSubmit={send}>
      <label htmlFor="reply">Day and slot</label>{' '}
      <input id="reply" value={text} onChange={event => setText(event.target.value)} maxLength={600} disabled={!view || busy || view.status !== 'awaiting_slot'} required />{' '}
      <button type="submit" disabled={!view || busy || view.status !== 'awaiting_slot'}>Send</button>
    </form>
    <p role="status">{feedback || (view?.status === 'pending' ? 'The booking is not confirmed yet.' : '')}</p>
    <button type="button" disabled={busy} onClick={() => { void refresh().then(() => setFeedback('')).catch(() => setFeedback('Couldn’t refresh the conversation.')); }}>Check status</button>
    {view && <section><h2>Shipment timeline</h2><ol>
      {view.timeline.map((entry, index) => <li key={index}>{labels[entry.kind]}{entry.booking ? ` — ${entry.booking.date}, ${entry.booking.slot} (IST)` : ''}</li>)}
    </ol></section>}
  </main>;
}
