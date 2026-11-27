import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { isAddress } from 'viem';
import { Demo } from './App';
import './styles.css';

const LiveApp = lazy(() => import('./LiveApp'));
const appId = import.meta.env.VITE_PRIVY_APP_ID?.trim();
const contract = import.meta.env.VITE_PASSPORT_ADDRESS?.trim();

function Prototype() {
  const live = appId && new URLSearchParams(location.search).get('mode') !== 'demo';
  if (live) {
    return <Suspense fallback={<p role="status">Loading sign-in…</p>}>
      <LiveApp appId={appId} contract={contract && isAddress(contract) ? contract : undefined} />
    </Suspense>;
  }
  return <>
    {appId && <p><a href={location.pathname}>Open Base Sepolia</a></p>}
    <Demo />
  </>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><Prototype /></StrictMode>);
