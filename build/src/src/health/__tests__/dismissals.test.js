import { dismiss, dismissKey, isDismissed, isPutAway, undismiss } from "health/dismissals";
import { appStopped } from "health/rules/apps";
import { pkg, snapshot } from "./fixtures";

const NIMBUS = "nimbus.avado.dnp.dappnode.eth";
const TEKU = "teku.avado.dnp.dappnode.eth";
const NETHERMIND = "avado-dnp-nethermind.public.dappnode.eth";
const BEACON = "prysm-beacon-chain-mainnet.avado.dnp.dappnode.eth";
const VALIDATOR = "eth2validator.avado.dnp.dappnode.eth";
const T1 = "2026-12-01T10:00:00Z";
const T2 = "2026-12-09T03:00:00Z";
const stopped = name => pkg(name, { running: false, state: "exited" });
const at = (finishedAt, ...names) => ({ containers: names.map(id => ({ id, finishedAt })) });
const finding = name => ({ id: `app-stopped:${name}`, severity: "critical" });

beforeEach(() => localStorage.clear());

describe("dismissKey", () => {
  it("a tip by its id, a real problem never", () => {
    expect(dismissKey({ id: "remote-access-missing", dismissable: true })).toBe("remote-access-missing");
    expect(dismissKey({ id: "disk-high" })).toBeNull();
    expect(dismissKey(null)).toBeNull();
  });

  it("a stopped app by the moment it stopped, and not while that is unknown", () => {
    const packages = [stopped(NIMBUS)];
    const [real] = [].concat(appStopped(snapshot({ packages })));
    expect(dismissKey(real, { packages, diagnostics: at(T1, NIMBUS) })).toBe(`app-stopped:${NIMBUS}@${T1}`);
    for (const diagnostics of [null, {}, at(T1, TEKU), at("0001-01-01T00:00:00Z", NIMBUS)])
      expect(dismissKey(real, { packages, diagnostics })).toBeNull();
    expect(dismissKey({ id: "monitoring-stopped" }, { packages, diagnostics: at(T1, "prometheus.avado.dappnode.eth") })).toMatch(/^monitoring-stopped@/);
  });

  it("not a client that a running one depends on", () => {
    const key = (name, packages) => dismissKey(finding(name), { packages, diagnostics: at(T1, name) });
    expect(key(NETHERMIND, [stopped(NETHERMIND), pkg(NIMBUS)])).toBeNull();
    expect(key(NETHERMIND, [stopped(NETHERMIND), stopped(NIMBUS)])).not.toBeNull();
    expect(key(NETHERMIND, [stopped(NETHERMIND), pkg("teku-gnosis.avado.dnp.dappnode.eth")])).not.toBeNull();
    expect(key(BEACON, [stopped(BEACON), pkg(VALIDATOR)])).toBeNull();
    expect(key(BEACON, [stopped(BEACON), stopped(VALIDATOR)])).not.toBeNull();
    expect(key(TEKU, [stopped(TEKU), pkg(NIMBUS)])).not.toBeNull();
  });
});

describe("isPutAway", () => {
  const putAway = (packages, diagnostics) => isPutAway(finding(packages[0].name), { packages, diagnostics });

  it("holds for that one stop only, whichever browser saw the app run in between", () => {
    dismiss(`app-stopped:${NIMBUS}@${T1}`);
    expect(putAway([stopped(NIMBUS)], at(T1, NIMBUS))).toBe(true);
    expect(putAway([stopped(NIMBUS)], at(T2, NIMBUS))).toBe(false);
    expect(putAway([stopped(NIMBUS)], null)).toBe(false);
  });

  it("is lifted once a running client needs the app", () => {
    dismiss(`app-stopped:${NETHERMIND}@${T1}`);
    expect(putAway([stopped(NETHERMIND)], at(T1, NETHERMIND))).toBe(true);
    expect(putAway([stopped(NETHERMIND), pkg(NIMBUS)], at(T1, NETHERMIND))).toBe(false);
  });

  it("keeps only the last stop of an app, and every tip", () => {
    dismiss("remote-access-missing");
    dismiss(`app-stopped:${NIMBUS}@${T1}`);
    dismiss(`app-stopped:${NIMBUS}@${T2}`);
    expect(isDismissed(`app-stopped:${NIMBUS}@${T1}`)).toBe(false);
    expect(isDismissed(`app-stopped:${NIMBUS}@${T2}`)).toBe(true);
    expect(isDismissed("remote-access-missing")).toBe(true);
    undismiss("remote-access-missing");
    expect(isDismissed("remote-access-missing")).toBe(false);
  });

  it("takes 'has no execution client' with it, once every client on that network is stopped on purpose", () => {
    const lacks = { id: "consensus-without-execution:mainnet", severity: "critical" };
    const diagnostics = at(T1, NIMBUS, TEKU);
    const both = { packages: [stopped(NIMBUS), stopped(TEKU), pkg("teku-gnosis.avado.dnp.dappnode.eth")], diagnostics };
    dismiss(`app-stopped:${NIMBUS}@${T1}`);
    expect(isPutAway(lacks, both)).toBe(false);
    dismiss(`app-stopped:${TEKU}@${T1}`);
    expect(isPutAway(lacks, both)).toBe(true);
    expect(isPutAway(lacks, { packages: [stopped(NIMBUS), pkg(TEKU)], diagnostics })).toBe(false);
    expect(isPutAway({ ...lacks, id: "consensus-without-execution:gnosis" }, both)).toBe(false);
    expect(isPutAway(lacks, { packages: [], diagnostics })).toBe(false);
  });
});
