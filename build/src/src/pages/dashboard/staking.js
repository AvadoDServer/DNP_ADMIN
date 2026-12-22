import { clientsByRole, NETWORKS, ROLES } from "health/clients";
import { epochProgress } from "health/chainProgress";
import { shortTitle } from "./todo";

/**
 * What Home shows about staking: one entry per network this box works on,
 * with the parts a validator needs in the order they depend on each other
 * (execution client, consensus client, validators) and the state of each.
 *
 * Everything here comes from what the Admin already polls: the package list,
 * the DAPPMANAGER's getDiagnostics (10.0.53 and newer, each client's own
 * answer), its chainData, and Prometheus when it is installed.
 */

// chainData entries (services/chainData) are keyed by DAPPMANAGER's
// shortNameCapitalized(dnpName), e.g. "Nimbus", "Nimbus-holesky": match the
// exact short name, case-insensitively (a substring match would wrongly let
// "nimbus" match "nimbus-holesky" on a different network).
function findChainEntry(chainData, pkgName) {
  const short = String(pkgName).split(".")[0].toLowerCase();
  return (chainData || []).find(c => c && String(c.name).toLowerCase() === short) || null;
}

const findSample = (samples, client) =>
  (samples || []).find(s => s.client === client.promClient && s.network === client.network) || null;

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "40 minutes", "17 hours", "3 days" */
export function roughDuration(seconds) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 120) return plural(minutes, "minute");
  const hours = Math.round(minutes / 60);
  return hours < 48 ? plural(hours, "hour") : plural(Math.round(hours / 24), "day");
}

// "84%", never "100%" for a client that says it is not done
function percent(ratio) {
  if (typeof ratio !== "number" || !Number.isFinite(ratio) || ratio <= 0) return null;
  return `${Math.min(99, Math.floor(ratio * 100))}%`;
}

/*
 * States: "stopped", "error" (it does not answer), "syncing", "waiting" (its
 * execution client is missing or behind), "behind" (synced by its own word,
 * but more than 2 slots behind by the metrics), "synced", "running" (nothing
 * known about its sync). `note` finishes the sentence: "Syncing, 84%".
 */
const fromChainEntry = entry => ({
  state: entry.error ? "error" : entry.syncing ? "syncing" : "synced",
  note: entry.syncing ? percent(entry.progress) : null,
  message: entry.message,
});

function executionSays(api) {
  if (!api.reachable) return { state: "error", message: api.error };
  const s = api.syncing;
  if (!s) return { state: "running" };
  return s.synced ? { state: "synced" } : { state: "syncing", note: percent(s.currentBlock / s.highestBlock) };
}

function consensusSays(api, network) {
  if (!api.reachable) return { state: "error", message: api.error };
  const s = api.syncing;
  if (!s) return { state: "running" };
  if (s.isSyncing) {
    const slot = NETWORKS[network] && NETWORKS[network].slotSeconds;
    return { state: "syncing", note: slot && s.syncDistance > 0 ? `${roughDuration(s.syncDistance * slot)} behind` : null };
  }
  return { state: s.elOffline || s.isOptimistic ? "waiting" : "synced" };
}

const TONE = {
  synced: "success",
  running: "neutral",
  stopped: "neutral",
  error: "warning",
  syncing: "warning",
  waiting: "warning",
  behind: "warning",
};

const WORDS = {
  synced: "Synced",
  running: "Running",
  stopped: "Stopped",
  error: "Not answering",
  syncing: "Syncing",
  waiting: "Waiting for the execution client",
};

function clientRow({ pkg, client }, { chainData, diagnostics, metrics, sampleAt }) {
  const row = { key: pkg.name, pkg, name: shortTitle(pkg), client, peers: null, keys: null, message: null, progress: null };
  if (pkg.running === false) return { ...row, state: "stopped", tone: TONE.stopped, text: WORDS.stopped };

  const execution = client.role === ROLES.EXECUTION;
  const entry = findChainEntry(chainData, pkg.name);
  const check = ((diagnostics && diagnostics.clients) || []).find(c => c && c.id === pkg.name);
  const api = check && check.api;

  // Measured against the wall clock at the moment the sample was fetched: a
  // sample is up to a minute old, so "now" would call a synced client behind.
  const head = !execution && metrics ? findSample(metrics.headSlot, client) : null;
  const sync = api && api.syncing;
  const net = NETWORKS[client.network];
  const progress = head
    ? epochProgress({ network: client.network, headSlot: head.value, now: sampleAt })
    : !execution && net && sync && typeof sync.headSlot === "number" && sync.syncDistance >= 0
      ? // Without monitoring: the client's own head and how far it says the
        // chain is ahead, so no clock is involved.
        epochProgress({ network: client.network, headSlot: sync.headSlot, now: (net.genesis + (sync.headSlot + sync.syncDistance) * net.slotSeconds) * 1000 })
      : null;

  let said = entry
    ? fromChainEntry(entry)
    : api
      ? execution ? executionSays(api) : consensusSays(api, client.network)
      : { state: head ? "synced" : "running" };
  if (said.state === "synced" && progress && progress.behind > 2) said = { state: "behind" };

  const peersSample = !execution && metrics ? findSample(metrics.peers, client) : null;
  const peers = peersSample ? peersSample.value : api && typeof api.peers === "number" ? api.peers : null;
  const words = said.state === "behind" ? `${progress.behind} slots behind` : WORDS[said.state];

  return {
    ...row,
    state: said.state,
    tone: TONE[said.state],
    text: said.note ? `${words}, ${said.note}` : words,
    peers: said.state === "error" || peers === null ? null : plural(peers, "peer"),
    message: said.message || null,
    progress: said.state === "error" ? null : progress,
    keys: check && check.validators && typeof check.validators.count === "number" ? check.validators.count : null,
  };
}

// The network as a whole follows its best consensus client: a box can keep a
// second, stopped one around.
const BEST_FIRST = ["synced", "behind", "syncing", "waiting", "error", "running", "stopped"];
function summaryOf(following) {
  if (!following.length) return { state: "missing", tone: "warning", text: "Not following the chain" };
  const best = [...following].sort((a, b) => BEST_FIRST.indexOf(a.state) - BEST_FIRST.indexOf(b.state))[0];
  const text = {
    synced: "In step with the network",
    behind: best.text,
    syncing: "Catching up with the network",
    waiting: "Waiting for the execution client",
    error: `${best.name} is not answering`,
    running: "Running",
    stopped: "Not running",
  }[best.state];
  return { state: best.state, tone: best.tone, text };
}

const NETWORK_ORDER = ["mainnet", "gnosis"];
const networkRank = n => (NETWORK_ORDER.includes(n) ? NETWORK_ORDER.indexOf(n) : NETWORK_ORDER.length);

/**
 * @returns {Array} [{ network, label, summary: { state, tone, text }, parts: [{ role,
 *   rows: [row], missing }], progress }], Ethereum mainnet first. [] when the
 *   box has no execution or consensus client. A retired network is left out
 *   unless it is all the box has.
 */
export function stakingNetworks({ packages, chainData, diagnostics, metrics, metricsFetchedAt, checkedAt }) {
  const at = metricsFetchedAt || checkedAt;
  const context = { chainData, diagnostics, metrics, sampleAt: at ? at.getTime() : Date.now() };
  const execution = clientsByRole(packages, ROLES.EXECUTION);
  const consensus = clientsByRole(packages, ROLES.CONSENSUS);
  const mev = clientsByRole(packages, ROLES.MEV);

  const found = [...new Set([...consensus, ...execution].map(({ client }) => client.network))];
  const live = found.filter(n => !(NETWORKS[n] && NETWORKS[n].retired));

  return (live.length ? live : found.slice(0, 1))
    .map((network, index) => ({ network, index }))
    .sort((a, b) => networkRank(a.network) - networkRank(b.network) || a.index - b.index)
    .map(({ network }) => {
      const here = list => list.filter(({ client }) => client.network === network);
      const rowsOf = list => list.map(entry => clientRow(entry, context));

      const following = rowsOf(here(consensus).filter(({ client }) => client.followsChain));
      // Prysm's validator is an app of its own
      const validatorApps = rowsOf(here(consensus).filter(({ client }) => !client.followsChain));
      // ... in every other client the keys live inside the consensus client
      const keyRows = following
        .filter(row => row.client.holdsKeys && row.keys !== null)
        .map(row => ({ key: `keys:${row.key}`, pkg: row.pkg, name: row.keys ? plural(row.keys, "validator key") : "No validator keys yet", in: row.name, tone: row.keys ? row.tone : "neutral" }));

      const parts = [
        { role: "Execution client", rows: rowsOf(here(execution)), missing: "execution" },
        { role: "Consensus client", rows: following, missing: "consensus" },
        {
          role: "Validators",
          rows: [
            ...validatorApps.map(row => ({ ...row, text: row.keys === null ? row.text : plural(row.keys, "validator key") })),
            ...(keyRows.length > 1 ? keyRows.map(row => ({ ...row, name: `${row.name} in ${row.in}` })) : keyRows),
          ],
        },
        {
          role: "Extra rewards",
          extra: true,
          rows: here(mev).map(({ pkg, client }) => ({
            key: pkg.name,
            pkg,
            name: client.label,
            client,
            tone: pkg.running === false ? "neutral" : "success",
            state: pkg.running === false ? "stopped" : "running",
            text: pkg.running === false ? "Stopped" : "Running",
          })),
        },
      ].filter(part => part.rows.length || part.missing);

      const best = following.find(row => row.progress && row.state !== "stopped");
      return {
        network,
        label: (NETWORKS[network] && NETWORKS[network].label) || network,
        summary: summaryOf(following),
        parts,
        progress: best ? best.progress : null,
      };
    });
}

/** Names of the packages Home lists under a network, so its app list can leave them out. */
export const stakingPackageNames = networks =>
  new Set(networks.flatMap(n => n.parts.flatMap(p => p.rows.map(r => r.pkg.name))));
