import React, { useState } from "react";
import { cn } from "components/ui/cn";
import { StatusDot } from "components/ui/StatusPill";
import { clientsByRole, NETWORKS, ROLES } from "health/clients";
import { epochProgress } from "health/chainProgress";
import { useHealth } from "health/HealthProvider";
import { useMode } from "settings/ModeProvider";

// chainData entries (services/chainData) are keyed by DAPPMANAGER's
// shortNameCapitalized(dnpName), e.g. "Nimbus", "Nimbus-holesky" — match the
// exact short name, case-insensitively (a substring match would wrongly let
// "nimbus" match "nimbus-holesky" on a different network).
function findChainEntry(chainData, pkgName) {
  const short = String(pkgName).split(".")[0].toLowerCase();
  return (chainData || []).find(c => c && String(c.name).toLowerCase() === short) || null;
}

function findSample(samples, client) {
  return (samples || []).find(s => s.client === client.promClient && s.network === client.network) || null;
}

// What the client says about itself, from the DAPPMANAGER's getDiagnostics
// (10.0.53 and newer). The main source: the DAPPMANAGER sends chainData only
// for apps with a "chain" in their manifest, and no consensus client has one.
function ownState(check) {
  const api = check && check.api;
  if (!api) return null;
  if (!api.reachable) return { state: "error", message: api.error };
  const s = api.syncing;
  if (!s) return null;
  if (s.isSyncing) return { state: "syncing" };
  if (s.elOffline || s.isOptimistic) return { state: "waiting" };
  return { state: "synced" };
}

// One of: "stopped", "error" (the DAPPMANAGER couldn't reach the client to
// ask; a chainData entry is then `{ error: true, message }` without `syncing`,
// so it must never fall through to "synced"), "syncing", "waiting" (the
// execution client is missing or behind), "behind" (synced by its own word,
// but Prometheus shows it more than 2 slots behind wall-clock), "synced" (in
// step, with or without metrics to confirm it), "unknown" (nothing yet).
function chainState({ pkg, chainEntry, check, progress }) {
  if (pkg.running === false) return { state: "stopped" };
  const said = chainEntry
    ? { state: chainEntry.error ? "error" : chainEntry.syncing ? "syncing" : "synced", message: chainEntry.message }
    : ownState(check) || { state: progress ? "synced" : "unknown" };
  return said.state === "synced" && progress && progress.behind > 2 ? { state: "behind" } : said;
}

const DOT_TONE = {
  unknown: "neutral",
  stopped: "neutral",
  error: "warning",
  syncing: "warning",
  waiting: "warning",
  behind: "warning",
  synced: "success",
};

function simpleSentence(clientLabel, state, progress) {
  if (state === "unknown") return "Waiting for chain data.";
  if (state === "stopped") return `${clientLabel} is stopped.`;
  if (state === "error") return `${clientLabel} can't be reached.`;
  if (state === "waiting") return `${clientLabel} is waiting for its execution client.`;
  if (state === "syncing") return `${clientLabel} is syncing with the network.`;
  if (state === "behind") return `${clientLabel} is ${progress.behind} slots behind.`;
  return progress ? `${clientLabel} is in step with the network.` : `${clientLabel} is synced.`;
}

// Controller ruling (2026-09-23): behind 0-2 reads the same as in step —
// only a >2-slot gap is worth calling out, and "ahead" (a client whose head
// is past this tab's wall-clock estimate — clock drift, a stale `now`) never
// shows a negative "behind" number.
function behindLabel(progress) {
  if (progress.ahead > 0 || progress.behind <= 2) return "In step with the network";
  return `${progress.behind} slots behind`;
}

const CELL_TONE = {
  seen: "bg-success",
  missing: "bg-success/40",
  now: "bg-accent",
  future: "bg-border",
};

function EpochStrip({ progress, networkLabel, clientLabel, peers }) {
  const seenCount = progress.cells.filter(c => c === "seen").length;
  const missingCount = progress.cells.filter(c => c === "missing").length;
  return (
    // Three columns only from xl: below that the strip gets the panel's full
    // width, so cells never shrink to a couple of pixels (e.g. 640-1200 px
    // with the sidebar docked). On phones the epoch wraps into two rows so
    // each cell keeps a usable width down to 320 px.
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[260px_minmax(0,1fr)_150px] xl:items-center xl:gap-7">
      <div className="flex flex-col gap-1">
        <span className="text-[0.8125rem] text-fg-muted">{`${networkLabel}, via ${clientLabel}`}</span>
        <span className="font-display text-xl font-bold text-fg">{`Epoch ${progress.epoch}`}</span>
      </div>
      <div
        data-testid="epoch-cells"
        className="grid grid-cols-[repeat(var(--epoch-cols-narrow),minmax(0,1fr))] gap-1 sm:grid-cols-[repeat(var(--epoch-cols),minmax(0,1fr))]"
        style={{
          "--epoch-cols": progress.cells.length,
          "--epoch-cols-narrow": Math.ceil(progress.cells.length / 2),
        }}
        aria-label={`Slots in this epoch: ${seenCount} seen, ${missingCount} not seen yet, now at slot ${progress.slotInEpoch}`}
      >
        {progress.cells.map((cell, i) => (
          <span key={i} aria-hidden="true" className={cn("h-[26px] rounded-[5px]", CELL_TONE[cell])} />
        ))}
      </div>
      <div className="flex flex-col gap-1 xl:text-right">
        <span className="font-display text-lg font-bold text-fg">{behindLabel(progress)}</span>
        {peers && <span className="text-[0.8125rem] text-fg-muted">{`${peers.value} peer${peers.value === 1 ? "" : "s"}`}</span>}
      </div>
    </div>
  );
}


// Mainnet first, then Gnosis, then the rest in install order.
const NETWORK_ORDER = ["mainnet", "gnosis"];
function networkRank(network) {
  const i = NETWORK_ORDER.indexOf(network);
  return i === -1 ? NETWORK_ORDER.length : i;
}

// Every installed app that follows a chain gets its own row (a box can follow
// Ethereum and Gnosis at the same time). Clients on retired networks are
// left out, unless they are all the box has.
export function chainClients(packages) {
  const all = clientsByRole(packages, ROLES.CONSENSUS).filter(({ client }) => client.followsChain);
  const live = all.filter(({ client }) => !(NETWORKS[client.network] && NETWORKS[client.network].retired));
  const shown = live.length > 0 ? live : all.slice(0, 1);
  return shown
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => networkRank(a.entry.client.network) - networkRank(b.entry.client.network) || a.index - b.index)
    .map(({ entry }) => entry);
}

function ChainRow({ pkg, client, chainData, check, metrics, metricsFetchedAt, checkedAt, isAdvanced }) {
  const [detailsOpen, setDetailsOpen] = useState(false);

  const networkLabel = (NETWORKS[client.network] && NETWORKS[client.network].label) || client.network;
  const chainEntry = findChainEntry(chainData, pkg.name);
  const headSample = metrics && findSample(metrics.headSlot, client);
  // Measure the head sample against the wall clock at the moment it was
  // fetched: `checkedAt` moves every 5 s (stats poll) while the sample is
  // refreshed only every 60 s, so using it would call a synced client
  // "behind" for most of every minute.
  const sampleAt = (metricsFetchedAt || checkedAt).getTime();
  const progress = headSample
    ? epochProgress({ network: client.network, headSlot: headSample.value, now: sampleAt })
    : null;
  const peersSample = metrics && findSample(metrics.peers, client);

  const { state, message } = chainState({ pkg, chainEntry, check, progress });
  const sentence = simpleSentence(client.label, state, progress);
  const metricsUnavailable = metrics == null;
  const expanded = isAdvanced || detailsOpen;

  const simpleLine = (
    <div className="flex min-w-0 flex-wrap items-center gap-3.5">
      <StatusDot tone={DOT_TONE[state]} />
      <span className="font-semibold text-fg">{`Following ${networkLabel}`}</span>
      <span className="text-fg-muted">{sentence}</span>
    </div>
  );

  return (
    <div className="flex flex-col gap-4" data-testid="chain-row">
      {!expanded ? (
        <div className="flex flex-wrap items-center gap-3.5">
          {simpleLine}
          <button
            type="button"
            className="ml-auto flex-shrink-0 font-semibold text-accent hover:underline"
            aria-expanded={false}
            onClick={() => setDetailsOpen(true)}
          >
            Show details
          </button>
        </div>
      ) : (
        <>
          {state === "stopped" ? (
            simpleLine
          ) : state === "error" ? (
            <div className="flex flex-col gap-2">
              {simpleLine}
              {message && <p className="mb-0 break-words text-sm text-fg-subtle">{message}</p>}
            </div>
          ) : metricsUnavailable ? (
            <div className="flex flex-col gap-2">
              {simpleLine}
              <p className="mb-0 text-sm text-fg-subtle">Install monitoring to see the chain strip.</p>
            </div>
          ) : progress ? (
            <EpochStrip progress={progress} networkLabel={networkLabel} clientLabel={client.label} peers={peersSample} />
          ) : (
            simpleLine
          )}
          {!isAdvanced && (
            <button
              type="button"
              className="self-start font-semibold text-accent hover:underline"
              aria-expanded={true}
              onClick={() => setDetailsOpen(false)}
            >
              Hide details
            </button>
          )}
        </>
      )}
    </div>
  );
}

/**
 * ChainStatus — Home's chain line (replaces ChainLine on Home).
 *
 * Simple: one line — status light, "Following <network>", a plain sentence,
 * and a "Show details" link that expands the strip inline for this visit
 * only (component state — it does not switch the global Simple/Advanced
 * mode).
 * Advanced (global mode, or expanded via "Show details"): the epoch strip,
 * "N slots behind"/"In step with the network", and peers — or, when
 * Prometheus metrics aren't available, the simple line plus a note to
 * install monitoring.
 *
 * One row per installed consensus client (e.g. Ethereum mainnet and Gnosis
 * on the same box), each with its own "Show details". Clients on retired
 * networks are left out unless they are the only ones. Hidden entirely when
 * no consensus client is installed.
 */
export default function ChainStatus() {
  const { packages, chainData, diagnostics, metrics, metricsFetchedAt, checkedAt } = useHealth();
  const { isAdvanced } = useMode();

  const clients = chainClients(packages);
  if (clients.length === 0) return null;

  return (
    <section
      aria-label="Chain status"
      className="flex flex-col gap-4 rounded-xl bg-surface px-6 py-[18px] shadow-[0_1px_0_rgb(var(--border))] dark:border dark:border-border dark:shadow-none"
    >
      {clients.map(({ pkg, client }, i) => (
        <React.Fragment key={pkg.name}>
          {i > 0 && <hr className="m-0 border-border" />}
          <ChainRow
            pkg={pkg}
            client={client}
            chainData={chainData}
            check={((diagnostics && diagnostics.clients) || []).find(c => c && c.id === pkg.name)}
            metrics={metrics}
            metricsFetchedAt={metricsFetchedAt}
            checkedAt={checkedAt}
            isAdvanced={isAdvanced}
          />
        </React.Fragment>
      ))}
    </section>
  );
}
