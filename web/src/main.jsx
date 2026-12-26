import { StrictMode, Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { readinessSchema } from '@dellivery/shared';
import { Chat } from './chat.jsx';
import 'normalize.css/normalize.css';
import 'milligram/dist/milligram.min.css';
import './style.css';

const Ops = lazy(() => import('./ops.jsx').then(module => ({ default: module.Ops })));

function App() {
  const [status, setStatus] = useState('Checking service…');
  useEffect(() => {
    const controller = new AbortController();
    async function check() {
      try {
        const response = await fetch('/readyz', {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4_000)]),
          cache: 'no-store',
        });
        const result = readinessSchema.safeParse(await response.json());
        if (!controller.signal.aborted) {
          setStatus(response.ok && result.success && result.data.status === 'ready' ? 'Service ready' : 'Service unavailable');
        }
      } catch {
        if (!controller.signal.aborted) setStatus('Service unavailable');
      }
    }
    void check();
    return () => controller.abort();
  }, []);
  return (
    <main className="container page">
      <p className="eyebrow">Sandbox · Delivery support</p>
      <h1>Dellivery NDR Rescue</h1>
      <p>Open a conversation with the private chat link for your shipment, or <a href="/ops">sign in to the synthetic demo inbox</a>.</p>
      <section><h2>Judge API</h2><p>Start with <code>POST /api/eval/conversations</code> using your sandbox AWB and TMS key. Reply with <code>POST /api/eval/conversations/&lt;id&gt;/messages</code>. No operator login is needed for judge requests.</p></section>
      <p className="status" role="status">{status}</p>
    </main>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing application root');
const chatId = /^#chat=([A-Za-z0-9_-]{43})$/.exec(window.location.hash)?.[1];
createRoot(root).render(<StrictMode><Suspense fallback={<p role="status">Loading…</p>}>
  {window.location.pathname === '/ops' ? <Ops /> : chatId ? <Chat id={chatId} /> : <App />}
</Suspense></StrictMode>);
