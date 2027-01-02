import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import App from './App.tsx';
import { Stopped } from './components/Stopped';
import {initManifold} from './utils/manifoldBoolean';
import './index.css';

// Autora's phone window (components/CadWindow.tsx adds ?phone=1): the tool measurements every Autora window shares on a
// phone, see index.css.
try {
  const address = new URLSearchParams(window.location.search);
  if (address.get('phone') === '1') document.documentElement.dataset.phone = '1';
  // Autora's light or dark, for the first paint; its colours follow as soon as the app is up (embed.ts).
  if (address.get('scheme') === 'light') document.documentElement.dataset.scheme = 'light';
} catch {
  /* no address to read: the desktop look */
}

// The geometry engine (WebAssembly) starts first, so the first shapes built are exact. If it cannot start,
// the app still works on its fallback.
initManifold(wasmUrl)
  .catch((e) => console.warn('Exact geometry engine did not start; using the fallback.', e))
  .finally(() => {
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <Stopped>
          <App />
        </Stopped>
      </StrictMode>,
    );
  });
