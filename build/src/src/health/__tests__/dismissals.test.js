import { canDismiss, dismiss, forgetStoppedApps, isDismissed, isPutAway, stoppedApp } from "health/dismissals";
import { appStopped } from "health/rules/apps";
import { pkg, snapshot } from "./fixtures";

const NIMBUS = "nimbus.avado.dnp.dappnode.eth";
const PROMETHEUS = "prometheus.avado.dappnode.eth";

beforeEach(() => localStorage.clear());

describe("an app stopped on purpose", () => {
  it("can be put away, though its finding is not a tip", () => {
    const [finding] = [].concat(appStopped(snapshot({ packages: [pkg(NIMBUS, { running: false, state: "exited" })] })));
    expect(stoppedApp(finding.id)).toBe(NIMBUS);
    expect(canDismiss(finding)).toBe(true);
    expect(canDismiss({ id: "monitoring-stopped" })).toBe(true);
    expect(canDismiss({ id: "disk-high" })).toBe(false);
    expect(canDismiss({ id: "remote-access-missing", dismissable: true })).toBe(true);
    expect(canDismiss(null)).toBe(false);
  });

  it("is forgotten once the app runs again, so the next stop is reported", () => {
    dismiss(`app-stopped:${NIMBUS}`);
    dismiss("monitoring-stopped");
    dismiss("remote-access-missing");
    expect(forgetStoppedApps(["teku.avado.dnp.dappnode.eth"])).toBe(false);
    expect(isDismissed(`app-stopped:${NIMBUS}`)).toBe(true);
    expect(forgetStoppedApps([NIMBUS, PROMETHEUS])).toBe(true);
    expect(isDismissed(`app-stopped:${NIMBUS}`)).toBe(false);
    expect(isDismissed("monitoring-stopped")).toBe(false);
    // A hidden tip stays hidden
    expect(isDismissed("remote-access-missing")).toBe(true);
    expect(forgetStoppedApps([NIMBUS, PROMETHEUS])).toBe(false);
  });

  it("takes 'has no execution client' with it, once every client on that network is stopped on purpose", () => {
    const TEKU = "teku.avado.dnp.dappnode.eth";
    const lacks = { id: "consensus-without-execution:mainnet", severity: "critical" };
    const stopped = name => pkg(name, { running: false, state: "exited" });
    const both = [stopped(NIMBUS), stopped(TEKU), pkg("teku-gnosis.avado.dnp.dappnode.eth")];
    expect(isPutAway(lacks, both)).toBe(false);
    dismiss(`app-stopped:${NIMBUS}`);
    expect(isPutAway(lacks, both)).toBe(false);
    dismiss(`app-stopped:${TEKU}`);
    expect(isPutAway(lacks, both)).toBe(true);
    // One of them runs, another network, no clients at all, any other finding
    expect(isPutAway(lacks, [stopped(NIMBUS), pkg(TEKU)])).toBe(false);
    expect(isPutAway({ ...lacks, id: "consensus-without-execution:gnosis" }, both)).toBe(false);
    expect(isPutAway(lacks, [])).toBe(false);
    expect(isPutAway({ id: "disk-high", severity: "critical" }, both)).toBe(false);
  });
});
