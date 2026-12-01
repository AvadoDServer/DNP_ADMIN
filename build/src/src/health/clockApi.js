/**
 * The box's clock (DAPPMANAGER 10.0.65 and newer; callers check canFixClock
 * first, so an older core never gets these calls).
 *
 *   getClock() -> { offsetAtBootSeconds, rtcLocal, synced, timeDaemon, readAt } | null
 *   fixClock() -> the hardware clock in UTC and chrony; its progress and
 *     result are toasts. A second click while one runs joins it.
 *
 * HealthProvider reads the clock again when a fix ends (subscribeClockFix).
 */

// Loaded on first use: API/rpcMethods brings the WAMP session and the whole
// redux store with it, which HealthProvider (and its tests) must not import.
const rpc = () => import("API/rpcMethods").then(m => m.default);

export const FIX_PROGRESS_TEXT = "Fixing the clock… this can take a few minutes";

const listeners = new Set();
let running = null;

export function getClock() {
  return rpc().then(api => api.getClock({}));
}

export function fixClock() {
  if (!running) {
    running = rpc()
      .then(api => api.fixClock({}, { toastMessage: FIX_PROGRESS_TEXT }))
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
