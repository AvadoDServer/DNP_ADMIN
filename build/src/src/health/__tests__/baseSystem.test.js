import { debianRelease, readBaseSystem, BASE_SYSTEM_KEEP_MS } from "health/baseSystem";
import { oldBaseSystem, LAST_OLD_DEBIAN } from "health/rules/baseSystem";
import { ALL_RULES } from "health/rules";
import { runChecksDetailed, verdictOf } from "health/engine";
import { snapshot } from "./fixtures";

describe("debianRelease", () => {
  it("reads the number from the name the box gives itself", () => {
    expect(debianRelease("Debian GNU/Linux 11 (bullseye)")).toBe(11);
    expect(debianRelease("Debian GNU/Linux 13 (trixie)")).toBe(13);
    expect(debianRelease("Debian GNU/Linux 10 (buster)")).toBe(10);
    expect(debianRelease("Ubuntu 24.04.1 LTS")).toBe(null);
    expect(debianRelease("Debian GNU/Linux trixie/sid")).toBe(null);
    expect(debianRelease(null)).toBe(null);
  });
});

describe("oldBaseSystem", () => {
  it("Debian 11 and older: one calm, hideable tip that asks for nothing", () => {
    for (const debian of [10, LAST_OLD_DEBIAN]) {
      const f = oldBaseSystem({ baseSystem: { debian } });
      expect(f).toMatchObject({ id: `old-base-system:${debian}`, severity: "info", dismissable: true, fix: null });
      expect(f.why).toContain(`(Debian ${debian})`);
      expect(f.why).toContain("You don't need to do anything now");
      expect(`${f.title} ${f.why}`).not.toMatch(/reinstall|erase|unsafe|danger|risk/i);
    }
  });
  it("newer or unknown: nothing", () => {
    expect(oldBaseSystem({ baseSystem: { debian: 12 } })).toBe(null);
    expect(oldBaseSystem({ baseSystem: { debian: 13 } })).toBe(null);
    expect(runChecksDetailed(snapshot({ baseSystem: null }), [oldBaseSystem])).toEqual({ findings: [], passed: 0, total: 0 });
  });
  it("is part of the checks and never changes the verdict", () => {
    expect(ALL_RULES).toContain(oldBaseSystem);
    expect(verdictOf([oldBaseSystem({ baseSystem: { debian: 11 } })]).level).toBe("ok");
  });
});

describe("readBaseSystem", () => {
  const T0 = Date.parse("2026-12-18T12:00:00Z");
  const D11 = { host: { os: "Debian GNU/Linux 11 (bullseye)" } };
  beforeEach(() => localStorage.clear());

  it("asks the box for its own details only, once, and remembers the answer for a week", async () => {
    const fetch = vi.fn().mockResolvedValue(D11);
    expect(await readBaseSystem({ nodeid: "0xabc", fetch, now: T0 })).toEqual({ debian: 11 });
    expect(fetch).toHaveBeenCalledWith({ host: true, network: false, logs: false, clients: false });
    expect(await readBaseSystem({ nodeid: "0xabc", fetch, now: T0 + BASE_SYSTEM_KEEP_MS - 1 })).toEqual({ debian: 11 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(BASE_SYSTEM_KEEP_MS).toBe(7 * 24 * 3600 * 1000);
    await readBaseSystem({ nodeid: "0xabc", fetch, now: T0 + BASE_SYSTEM_KEEP_MS });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("another box opened in the same browser is asked itself", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(D11).mockResolvedValueOnce({ host: { os: "Debian GNU/Linux 13 (trixie)" } });
    await readBaseSystem({ nodeid: "0xabc", fetch, now: T0 });
    expect(await readBaseSystem({ nodeid: "0xdef", fetch, now: T0 })).toEqual({ debian: 13 });
  });

  it("no answer, or a system it does not know: null, and nothing is remembered from a failure", async () => {
    const fetch = vi.fn().mockResolvedValueOnce({ host: null, errors: ["host: timed out"] }).mockRejectedValueOnce(Error("x")).mockResolvedValueOnce(D11);
    expect(await readBaseSystem({ nodeid: "0xabc", fetch, now: T0 })).toBe(null);
    expect(await readBaseSystem({ nodeid: "0xabc", fetch, now: T0 })).toBe(null);
    expect(await readBaseSystem({ nodeid: "0xabc", fetch, now: T0 })).toEqual({ debian: 11 });
  });

  it("works without browser storage", async () => {
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw Error("blocked"); });
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw Error("blocked"); });
    expect(await readBaseSystem({ nodeid: "0xabc", fetch: async () => D11, now: T0 })).toEqual({ debian: 11 });
    get.mockRestore();
    set.mockRestore();
  });
});
