/**
 * The box's base system (which Debian), for the note about an old one
 * (rules/baseSystem.js). From DAPPMANAGER getDiagnostics' host part, which
 * starts a short container on the box, so the answer is kept in this browser
 * for a week instead of asking on every visit.
 */

/** false: no note, and the box is not asked. Off until the text is approved. */
export const SHOW_OLD_BASE_SYSTEM_NOTE = false;

export const BASE_SYSTEM_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const KEY = "avado.baseSystem";
// The box's own details only, no network, log or client checks
const HOST_ONLY = { host: true, network: false, logs: false, clients: false };

/** "Debian GNU/Linux 11 (bullseye)" -> 11; null for anything else */
export function debianRelease(os) {
  const m = String(os || "").match(/^Debian GNU\/Linux (\d+)\b/);
  return m ? Number(m[1]) : null;
}

/** The answer this browser still has for this box, or null */
export function rememberedBaseSystem(nodeid, now = Date.now()) {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null");
    const age = v ? now - v.at : NaN;
    return v && v.nodeid === nodeid && Number.isFinite(v.debian) && age >= 0 && age < BASE_SYSTEM_KEEP_MS ? { debian: v.debian } : null;
  } catch (e) {
    return null;
  }
}

/**
 * @param {object} o
 * - nodeid: which box (one browser can open several)
 * - fetch(kwargs): getDiagnostics
 * @returns {Promise<{ debian: number }|null>} null when it can't be read
 */
export async function readBaseSystem({ nodeid, fetch, now = Date.now() }) {
  const known = rememberedBaseSystem(nodeid, now);
  if (known) return known;
  try {
    const d = await fetch(HOST_ONLY);
    const debian = debianRelease(d && d.host && d.host.os);
    if (debian === null) return null;
    try {
      localStorage.setItem(KEY, JSON.stringify({ nodeid, debian, at: now }));
    } catch (e) {
      // private mode or blocked storage: asked again on the next visit
    }
    return { debian };
  } catch (e) {
    console.debug(`base system not read: ${e && e.message}`);
    return null;
  }
}
