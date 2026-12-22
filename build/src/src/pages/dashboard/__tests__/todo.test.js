import { homeHeadline, shortTitle, todoItems } from "pages/dashboard/todo";

const NIMBUS = "nimbus.avado.dnp.dappnode.eth";
const TEKU = "teku.avado.dnp.dappnode.eth";
const PRYSM = "eth2validator.avado.dnp.dappnode.eth";
const NETHERMIND = "avado-dnp-nethermind.public.dappnode.eth";
const stopped = (name, severity = "critical") => ({ id: `app-stopped:${name}`, appId: name, severity, title: `${name} is stopped` });
const other = (id, severity) => ({ id, severity, title: `title ${id}` });
const packages = [
  { name: "grafana.avado.dappnode.eth", manifest: { title: "Grafana server" } },
  { name: "care.avado.dnp.dappnode.eth", manifest: { title: "AVADO Care" } },
  { name: NIMBUS, manifest: { title: "Nimbus Beacon Chain and Validator" } },
];

describe("todoItems", () => {
  it("keeps findings as they are, in the same order", () => {
    const findings = [other("a", "critical"), other("b", "warning"), other("c", "info")];
    expect(todoItems(findings, []).map(i => [i.id, i.title, i.finding])).toEqual(findings.map(f => [f.id, f.title, f]));
    expect(todoItems([], [])).toEqual([]);
    expect(todoItems(undefined, undefined)).toEqual([]);
  });

  it("one stopped app is an entry of its own, with its short name", () => {
    const [item] = todoItems([stopped(NIMBUS)], packages);
    expect(item).toMatchObject({ title: "Nimbus is stopped", finding: stopped(NIMBUS) });
    expect(item.apps).toBeUndefined();
  });

  it("several become one entry per severity, where the first of them was", () => {
    const findings = [
      other("a", "critical"),
      stopped(NIMBUS),
      stopped(TEKU),
      other("b", "warning"),
      stopped("grafana.avado.dappnode.eth", "warning"),
      stopped("care.avado.dnp.dappnode.eth", "warning"),
    ];
    const items = todoItems(findings, packages);
    expect(items.map(i => i.title)).toEqual(["title a", "2 staking apps are stopped", "title b", "2 other apps are stopped"]);
    expect(items[1].apps.map(a => a.name)).toEqual(["Nimbus", "Teku"]);
    expect(items[3].apps.map(a => a.finding.id)).toEqual([findings[4].id, findings[5].id]);
    expect(todoItems(findings.slice(4), packages)[0].title).toBe("2 apps are stopped");
  });

  it("warns about shared keys only when two of them can hold keys on the same live network", () => {
    const shares = names => todoItems(names.map(n => stopped(n)), packages)[0].sharesKeys;
    expect(shares([NIMBUS, TEKU])).toBe(true);
    expect(shares([NIMBUS, PRYSM])).toBe(true);
    expect(shares([NIMBUS, NETHERMIND])).toBe(false);
    expect(shares([NIMBUS, "teku-gnosis.avado.dnp.dappnode.eth"])).toBe(false);
  });
});

it("shortTitle tells Prysm's two apps apart", () => {
  expect(shortTitle({ name: PRYSM })).toBe("Prysm validator");
  expect(shortTitle({ name: "prysm-beacon-chain-mainnet.avado.dnp.dappnode.eth" })).toBe("Prysm beacon chain");
  expect(shortTitle(packages[1])).toBe("AVADO Care");
});

describe("homeHeadline", () => {
  const say = (severities, options) => homeHeadline(severities.map((s, i) => ({ id: String(i), severity: s })), options);

  it("healthy, also with suggestions", () => {
    expect(say([])).toBe("Your AVADO is healthy");
    expect(say(["info"])).toBe("Your AVADO is healthy");
    expect(say([], { catchingUp: true })).toBe("Your AVADO is healthy and still syncing");
  });

  it("counts problems, not suggestions", () => {
    expect(say(["critical", "info"])).toBe("One problem to fix");
    expect(say(["critical", "warning", "info"])).toBe("2 problems to fix");
    expect(say(["warning"])).toBe("One thing needs your attention");
    expect(say(["warning", "warning"], { catchingUp: true })).toBe("2 things need your attention");
  });
});
