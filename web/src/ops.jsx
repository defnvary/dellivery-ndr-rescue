import { useCallback, useEffect, useState } from 'react';
import { timelineLabels } from './chat.jsx';
import { casesSchema, detailSchema } from './ops-data.ts';

const prefix = '/api/ops';
const blank = { status: '', brand: '', reason: '', lang: '', age: '', window: 'all', page: '1' };
const statuses = { active: 'Active', needs_ops: 'Needs ops', resolved: 'Resolved', closed: 'Closed', opted_out: 'Opted out' };
const writeState = { queued: 'Pending (queued)', in_flight: 'Pending (in flight)', unknown: 'Pending (outcome unknown)', committed: 'Committed', rejected: 'Failed (rejected)', canceled: 'Canceled before dispatch' };
const languageLabels = { en: 'English', hinglish: 'Hinglish', hi: 'Hindi', ta: 'Tamil' };
const actions = { reattempt: 'Reattempt', address: 'Address correction', 'payment-mode': 'Prepaid', rto: 'Return', 'opt-out': 'Opt-out' };
const safeErrors = {
  authentication_required: 'Session expired. Sign in again.', invalid_credentials: 'Email or password was not accepted.',
  stale_case: 'The case changed. Review the refreshed case before trying again.', messages_suppressed: 'STOP is active. No message was sent.',
  human_ownership_required: 'Take over this case first.', cannot_resolve: 'A pending write or existing resolution blocks this action.',
  login_rate_limited: 'Too many sign-in attempts. Wait a minute before trying again.', origin_not_allowed: 'Sign in from the configured demo site.',
};

/** @param {string} path @param {object | undefined} [payload] @param {AbortSignal | undefined} [signal] */
async function api(path, payload, signal) {
  const response = await fetch(`${prefix}${path}`, { signal: signal ?? AbortSignal.timeout(8000), cache: 'no-store',
    ...(payload ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : {}) });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    const code = /** @type {keyof typeof safeErrors} */ (result.error);
    throw Object.assign(new Error(safeErrors[code] || (response.status === 404 ? 'This ops resource is unavailable.' : 'Could not reach the delivery desk. Try again.')), { status: response.status });
  }
  return response.json();
}

/** @param {string} at */
const time = at => new Date(at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

export function Ops() {
  const [filters, setFilters] = useState(blank);
  const [inbox, setInbox] = useState(/** @type {import('./ops-data.ts').Cases | null} */ (null));
  const [detail, setDetail] = useState(/** @type {import('./ops-data.ts').Detail | null} */ (null));
  const [mode, setMode] = useState('checking');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);

  const report = useCallback((/** @type {unknown} */ error) => {
    if (/** @type {{status?: number}} */ (error)?.status === 401) { setMode('login'); setInbox(null); setDetail(null); }
    setFeedback(error instanceof Error ? error.message : 'The request could not complete.');
  }, []);
  const reload = useCallback(async (signal = AbortSignal.timeout(8000)) => {
    const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
    const data = casesSchema.parse(await api(`/conversations?${query}`, undefined, signal));
    if (!signal.aborted) { setInbox(data); setMode('inbox'); }
  }, [filters]);
  useEffect(() => {
    const controller = new AbortController();
    void reload(AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])).catch(error => {
      if (controller.signal.aborted) return;
      if (error.status === 401) setMode('login');
      else { setMode(previous => previous === 'inbox' ? previous : 'unavailable'); report(error); }
    });
    return () => controller.abort();
  }, [reload, report]);

  /** @param {import('react').FormEvent<HTMLFormElement>} event */
  async function login(event) {
    event.preventDefault();
    setBusy(true); setFeedback('');
    try { await api('/login', { email, password }); setPassword(''); await reload(); }
    catch (error) { setPassword(''); report(error); }
    finally { setBusy(false); }
  }
  async function logout() {
    setBusy(true);
    try { await api('/logout', {}); setInbox(null); setDetail(null); setFeedback(''); setMode('login'); }
    catch (error) { report(error); }
    finally { setBusy(false); }
  }
  /** @param {string} id */
  async function show(id) {
    setBusy(true); setFeedback(''); setText(''); setNote('');
    try { setDetail(detailSchema.parse(await api(`/conversations/${id}`))); }
    catch (error) { report(error); }
    finally { setBusy(false); }
  }
  /** @param {'takeover'|'release'|'messages'|'notes'|'resolve'} action @param {string | undefined} [body] */
  async function mutate(action, body) {
    if (busy || !detail) return;
    const id = detail.id;
    setBusy(true); setFeedback('');
    try {
      const updated = await api(`/conversations/${id}/${action}`, { version: detail.version, ...(body === undefined ? {} : { text: body }) });
      setDetail(detailSchema.parse(updated));
      if (action === 'messages') setText('');
      if (action === 'notes') setNote('');
      setFeedback(({ takeover: 'Takeover saved.', release: 'Released to automation.', messages: 'Human reply sent.', notes: 'Private note saved.', resolve: 'Resolved by delivery desk.' })[action]);
      await reload();
    } catch (error) {
      report(error);
      if (/** @type {{status?: number}} */ (error)?.status === 409) {
        await api(`/conversations/${id}`).then(data => setDetail(detailSchema.parse(data))).catch(report);
      }
    } finally { setBusy(false); }
  }
  /** @param {keyof typeof blank} name @param {string} value */
  function filter(name, value) {
    setFeedback(''); setFilters(previous => ({ ...previous, ...(name === 'page' ? {} : { page: '1' }), [name]: value }));
  }
  const m = inbox?.metrics;
  const stopped = detail?.status === 'opted_out';
  return <main className="container page ops">
    <a href="/">Dellivery NDR Rescue</a>
    <h1>Delivery ops</h1>
    <p>Synthetic demo tenant only. Evaluator cases are not shown.</p>
    {mode === 'checking' && <p>Checking session…</p>}
    {mode === 'unavailable' && <button onClick={() => { setFeedback(''); void reload().catch(report); }}>Retry inbox</button>}
    {mode === 'login' && <form className="ops-form-row" onSubmit={login}>
      <h2>Operator sign-in</h2>
      <label>Operator email <input type="email" required autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} /></label>
      <label>Password <input type="password" required autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} /></label>
      <button disabled={busy}>Sign in</button>
    </form>}
    <p role="status">{feedback}</p>
    {mode === 'inbox' && inbox && <>
      <button className="button-outline" disabled={busy} onClick={() => { void logout(); }}>Sign out</button>{' '}
      <button className="button-outline" disabled={busy} onClick={() => { void reload().catch(report); }}>Refresh inbox</button>
      <section aria-label="Demo cohort metrics">
        <h2>Demo cohort metrics</h2>
        <p>Metrics use brand and opening-period filters only. Contacted means chat initiated, not message delivered.</p>
        {m && <dl className="metrics">
          <div><dt>Contacted (chat initiated)</dt><dd>{m.contacted}</dd></div>
          <div><dt>Resolved</dt><dd>{m.resolved} ({m.rto} returns, {m.human} human)</dd></div>
          <div><dt>Rescued % (committed recovery actions, not deliveries)</dt><dd>{m.rescuedPercent === null ? '—' : `${m.rescuedPercent.toFixed(1)}% (${m.rescued}/${m.contacted})`}</dd></div>
          <div><dt>Median time to resolve</dt><dd>{m.medianResolveMs === null ? '—' : `${(m.medianResolveMs / 60000).toFixed(1)} min`} · {m.unresolved} unresolved</dd></div>
        </dl>}
      </section>
      <section aria-label="Inbox">
        <h2>Inbox</h2>
        <div className="filters">
          <label>Status <select value={filters.status} onChange={event => filter('status', event.target.value)}><option value="">All</option>{Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label>Failure reason <select value={filters.reason} onChange={event => filter('reason', event.target.value)}><option value="">All</option>{inbox.reasons.map(reason => <option key={reason}>{reason}</option>)}</select></label>
          <label>Brand <select value={filters.brand} onChange={event => filter('brand', event.target.value)}><option value="">All</option>{inbox.brands.map(brand => <option key={brand}>{brand}</option>)}</select></label>
          <label>Language <select value={filters.lang} onChange={event => filter('lang', event.target.value)}><option value="">All</option>{Object.entries(languageLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label>Case age <select value={filters.age} onChange={event => filter('age', event.target.value)}><option value="">All</option><option value="under_hour">Under 1 hour</option><option value="one_to_day">1–24 hours</option><option value="over_day">24 hours or older</option></select></label>
          <label>Opening period <select value={filters.window} onChange={event => filter('window', event.target.value)}><option value="all">All retained</option><option value="day">Last 24 hours</option><option value="week">Last 7 days</option></select></label>
        </div>
        {!inbox.rows.length ? <p>No cases match.</p> : <div className="table-wrap"><table><thead><tr><th>Case</th><th>Brand</th><th>Reason</th><th>Language</th><th>Status</th><th>Owner</th><th>Age</th></tr></thead><tbody>
          {inbox.rows.map(row => <tr key={row.id}><td><button className="button-outline" disabled={busy} onClick={() => { void show(row.id); }}>Open case {row.id.slice(-5)}</button></td><td>{row.brand}</td><td>{row.reason}</td>
            <td>{languageLabels[row.lang]}</td><td>{statuses[row.status]}</td><td>{row.owner === 'human' ? 'Human' : 'Bot'}</td><td>{row.ageMinutes === null ? '—' : `${row.ageMinutes} min`}</td></tr>)}
        </tbody></table></div>}
        {inbox.total > inbox.pageSize && <p><button onClick={() => filter('page', String(inbox.page - 1))} disabled={inbox.page <= 1}>Previous</button> Page {inbox.page}{' '}
          <button onClick={() => filter('page', String(inbox.page + 1))} disabled={inbox.page * inbox.pageSize >= inbox.total}>Next</button></p>}
      </section>
      {detail && <section aria-label="Case detail">
        <h2>Case detail</h2>
        <p>{detail.brand} · {detail.reason} · {statuses[detail.status]}</p>
        <p>Owner: {detail.owner === 'human' ? 'Human' : 'Bot'}</p>
        <a href={`/#chat=${detail.id}`} target="_blank" rel="noreferrer">Open customer chat</a>{' '}
        <button className="button-outline" disabled={busy} onClick={() => { void show(detail.id); }}>Refresh case</button>
        <h3>TMS write</h3>
        {[detail.command, detail.optOut].some(Boolean) ? <ul>{[detail.command, detail.optOut].map(command => command && <li key={command.action}>
          {actions[/** @type {keyof typeof actions} */ (command.action)] ?? command.action}: {writeState[command.state]} · {command.attempts} attempts
          {command.booking && ` · ${command.booking.date}, ${command.booking.slot} (IST)`}</li>)}</ul> : <p>No write staged.</p>}
        {detail.owner === 'human' && (detail.command?.state === 'in_flight' || detail.command?.state === 'unknown') && <p>This write may already have reached TMS. Takeover did not cancel it.</p>}
        {stopped ? <p>STOP is active. Human and bot replies are blocked.</p> : detail.owner === 'bot'
          ? <button disabled={busy || detail.status === 'closed'} onClick={() => { void mutate('takeover'); }}>Take over</button>
          : <><button disabled={busy} onClick={() => { void mutate('release'); }}>Release to bot</button>{' '}
            <button disabled={busy || detail.status === 'resolved' || ['in_flight', 'queued', 'unknown'].includes(detail.command?.state ?? '')}
              onClick={() => { void mutate('resolve'); }}>Mark resolved</button>
            <form className="ops-form-row" onSubmit={event => { event.preventDefault(); void mutate('messages', text); }}>
              <label>Human reply <textarea required maxLength={600} value={text} onChange={event => setText(event.target.value)} /></label>
              <button disabled={busy || !text.trim()}>Send human reply</button>
            </form></>}
        <h3>Transcript</h3><ol>{detail.messages.map((item, index) => <li key={index}><strong>{item.role}:</strong> {item.text}</li>)}</ol>
        <h3>Shipment timeline</h3><ol>{detail.timeline.map((item, index) => <li key={index}>{time(item.at)} IST · {timelineLabels[item.kind]}
          {item.booking ? ` · ${item.booking.date}, ${item.booking.slot}` : ''}</li>)}</ol>
        <h3>Private ops notes</h3><ul>{detail.notes.map((item, index) => <li key={index}>{time(item.at)}: {item.text}</li>)}</ul>
        <form className="ops-form-row" onSubmit={event => { event.preventDefault(); void mutate('notes', note); }}>
          <label>Internal note <textarea required maxLength={600} value={note} onChange={event => setNote(event.target.value)} /></label>
          <button disabled={busy || !note.trim()}>Save note</button>
        </form>
      </section>}
    </>}
  </main>;
}
