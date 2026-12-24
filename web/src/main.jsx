import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { readinessSchema } from '@dellivery/shared';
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
      <p className="eyebrow">Sandbox · Infrastructure preview</p>
      <h1>Dellivery NDR Rescue</h1>
      <p>Customer chat, shipment actions, and the operator queue are not available in this build.</p>
      <p className="status" role="status">{status}</p>
    </main>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing application root');
createRoot(root).render(<StrictMode><App /></StrictMode>);
