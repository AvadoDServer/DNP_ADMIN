import { NETWORKS } from "health/clients";
import { healthy, syncingDiagnostics } from "health/__tests__/fixtures-diagnostics";
import { roughDuration, stakingNetworks, stakingPackageNames } from "pages/dashboard/staking";

const app = (id, running = true) => ({ name: id.includes(".") ? id : `${id}.avado.dnp.dappnode.eth`, running });
const nimbus = app("nimbus");
const teku = app("teku");
const nethermind = app("avado-dnp-nethermind.public.dappnode.eth");

// Wall slot 100: epoch 3, the 5th slot of the epoch
const now = (NETWORKS.mainnet.genesis + 100 * 12) * 1000;
const network = (overrides = {}) => stakingNetworks({ packages: [nimbus], checkedAt: new Date(now), ...overrides })[0];
const part = (n, role) => n.parts.find(p => p.role === role);
const consensus = overrides => part(network(overrides), "Consensus client").rows[0];
const execution = overrides => part(network(overrides), "Execution client").rows[0];
const head = (value, client = "nimbus") => ({ headSlot: [{ client, network: "mainnet", value }], peers: [{ client, network: "mainnet", value: 16 }] });
const says = (pkg, api, more) => ({ clients: [{ id: pkg.name, api, ...more }] });
const beacon = syncing => ({ reachable: true, peers: 40, syncing: { isSyncing: false, headSlot: 100, syncDistance: 0, isOptimistic: false, elOffline: false, ...syncing } });

describe("which networks Home lists", () => {
  it("none without an execution or consensus client", () => {
    expect(stakingNetworks({ packages: [] })).toEqual([]);
    expect(stakingNetworks({ packages: undefined })).toEqual([]);
    expect(stakingNetworks({ packages: [app("grafana.avado.dappnode.eth"), app("mevboost")] })).toEqual([]);
  });

  it("Ethereum mainnet first, then Gnosis, whatever order the box lists its apps in", () => {
    const found = stakingNetworks({ packages: [app("teku-gnosis"), nimbus] });
    expect(found.map(n => n.label)).toEqual(["Ethereum mainnet", "Gnosis chain"]);
  });

  it("leaves a retired network out, unless it is all there is", () => {
    const old = app("teku-prater");
    expect(stakingNetworks({ packages: [old, nimbus] }).map(n => n.network)).toEqual(["mainnet"]);
    const only = stakingNetworks({ packages: [old] });
    expect(only).toHaveLength(1);
    expect(only[0].label).toMatch(/Goerli/);
  });

  it("names every package it lists, for the app list to leave out", () => {
    const networks = stakingNetworks({ packages: [nimbus, nethermind, app("mevboost"), app("tailscale"), app("teku-prater")] });
    expect([...stakingPackageNames(networks)].sort()).toEqual([nethermind.name, app("mevboost").name, nimbus.name].sort());
  });
});

describe("the parts of a network", () => {
  it("a complete box: every part, in the order they depend on each other", () => {
    const n = network({ packages: [nimbus, app("mevboost"), nethermind], diagnostics: healthy.diagnostics });
    expect(n.parts.map(p => p.role)).toEqual(["Execution client", "Consensus client", "Validators", "Extra rewards"]);
    expect(n.catchingUp).toBe(false);
    expect(n.summary).toEqual({ state: "synced", tone: "success", text: "In step with the network" });
    expect(part(n, "Execution client").rows[0]).toMatchObject({ name: "Nethermind", text: "Synced", peers: "50 peers", tone: "success" });
    expect(part(n, "Consensus client").rows[0]).toMatchObject({ name: "Nimbus", text: "Synced", peers: "78 peers", tone: "success" });
    expect(part(n, "Validators").rows[0]).toMatchObject({ name: "4 validator keys", tone: "success" });
  });

  it("a missing client keeps its place, without a row", () => {
    expect(part(network(), "Execution client")).toMatchObject({ rows: [], missing: "execution" });
    const executionOnly = network({ packages: [nethermind] });
    expect(part(executionOnly, "Consensus client")).toMatchObject({ rows: [], missing: "consensus" });
    expect(executionOnly.summary.text).toBe("Not following the chain");
  });

  it("says when no key is loaded, and nothing when the box does not know", () => {
    const withKeys = count => network({ diagnostics: says(nimbus, beacon(), { validators: count === null ? null : { count } }) });
    expect(part(withKeys(0), "Validators").rows[0]).toMatchObject({ name: "No validator keys yet", tone: "neutral" });
    expect(part(withKeys(1), "Validators").rows[0].name).toBe("1 validator key");
    expect(part(withKeys(null), "Validators")).toBeUndefined();
    expect(part(network(), "Validators")).toBeUndefined();
  });

  it("two clients with keys: each count says which client it belongs to", () => {
    const clients = [nimbus, teku].map((p, i) => says(p, beacon(), { validators: { count: i } }).clients[0]);
    const n = network({ packages: [nimbus, teku], diagnostics: { clients } });
    expect(part(n, "Validators").rows.map(r => r.name)).toEqual(["No validator keys yet in Nimbus", "1 validator key in Teku"]);
  });

  it("Prysm: its validator app is under Validators and never stands for the chain", () => {
    const beaconApp = app("prysm-beacon-chain-mainnet");
    const validator = app("eth2validator");
    const n = network({ packages: [validator, beaconApp], diagnostics: says(beaconApp, beacon()) });
    expect(part(n, "Consensus client").rows.map(r => r.name)).toEqual(["Prysm beacon chain"]);
    expect(part(n, "Validators").rows.map(r => [r.name, r.text])).toEqual([["Prysm validator", "Running"]]);
    // Without the beacon chain app nothing follows the chain
    const alone = network({ packages: [validator] });
    expect(part(alone, "Consensus client").missing).toBe("consensus");
    // Stopped: "Stopped", not a count of keys
    const stopped = network({ packages: [app("eth2validator", false), beaconApp] });
    expect(part(stopped, "Validators").rows[0].text).toBe("Stopped");
  });
});

describe("the state of a client", () => {
  it("runs, and no more, while nothing is known about its sync", () => {
    expect(consensus()).toMatchObject({ text: "Running", tone: "neutral", peers: null });
    expect(consensus({ diagnostics: says(nimbus, { reachable: true }) }).text).toBe("Running");
  });

  it("chainData: syncing, synced, error", () => {
    const chain = entry => consensus({ chainData: [{ name: "Nimbus", ...entry }] });
    expect(chain({ syncing: false })).toMatchObject({ text: "Synced", tone: "success" });
    expect(chain({ syncing: true, progress: 0.42 }).text).toBe("Syncing, 42%");
    expect(chain({ syncing: true }).text).toBe("Syncing");
    expect(chain({ error: true, message: "Could not connect to RPC" })).toMatchObject({
      text: "Not answering",
      tone: "warning",
      message: "Could not connect to RPC",
    });
  });

  it("chainData of the same client on another network is not taken for it", () => {
    expect(consensus({ chainData: [{ name: "Nimbus-holesky", syncing: true }] }).text).toBe("Running");
  });

  it("the client's own answer: how far behind it is, in time", () => {
    const n = network({ packages: [nimbus, nethermind], diagnostics: syncingDiagnostics });
    expect(part(n, "Execution client").rows[0]).toMatchObject({ text: "Syncing, 84%", tone: "warning" });
    expect(part(n, "Consensus client").rows[0]).toMatchObject({ text: "Syncing, 3 days behind", tone: "warning" });
    expect(n.summary).toMatchObject({ state: "syncing", text: "Catching up with the network" });
  });

  it("never 100% while it says it is still syncing", () => {
    const api = { reachable: true, syncing: { currentBlock: 23571230, highestBlock: 23571234, synced: false } };
    const n = network({ packages: [nethermind], diagnostics: says(nethermind, api) });
    expect(part(n, "Execution client").rows[0].text).toBe("Syncing, 99%");
    const start = { reachable: true, syncing: { currentBlock: 0, highestBlock: 0, synced: false } };
    expect(part(network({ packages: [nethermind], diagnostics: says(nethermind, start) }), "Execution client").rows[0].text).toBe("Syncing");
  });

  it.each([{ elOffline: true }, { isOptimistic: true }])("is not called synced while its execution client is missing or behind: %j", syncing => {
    expect(consensus({ diagnostics: says(nimbus, beacon(syncing)) })).toMatchObject({ text: "Waiting for the execution client", tone: "warning" });
  });

  it("does not answer: no peers or slots from before are shown with it", () => {
    const row = consensus({ diagnostics: says(nimbus, { reachable: false, error: "connect ECONNREFUSED", peers: 3 }), metrics: head(100) });
    expect(row).toMatchObject({ text: "Not answering", tone: "warning", peers: null, progress: null, message: "connect ECONNREFUSED" });
  });

  it("stopped wins over everything known from before", () => {
    const stopped = { ...nimbus, running: false };
    const row = consensus({ packages: [stopped], chainData: [{ name: "Nimbus", syncing: false }], diagnostics: says(nimbus, beacon()), metrics: head(100) });
    expect(row).toMatchObject({ text: "Stopped", tone: "neutral", peers: null, progress: null });
  });

  it("a second, stopped client does not hide that the first one works", () => {
    const n = network({ packages: [{ ...teku, running: false }, nimbus], chainData: [{ name: "Nimbus", syncing: false }] });
    expect(n.summary.text).toBe("In step with the network");
  });
});

describe("the metrics", () => {
  const synced = { chainData: [{ name: "Nimbus", syncing: false }] };

  it.each([[100, "Synced"], [98, "Synced"], [105, "Synced"], [97, "3 slots behind"], [90, "10 slots behind"]])(
    "head slot %i at wall slot 100: %s",
    (value, text) => {
      expect(consensus({ ...synced, metrics: head(value) }).text).toBe(text);
    }
  );

  it("measures against the moment the sample was fetched, not now", () => {
    const later = { ...synced, metricsFetchedAt: new Date(now), checkedAt: new Date(now + 50 * 1000) };
    expect(consensus({ ...later, metrics: head(100) }).text).toBe("Synced");
    expect(consensus({ ...later, metrics: head(90) }).text).toBe("10 slots behind");
  });

  it("are enough on their own (DAPPMANAGER before 10.0.53)", () => {
    expect(consensus({ metrics: head(100) })).toMatchObject({ text: "Synced", peers: "16 peers" });
  });

  it("without them the epoch comes from the client's own answer", () => {
    const n = network({ diagnostics: says(nimbus, beacon({ headSlot: 100 })) });
    expect(n.progress).toMatchObject({ epoch: 3, slotInEpoch: 4, behind: 0 });
    expect(network({ ...synced }).progress).toBeNull();
  });
});

it("roughDuration", () => {
  expect(roughDuration(5)).toBe("1 minute");
  expect(roughDuration(40 * 60)).toBe("40 minutes");
  expect(roughDuration(17 * 3600)).toBe("17 hours");
  expect(roughDuration(68 * 3600)).toBe("3 days");
});

describe("never better than it is", () => {
  const eth = { ...nethermind };
  const elSays = syncing => ({ id: eth.name, api: { reachable: true, syncing } });
  const syncedEl = elSays({ currentBlock: 9, highestBlock: 9, synced: true });

  it("the first sync: the execution client syncs, the consensus client is already at the head", () => {
    const clients = [elSays({ currentBlock: 42, highestBlock: 100, synced: false }), { id: nimbus.name, api: beacon({ isOptimistic: true }) }];
    const n = network({ packages: [nimbus, eth], diagnostics: { clients } });
    expect(n.catchingUp).toBe(true);
    expect(n.summary.text).toBe("Waiting for the execution client");
  });

  it("two running clients: the one with the keys speaks for the network", () => {
    const state = (api, count) => {
      const clients = [{ id: nimbus.name, api: beacon(), validators: { count: 0 } }, { id: teku.name, api, validators: count === null ? null : { count } }, syncedEl];
      return network({ packages: [nimbus, teku, eth], diagnostics: { clients } }).summary.text;
    };
    expect(state(beacon({ isSyncing: true, syncDistance: 20411 }), 3)).toBe("Catching up with the network");
    expect(state({ reachable: false }, null)).toBe("Teku is not answering");
    expect(state(beacon({ isSyncing: true, syncDistance: 20411 }), 0)).toBe("In step with the network");
  });

  it("an execution client without a running consensus client is not called synced", () => {
    const diagnostics = { clients: [syncedEl] };
    expect(execution({ packages: [eth], diagnostics }).text).toBe("Running");
    expect(execution({ packages: [eth, { ...nimbus, running: false }], diagnostics }).text).toBe("Running");
    expect(execution({ packages: [eth, nimbus], diagnostics }).text).toBe("Synced");
  });

  it.each([["restarting", "Restarting", "warning"], ["dead", "Crashed", "danger"], ["paused", "Paused", "neutral"]])(
    "a %s container, which the DAPPMANAGER calls running",
    (state, text, tone) => {
      const packages = [{ ...nimbus, state }, { ...eth, state }, { ...app("mevboost"), state }];
      const n = network({ packages, diagnostics: healthy.diagnostics });
      for (const role of ["Execution client", "Consensus client", "Extra rewards"]) expect(part(n, role).rows[0]).toMatchObject({ text, tone });
      expect(n.summary.tone).not.toBe("success");
    }
  );

  it("says what is missing", () => {
    expect(network().summary).toMatchObject({ tone: "warning", text: "Needs an execution client" });
    expect(network({ packages: [{ ...nimbus, running: false }] }).summary.text).toBe("Not running");
  });
});
