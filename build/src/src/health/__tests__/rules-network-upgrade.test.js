import { networkUpgrade, upgradeReadiness, EARLIER, UPGRADE } from "health/rules/networkUpgrade";
import { ALL_RULES } from "health/rules";
import { runChecksDetailed } from "health/engine";
import { pkg, snapshot } from "./fixtures";

const TEKU = "teku.avado.dnp.dappnode.eth";
const NIMBUS = "nimbus.avado.dnp.dappnode.eth";
const LIGHTHOUSE = "lighthouse.avado.dnp.dappnode.eth";
const GETH = "ethchain-geth.public.dappnode.eth";
const NETHERMIND = "avado-dnp-nethermind.public.dappnode.eth";
const PRYSM = "prysm-beacon-chain-mainnet.avado.dnp.dappnode.eth";
const PRYSM_VALIDATOR = "eth2validator.avado.dnp.dappnode.eth";
const TEKU_GNOSIS = "teku-gnosis.avado.dnp.dappnode.eth";
const GETH_HOLESKY = "holesky-geth.avado.dnp.dappnode.eth";
const isExecution = name => /geth|nethermind/.test(name);

const DECEMBER = Date.UTC(2026, 11, 18, 20);
const JANUARY_11 = Date.UTC(2027, 0, 11, 23);
const JANUARY_12 = Date.UTC(2027, 0, 12, 1);
const JANUARY_7 = EARLIER.time * 1000;
const BEFORE = UPGRADE.time * 1000 - 1000;
const AFTER = UPGRADE.time * 1000 + 1000;

// What the DAPPMANAGER 10.0.72 passes on from the clients AVADO ships in
// December 2026 (Teku 26.11.1, Geth v1.17.11, ...) and from ones with the date
const old = name => (isExecution(name) ? { chainId: 1, lastForkTime: 1767747671 } : { chainId: 1, gloasEpoch: null });
const ready = name => (isExecution(name) ? { chainId: 1, lastForkTime: 1800974423 } : { chainId: 1, gloasEpoch: 505600 });
const NETWORK = { [TEKU_GNOSIS]: "gnosis", [GETH_HOLESKY]: "holesky" };

const client = (name, forks, o = {}) => ({
  id: name,
  role: isExecution(name) ? "execution" : "beacon",
  network: NETWORK[name] || "mainnet",
  api: { reachable: true, version: "x" },
  validators: null,
  ...(forks === undefined ? {} : { forks }),
  ...o,
});

/** @param apps { [name]: forks }, updates: names with an update in the store, notInStore: names the store does not have */
function box(apps, { now = DECEMBER, updates = [], notInStore = [], client: c = {}, packages, ...over } = {}) {
  const names = Object.keys(apps);
  return snapshot({
    packages: packages || names.map(n => pkg(n)),
    diagnostics: { containers: names.map(n => ({ id: n, version: "1.0.0" })), clients: names.map(n => client(n, apps[n], c)) },
    updates: Object.fromEntries(updates.map(n => [n, { from: "1.0.0", to: "1.0.1" }])),
    storePackages: names.filter(n => !notInStore.includes(n)).map(n => ({ manifest: { name: n, version: "1.0.0" } })),
    now,
    ...over,
  });
}
const run = (...args) => runChecksDetailed(box(...args), [networkUpgrade]);
const finding = (...args) => {
  const { findings } = run(...args);
  expect(findings.length).toBeLessThanOrEqual(1);
  return findings[0] || null;
};

describe("the network upgrade of 26 January 2027", () => {
  it("has one date: the day in the text is the day of the fork, and the epoch is the same moment", () => {
    const day = new Date(UPGRADE.time * 1000);
    expect(day.toISOString()).toBe("2027-01-26T14:40:23.000Z");
    expect(UPGRADE.day).toBe("26 January");
    expect(1606824023 + UPGRADE.epoch * 32 * 12).toBe(UPGRADE.time);
    expect(new Date(JANUARY_7).toISOString()).toBe("2027-01-07T06:27:35.000Z");
    expect(EARLIER.day).toBe("7 January");
    expect(1606824023 + EARLIER.epoch * 32 * 12).toBe(EARLIER.time);
  });

  it("is one of the rules", () => {
    expect(ALL_RULES).toContain(networkUpgrade);
  });

  describe("an update is in the store", () => {
    it("says which app to update, and by when", () => {
      const f = finding({ [TEKU]: old(TEKU), [GETH]: ready(GETH) }, { updates: [TEKU] });
      expect(f).toMatchObject({
        id: "network-upgrade",
        severity: "warning",
        topic: "updates",
        appId: TEKU,
        title: "Update Teku before 7 January",
        fix: { kind: "link", to: "/system/updates", label: "Review updates" },
      });
      expect(f.why).toContain("Teku");
      expect(f.why).not.toContain("Geth");
    });

    it("the execution client the same way", () => {
      expect(finding({ [TEKU]: ready(TEKU), [NETHERMIND]: old(NETHERMIND) }, { updates: [NETHERMIND] }).title).toBe("Update Nethermind before 26 January");
    });

    it("both clients too old are one finding", () => {
      const f = finding({ [TEKU]: old(TEKU), [GETH]: old(GETH) }, { updates: [TEKU, GETH] });
      expect(f.title).toBe("Update Teku and Geth before 7 January");
      expect(f.appId).toBeUndefined();
    });

    it("until the last second before the fork", () => {
      expect(finding({ [GETH]: old(GETH) }, { updates: [GETH], now: BEFORE })).toMatchObject({ severity: "warning", title: "Update Geth before 26 January" });
    });

    it("from 7 January on, a consensus client is late", () => {
      expect(finding({ [TEKU]: old(TEKU) }, { updates: [TEKU], now: JANUARY_7 - 1000 })).toMatchObject({ id: "network-upgrade", severity: "warning" });
      const f = finding({ [TEKU]: old(TEKU), [GETH]: old(GETH) }, { updates: [TEKU, GETH], now: JANUARY_7 });
      expect(f).toMatchObject({ id: "network-upgrade-late", severity: "critical", title: "Update Teku and Geth now", fix: { to: "/system/updates" } });
      expect(f.why).toContain("The version of Teku on your AVADO");
      expect(finding({ [TEKU]: old(TEKU) }, { updates: [TEKU], now: BEFORE })).toMatchObject({ id: "network-upgrade-late", appId: TEKU });
      // Execution clients have nothing to do with that date
      expect(finding({ [TEKU]: ready(TEKU), [GETH]: old(GETH) }, { updates: [GETH], now: JANUARY_7 })).toMatchObject({ id: "network-upgrade", severity: "warning" });
    });

    it("Prysm's validator app goes by its version", () => {
      const packages = version => [pkg(PRYSM), pkg(PRYSM_VALIDATOR, { version })];
      const at = version => finding({ [PRYSM]: ready(PRYSM), [PRYSM_VALIDATOR]: null }, { updates: [PRYSM_VALIDATOR], packages: packages(version) });
      expect(at("0.0.87").title).toBe("Update Prysm validator before 7 January");
      for (const version of ["0.0.88", "0.0.90", "0.1.0", undefined, "latest"]) expect(at(version)).toBeNull();
    });

    it("an update of another app does not count", () => {
      expect(finding({ [TEKU]: old(TEKU) }, { updates: ["rotki.avado.dnp.dappnode.eth"] })).toBeNull();
    });
  });

  describe("no update in the store yet", () => {
    it("says nothing until 12 January", () => {
      expect(finding({ [TEKU]: old(TEKU), [GETH]: old(GETH) })).toBeNull();
      expect(finding({ [TEKU]: old(TEKU), [GETH]: old(GETH) }, { now: JANUARY_11 })).toBeNull();
    });

    it("then a calm note, nothing to click", () => {
      const f = finding({ [TEKU]: old(TEKU), [GETH]: old(GETH) }, { now: JANUARY_12 });
      expect(f).toMatchObject({ id: "network-upgrade-soon", severity: "info", fix: null, title: "Updates for Teku and Geth are coming before 26 January" });
      expect(f.why).toMatch(/switched on/);
      expect(finding({ [TEKU]: old(TEKU) }, { now: JANUARY_12 }).title).toBe("An update for Teku is coming before 26 January");
    });

    it("one app has its update, the other not yet: the note comes with it, from 12 January", () => {
      const apps = { [TEKU]: old(TEKU), [GETH]: old(GETH) };
      const december = finding(apps, { updates: [TEKU] });
      expect(december.title).toBe("Update Teku before 7 January");
      expect(december.why).not.toContain("Geth");
      const january = finding(apps, { updates: [TEKU], now: JANUARY_12 });
      expect(january).toMatchObject({ severity: "critical", title: "Update Teku now" });
      expect(january.why).toContain("Geth");
    });

    it("is never promised while the store can't be read, or for an app the store does not have", () => {
      for (const over of [{ updates: undefined, storePackages: null, sources: { updates: "loading" } }, { storePackages: null, sources: { updates: "failed" } }]) {
        expect(finding({ [TEKU]: old(TEKU) }, { now: JANUARY_12, ...over })).toBeNull();
      }
      expect(finding({ [LIGHTHOUSE]: old(LIGHTHOUSE) }, { now: JANUARY_12, notInStore: [LIGHTHOUSE] })).toBeNull();
      const f = finding({ [LIGHTHOUSE]: old(LIGHTHOUSE), [GETH]: old(GETH) }, { now: JANUARY_12, notInStore: [LIGHTHOUSE] });
      expect(`${f.title} ${f.why}`).not.toContain("Lighthouse");
    });
  });

  describe("after the fork", () => {
    it("a clear warning, with the update button", () => {
      const f = finding({ [TEKU]: old(TEKU), [GETH]: ready(GETH) }, { now: AFTER, updates: [TEKU] });
      expect(f).toMatchObject({
        id: "network-upgrade-missed",
        severity: "critical",
        appId: TEKU,
        title: "Your AVADO earns nothing until Teku is updated",
        fix: { kind: "link", to: "/system/updates", label: "Review updates" },
      });
      expect(f.why).toMatch(/Install the update/);
    });

    it("both clients too old are one finding", () => {
      const f = finding({ [NIMBUS]: old(NIMBUS), [NETHERMIND]: old(NETHERMIND) }, { now: AFTER, updates: [NIMBUS, NETHERMIND] });
      expect(f.title).toBe("Your AVADO earns nothing until Nimbus and Nethermind are updated");
    });

    it("no update in the store yet: the same warning, and that it is coming", () => {
      const f = finding({ [TEKU]: old(TEKU) }, { now: AFTER });
      expect(f).toMatchObject({ id: "network-upgrade-missed", severity: "critical", fix: { to: "/system/updates" } });
      expect(f.why).toMatch(/on its way/);
      expect(f.why).not.toMatch(/Install the update/);
    });

    it("store unreadable, or an app it does not have: the warning stays, without a promise", () => {
      for (const over of [{ storePackages: null, updates: undefined }, { notInStore: [TEKU] }]) {
        const f = finding({ [TEKU]: old(TEKU) }, { now: AFTER, ...over });
        expect(f.severity).toBe("critical");
        expect(f.why).not.toMatch(/on its way|Install the update/);
      }
    });

    it("clients that know the fork: nothing, also once a later fork is the newest they know", () => {
      expect(finding({ [TEKU]: ready(TEKU), [GETH]: ready(GETH) }, { now: AFTER, updates: [TEKU, GETH] })).toBeNull();
      expect(finding({ [GETH]: { chainId: 1, lastForkTime: 1900000000 } }, { now: AFTER })).toBeNull();
    });
  });

  describe("nothing when it is not known", () => {
    const silent = (apps, o) => {
      for (const now of [DECEMBER, JANUARY_12, AFTER]) expect(finding(apps, { updates: Object.keys(apps), now, ...o })).toBeNull();
    };

    it("an older DAPPMANAGER, or none of its data: the check is not even counted", () => {
      expect(run({ [TEKU]: undefined, [GETH]: undefined }, { now: AFTER })).toEqual({ findings: [], passed: 0, total: 0 });
      for (const diagnostics of [null, undefined, {}, { clients: null }, { clients: [null] }]) {
        expect(run({ [TEKU]: old(TEKU) }, { now: AFTER, diagnostics })).toEqual({ findings: [], passed: 0, total: 0 });
      }
    });

    it("the client did not say", () => {
      silent({ [TEKU]: null, [GETH]: null });
      silent({ [TEKU]: {} });
      silent({ [TEKU]: { chainId: 1 } });
      silent({ [TEKU]: { chainId: 1, gloasEpoch: "soon" } });
      silent({ [GETH]: { chainId: 1, lastForkTime: null } });
    });

    it("stopped, unreachable or starting", () => {
      silent({ [TEKU]: old(TEKU) }, { client: { api: { reachable: false, error: "the container is not running" } } });
      silent({ [TEKU]: old(TEKU) }, { client: { api: undefined } });
      // The package list is newer than the last look at the clients
      silent({ [TEKU]: old(TEKU) }, { packages: [pkg(TEKU, { running: false, state: "exited" })] });
      silent({ [TEKU]: old(TEKU) }, { packages: [] });
    });

    it("just updated: what the version before said does not count any more", () => {
      silent({ [TEKU]: old(TEKU) }, { packages: [pkg(TEKU, { version: "1.0.1" })] });
    });

    it("Gnosis and other networks", () => {
      silent({ [TEKU_GNOSIS]: { chainId: 100, gloasEpoch: null } });
      silent({ [GETH_HOLESKY]: { chainId: 17000, lastForkTime: 1 } });
      // A mainnet app somebody runs on another network
      silent({ [TEKU]: { chainId: 560048, gloasEpoch: null } });
      const f = finding({ [TEKU_GNOSIS]: { chainId: 100, gloasEpoch: null }, [NIMBUS]: old(NIMBUS) }, { now: AFTER, updates: [NIMBUS, TEKU_GNOSIS] });
      expect(f.title).toBe("Your AVADO earns nothing until Nimbus is updated");
    });

    it("one client says it is too old, the other says nothing: only the first one is named", () => {
      const f = finding({ [TEKU]: old(TEKU), [GETH]: null }, { updates: [TEKU, GETH] });
      expect(f.title).toBe("Update Teku before 7 January");
    });
  });

  describe("the line in Home's Ethereum card", () => {
    const line = (...args) => upgradeReadiness(box(...args));
    const both = { [TEKU]: ready(TEKU), [GETH]: ready(GETH) };

    it("ready: both clients said so themselves", () => {
      expect(line(both)).toEqual({ state: "ready", text: "Ready for Ethereum's January upgrades" });
      expect(line(both, { now: JANUARY_7 })).toEqual({ state: "ready", text: "Ready for Ethereum's upgrade on 26 January" });
      expect(line(both, { now: AFTER })).toEqual({ state: "ready", text: "Runs Ethereum's January upgrade" });
      expect(line(both, { now: AFTER + 7 * 24 * 3600 * 1000 })).toBeNull();
    });

    it("an update in the store: names the app and the first date it misses", () => {
      const apps = { [TEKU]: old(TEKU), [GETH]: ready(GETH) };
      expect(line(apps, { updates: [TEKU] })).toEqual({ state: "update", text: "Not ready for 7 January", action: "Update Teku" });
      expect(line(apps, { updates: [TEKU], now: JANUARY_7 })).toEqual({ state: "update", text: "Missed the change on 7 January", action: "Update Teku" });
      expect(line(apps, { updates: [TEKU], now: AFTER })).toEqual({ state: "update", text: "Missed the upgrade on 26 January", action: "Update Teku" });
      expect(line({ [TEKU]: ready(TEKU), [GETH]: old(GETH) }, { updates: [GETH] })).toEqual({ state: "update", text: "Not ready for 26 January", action: "Update Geth" });
    });

    it("the execution client's update is not out yet: ready for the first date, calm about the second", () => {
      const apps = { [TEKU]: ready(TEKU), [NETHERMIND]: old(NETHERMIND) };
      expect(line(apps)).toEqual({ state: "waiting", text: "Ready for 7 January, the Nethermind update for 26 January is still to come" });
      expect(line(apps, { now: JANUARY_7 })).toEqual({ state: "waiting", text: "The Nethermind update for 26 January is still to come" });
      // Not "ready for 7 January" while the other client says nothing
      expect(line({ [TEKU]: null, [NETHERMIND]: old(NETHERMIND) })).toBeNull();
    });

    it("no promise of an update the store may not have", () => {
      expect(line({ [LIGHTHOUSE]: old(LIGHTHOUSE), [GETH]: ready(GETH) }, { notInStore: [LIGHTHOUSE] })).toEqual({ state: "waiting", text: "Lighthouse is not ready for 7 January yet" });
      expect(line({ [TEKU]: ready(TEKU), [NETHERMIND]: old(NETHERMIND) }, { storePackages: null, updates: undefined })).toEqual({ state: "waiting", text: "Nethermind is not ready for 26 January yet" });
    });

    it("Prysm: both of its apps", () => {
      const at = version => line({ [PRYSM]: ready(PRYSM), [PRYSM_VALIDATOR]: null, [GETH]: ready(GETH) }, { updates: [PRYSM_VALIDATOR], packages: [pkg(PRYSM), pkg(GETH), pkg(PRYSM_VALIDATOR, { version })] });
      expect(at("0.0.88").state).toBe("ready");
      expect(at("0.0.87")).toEqual({ state: "update", text: "Not ready for 7 January", action: "Update Prysm validator" });
    });

    it("never says ready on a guess", () => {
      for (const apps of [
        { [TEKU]: ready(TEKU) },
        { [GETH]: ready(GETH) },
        { [TEKU]: undefined, [GETH]: undefined },
        { [TEKU]: ready(TEKU), [GETH]: null },
        { [TEKU]: null, [GETH]: ready(GETH) },
        { [TEKU]: { chainId: 1 }, [GETH]: ready(GETH) },
        { [TEKU]: ready(TEKU), [NIMBUS]: null, [GETH]: ready(GETH) },
        { [TEKU]: { chainId: 560048, gloasEpoch: 1 }, [GETH]: ready(GETH) },
        { [TEKU_GNOSIS]: { chainId: 100, gloasEpoch: null }, [GETH]: ready(GETH) },
      ]) expect(line(apps)).toBeNull();
      expect(line(both, { client: { api: { reachable: false } } })).toBeNull();
      expect(line(both, { diagnostics: null })).toBeNull();
      expect(line(both, { packages: [pkg(TEKU, { running: false }), pkg(GETH)] })).toBeNull();
      // Just updated: the answer is from the version before
      expect(line(both, { packages: [pkg(TEKU, { version: "1.0.1" }), pkg(GETH)] })).toBeNull();
      expect(upgradeReadiness({ now: DECEMBER })).toBeNull();
    });

    it("a stopped second client does not matter", () => {
      expect(line({ ...both, [NIMBUS]: null }, { packages: [pkg(TEKU), pkg(GETH), pkg(NIMBUS, { running: false })] }).state).toBe("ready");
    });
  });

  it("uses plain words", () => {
    const texts = [DECEMBER, JANUARY_7, JANUARY_12, AFTER].flatMap(now =>
      [[], [TEKU]].map(updates => finding({ [TEKU]: old(TEKU), [GETH]: old(GETH) }, { now, updates })).filter(Boolean).map(f => `${f.title} ${f.why}`)
    );
    expect(texts).toHaveLength(6);
    for (const t of texts) expect(t).not.toMatch(/fork|epoch|Glamsterdam|Gloas|consensus|execution|client|docker|container/i);
  });
});
