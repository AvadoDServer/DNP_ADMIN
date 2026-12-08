/**
 * The box's clock (DAPPMANAGER 10.0.65 and newer; callers check canFixClock
 * first, so an older core never gets these calls).
 *
 *   getClock() -> { offsetAtBootSeconds, rtcLocal, synced, timeDaemon, readAt } | null
 *   fixClock() -> the hardware clock in UTC and chrony; its progress and
 *     result are toasts. A second click while one runs joins it.
 *
 * HealthProvider reads the clock again when a fix ends (subscribeClockFix).
 *
 * In mock mode (`yarn dev`, REACT_APP_MOCK_DATA=true) both are served from
 * mockClock in src/mockState.js; open the Admin with `?mock=clock-off` to see
 * the finding. The mock fix shows the same toasts and succeeds after 3 s.
 */

// Loaded on first use: API/rpcMethods brings the WAMP session and the whole
// redux store with it, which HealthProvider (and its tests) must not import.
const rpc = () => import("API/rpcMethods").then(m => m.default);

export const FIX_PROGRESS_TEXT = "Fixing the clock… this can take a few minutes";

const listeners = new Set();
let running = null;

let mockClockNow = null;
const mockMode = () => Boolean(import.meta.env.REACT_APP_MOCK_DATA);
const loadMockClock = () =>
  mockClockNow ? Promise.resolve(mockClockNow) : import("../mockState").then(m => (mockClockNow = m.mockClock(m.mockScenario())));

async function mockFix() {
  const { default: Toast } = await import("components/toast/Toast");
  const toast = new Toast({ message: FIX_PROGRESS_TEXT, pending: true });
  await new Promise(resolve => setTimeout(resolve, 3000));
  // What most real boxes answer: the hardware clock is fixed, chrony can't be
  // installed, and the finding still goes away.
  mockClockNow = { ...(await loadMockClock()), rtcLocal: false };
  toast.resolve({
    success: true,
    message:
      "Clock: the built-in clock is set correctly; chrony could not be installed (the time service in use (systemd-timesyncd 247.3-7+deb11u2) could not be saved for a way back, so chrony was not installed), so the standard time service keeps the time as before",
  });
}

export function getClock() {
  if (mockMode()) return loadMockClock().then(c => ({ ...c }));
  return rpc().then(api => api.getClock({}));
}

export function fixClock() {
  if (!running) {
    running = (mockMode() ? mockFix() : rpc().then(api => api.fixClock({}, { toastMessage: FIX_PROGRESS_TEXT })))
      .finally(() => {
        running = null;
        for (const fn of listeners) fn();
      });
  }
  return running;
}

/** fn runs after every fix, whatever its result; returns the unsubscribe */
export function subscribeClockFix(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
