import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const box = vi.hoisted(() => ({ session: null }));
vi.mock("../start", () => ({ getSession: () => box.session }));
vi.mock("components/toast/Toast", () => ({ default: class { resolve() {} } }));

import api from "../rpcMethods";

const LIST = "listPackages.dappmanager.dnp.dappnode.eth";
const PING = "ping.dappmanager.dnp.dappnode.eth";
const answer = result => JSON.stringify({ success: true, message: "", result });
const notRegistered = event => Object.assign(new Error(), { message: undefined, error: "wamp.error.no_such_procedure", args: [`no callee registered for procedure <${event}>`] });

/** A router session: `registered` says which calls the DAPPMANAGER has registered by now */
function session(registered) {
  const s = { isOpen: true, calls: [] };
  s.call = async event => {
    s.calls.push(event);
    if (!registered(event)) throw notRegistered(event);
    return answer(event === LIST ? [{ name: "teku" }] : "pong");
  };
  return s;
}
const settle = p => { const r = {}; p.then(v => { r.value = v; }, e => { r.error = e.message; }); return r; };

describe("A call while the DAPPMANAGER is not back on the router yet", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("waits for it after a router restart instead of failing", async () => {
    let back = false;
    box.session = session(() => back);
    const r = settle(api.listPackages());
    await vi.advanceTimersByTimeAsync(5000);
    expect(r).toEqual({});
    back = true;
    await vi.advanceTimersByTimeAsync(2000);
    expect(r.value).toEqual([{ name: "teku" }]);
  });

  it("gives up after a minute, with the same error as before", async () => {
    box.session = session(() => false);
    const r = settle(api.listPackages());
    await vi.advanceTimersByTimeAsync(58 * 1000);
    expect(r).toEqual({});
    await vi.advanceTimersByTimeAsync(5000);
    expect(r.error).toContain("no callee registered");
  });

  it("does not wait for a call that an older DAPPMANAGER does not have", async () => {
    box.session = session(event => event === PING);
    const r = settle(api.listPackages());
    await vi.advanceTimersByTimeAsync(1500);
    expect(r.error).toContain("no callee registered");
    expect(box.session.calls.filter(e => e === LIST)).toHaveLength(2);
  });

  it("stops waiting when the connection closes: the next one asks again", async () => {
    box.session = session(() => false);
    const r = settle(api.listPackages());
    await vi.advanceTimersByTimeAsync(3000);
    box.session.isOpen = false;
    await vi.advanceTimersByTimeAsync(1500);
    expect(r.error).toContain("no callee registered");
  });

  it("never repeats a call that reached the DAPPMANAGER", async () => {
    const s = { isOpen: true, calls: 0, call: async () => { s.calls++; throw Object.assign(new Error("disk full"), { error: "wamp.error.runtime_error" }); } };
    box.session = s;
    const r = settle(api.listPackages());
    await vi.advanceTimersByTimeAsync(100);
    expect(r.error).toBe("disk full");
    expect(s.calls).toBe(1);
  });
});
