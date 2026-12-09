import { planUpdateAll, runUpdateAll } from "pages/system/updateAll";

const DM = "dappmanager.dnp.dappnode.eth";
const ADMIN = "admin.dnp.dappnode.eth";
const BIND = "bind.dnp.dappnode.eth";
const RC = "remoteconnect.avado.dnp.dappnode.eth";
const TEKU = "teku.avado.dnp.dappnode.eth";
const RP = "rocketpool.avado.dnp.dappnode.eth";

const installed = (dmVersion = "10.0.67") => [
  { name: DM, isCore: true, version: dmVersion },
  { name: ADMIN, isCore: true, version: "10.0.64" },
  { name: BIND, isCore: true, version: "10.0.17" },
  { name: RC, isCore: true, version: "0.0.53" },
  { name: TEKU, isCore: false, version: "0.0.77" },
  { name: RP, isCore: false, version: "1.0.1" },
];
const updatesOf = (...names) => Object.fromEntries(names.map(n => [n, { from: "1", to: "2" }]));

describe("planUpdateAll", () => {
  it("updates the apps first, then the system apps, then the Admin, and the Dappmanager last", () => {
    const plan = planUpdateAll(updatesOf(DM, TEKU, ADMIN, RC, BIND, RP), installed());
    expect(plan.names).toEqual([TEKU, RP, RC, BIND, ADMIN, DM]);
    expect(plan.dappmanagerOnly).toBe(false);
  });

  it("updates only the Dappmanager when it is older than 10.0.54 (it could not queue installs)", () => {
    const plan = planUpdateAll(updatesOf(DM, TEKU, ADMIN), installed("10.0.52"));
    expect(plan.names).toEqual([DM]);
    expect(plan.dappmanagerOnly).toBe(true);
  });

  it("updates everything when an old Dappmanager has no update", () => {
    const plan = planUpdateAll(updatesOf(TEKU, ADMIN), installed("10.0.52"));
    expect(plan.names).toEqual([TEKU, ADMIN]);
  });
});

// Fakes for one run: `versions` is what listInstalled returns
function fakeBox({ fail = {}, dropOn = [], noChange = [] } = {}) {
  const versions = Object.fromEntries(installed().map(p => [p.name, "1"]));
  const calls = [];
  let open = true;
  return {
    calls,
    versions,
    install: async name => {
      calls.push(name);
      if (fail[name]) throw Error(fail[name]);
      if (!noChange.includes(name)) versions[name] = "2";
      if (dropOn.includes(name)) {
        open = false;
        setTimeout(() => (open = true), 5);
        throw Error("Connection is not open");
      }
    },
    isOpen: () => open,
    listInstalled: async () => Object.entries(versions).map(([name, version]) => ({ name, version })),
  };
}
const fast = { pollMs: 1, connectionTimeoutMs: 1000, versionTries: 3 };

describe("runUpdateAll", () => {
  it("installs one at a time in order and reports each step", async () => {
    const box = fakeBox();
    const steps = [];
    const res = await runUpdateAll({ names: [TEKU, RP], updates: updatesOf(TEKU, RP), ...box, ...fast, onProgress: s => steps.push(`${s.name}:${s.state}`) });
    expect(res).toEqual({ ok: true });
    expect(box.calls).toEqual([TEKU, RP]);
    expect(steps).toEqual([`${TEKU}:updating`, `${TEKU}:done`, `${RP}:updating`, `${RP}:done`]);
  });

  it("stops at the first failure and leaves the rest alone", async () => {
    const box = fakeBox({ fail: { [TEKU]: "Ipfs hash not available" } });
    const res = await runUpdateAll({ names: [TEKU, RP], updates: updatesOf(TEKU, RP), ...box, ...fast, onProgress: () => {} });
    expect(res).toEqual({ ok: false, name: TEKU, error: "Ipfs hash not available" });
    expect(box.calls).toEqual([TEKU]);
  });

  it("waits through a dropped connection (Remote Access, Admin, Dappmanager restart) and checks the new version", async () => {
    const box = fakeBox({ dropOn: [RC, DM] });
    const steps = [];
    const res = await runUpdateAll({ names: [RC, ADMIN, DM], updates: updatesOf(RC, ADMIN, DM), ...box, ...fast, onProgress: s => steps.push(`${s.name}:${s.state}`) });
    expect(res).toEqual({ ok: true });
    expect(box.calls).toEqual([RC, ADMIN, DM]);
    expect(steps).toContain(`${RC}:reconnecting`);
    expect(steps).toContain(`${DM}:done`);
  });

  it("fails an app whose version did not change after the connection came back", async () => {
    const box = fakeBox({ dropOn: [RC], noChange: [RC] });
    const res = await runUpdateAll({ names: [RC, TEKU], updates: updatesOf(RC, TEKU), ...box, ...fast, onProgress: () => {} });
    expect(res.ok).toBe(false);
    expect(res.name).toBe(RC);
    expect(box.calls).toEqual([RC]);
  });
});
