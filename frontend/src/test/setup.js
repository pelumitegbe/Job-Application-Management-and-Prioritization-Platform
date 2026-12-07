import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, vi } from 'vitest';

// Pages are lazy-loaded in the app (App.jsx). Loading their modules once here
// keeps tests that use fake timers from racing the first real dynamic import;
// React.lazy still suspends on first render, so the route fallback still shows.
beforeAll(async () => {
  await Promise.all([
    import('../pages/Applications'),
    import('../pages/BulkAddApplications'),
    import('../pages/Priorities'),
    import('../pages/ActionCenter'),
    import('../pages/Calendar'),
    import('../pages/Settings'),
  ]);
});

beforeEach(() => {
  vi.stubEnv('VITE_API_BASE_URL', 'http://api.test');
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});
