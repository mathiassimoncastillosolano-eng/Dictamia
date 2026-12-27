import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';

if (typeof window !== 'undefined') {
  const { syncConfig } = await import('../src/sync');
  syncConfig.delay = 15; syncConfig.retry = 60;
  const { cleanup } = await import('@testing-library/react');
  afterEach(() => { cleanup(); localStorage.clear(); });
  Object.defineProperty(window, 'matchMedia', { writable: true, value: (q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null }) });
}
