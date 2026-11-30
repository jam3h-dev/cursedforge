import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

function App() {
  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-50 flex items-center justify-center">
      <div className="text-center">
        <h1 className="text-4xl font-bold text-emerald-500 mb-4">CursedForge</h1>
        <p className="text-zinc-400">Gothic Arcane Laboratory • Kiroween 2026</p>
        <p className="text-sm text-zinc-600 mt-2">JAM3H (jam3h.dev)</p>
      </div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>
);
