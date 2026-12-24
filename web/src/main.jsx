import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { readinessSchema } from '@dellivery/shared';
import { Chat } from './chat.jsx';
import './style.css';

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
    <main>
      <p className="eyebrow">Sandbox · Delivery reattempt</p>
      <h1>Dellivery NDR Rescue</h1>
      <p>Open a conversation with the private chat link for your shipment.</p>
      <p className="status" role="status">{status}</p>
    </main>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing application root');
const chatId = /^#chat=([A-Za-z0-9_-]{43})$/.exec(window.location.hash)?.[1];
createRoot(root).render(<StrictMode>{chatId ? <Chat id={chatId} /> : <App />}</StrictMode>);
