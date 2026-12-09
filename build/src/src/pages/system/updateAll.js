import semver from "semver";

// "Update all" on the Updates page: installs every available update one at a
// time, each the same way as its own Update button (by name, latest version).
//
// Order: the apps first, then the system apps (Remote Access, WiFi, DNS, ...),
// then the Admin, and the Dappmanager last because it restarts itself. Remote
// Access, WiFi, the Admin and the Dappmanager can cut this page's connection
// while they update: then it waits for the connection and checks the version.

export const DAPPMANAGER = "dappmanager.dnp.dappnode.eth";
export const ADMIN = "admin.dnp.dappnode.eth";
// From this version the Dappmanager queues installs one at a time. Before it,
// an install could run beside the auto-updater's, and a core update next to
// another one could leave the Admin dead.
const QUEUES_INSTALLS_FROM = "10.0.54";

function rank(name, pkg) {
  if (name === DAPPMANAGER) return 3;
  if (name === ADMIN) return 2;
  return pkg && pkg.isCore ? 1 : 0;
}

/**
 * @param {object} updates { [name]: { from, to } }
 * @param {object[]} installed [{ name, version, isCore }]
 * @returns {{ names: string[], dappmanagerOnly: boolean }}
 */
export function planUpdateAll(updates, installed) {
  const names = Object.keys(updates || {});
  const byName = name => (installed || []).find(p => p.name === name);
  const dm = byName(DAPPMANAGER);
  const dmVersion = dm && semver.valid(semver.coerce(dm.version));
  if (names.includes(DAPPMANAGER) && dmVersion && semver.lt(dmVersion, QUEUES_INSTALLS_FROM))
    return { names: [DAPPMANAGER], dappmanagerOnly: true };
  const ordered = names
    .map((name, i) => ({ name, i, r: rank(name, byName(name)) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(x => x.name);
  return { names: ordered, dappmanagerOnly: false };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * Runs the updates in order and stops at the first one that fails.
 * @param {object} deps
 * - install(name): resolves when the Dappmanager has installed it
 * - isOpen(): whether this page's connection to the box is open
 * - listInstalled(): [{ name, version }]
 * - onProgress({ name, index, state: updating|reconnecting|done|failed, error })
 * @returns {Promise<{ ok: true } | { ok: false, name, error }>}
 */
export async function runUpdateAll({
  names,
  updates,
  install,
  isOpen,
  listInstalled,
  onProgress = () => {},
  pollMs = 2000,
  connectionTimeoutMs = 15 * 60 * 1000,
  versionTries = 30,
}) {
  const fail = (name, index, error) => {
    onProgress({ name, index, state: "failed", error });
    return { ok: false, name, error };
  };

  for (const [index, name] of names.entries()) {
    const to = (updates[name] || {}).to;
    onProgress({ name, index, state: "updating" });
    try {
      await install(name);
      onProgress({ name, index, state: "done" });
      continue;
    } catch (e) {
      // A real failure: the connection is still open
      await sleep(pollMs);
      if (isOpen()) return fail(name, index, e.message);
    }

    // The connection dropped while it updated: wait for it, then check
    onProgress({ name, index, state: "reconnecting" });
    const deadline = Date.now() + connectionTimeoutMs;
    while (!isOpen()) {
      if (Date.now() > deadline) return fail(name, index, "Lost the connection to your AVADO");
      await sleep(pollMs);
    }
    let updated = false;
    for (let i = 0; i < versionTries && !updated; i++) {
      try {
        const pkg = (await listInstalled()).find(p => p.name === name);
        updated = Boolean(pkg && to && pkg.version === to);
      } catch (e) {
        // the Dappmanager may still be starting
      }
      if (!updated) await sleep(pollMs);
    }
    if (!updated) return fail(name, index, `still not on ${to} after the connection came back`);
    onProgress({ name, index, state: "done" });
  }
  return { ok: true };
}
