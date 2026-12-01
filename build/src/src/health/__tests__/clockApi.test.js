const { api } = vi.hoisted(() => ({ api: { getClock: vi.fn(), fixClock: vi.fn() } }));
vi.mock("API/rpcMethods", () => ({ default: api }));

import { getClock, fixClock, subscribeClockFix, FIX_PROGRESS_TEXT } from "health/clockApi";

describe("clockApi", () => {
  beforeEach(() => {
    api.getClock.mockReset();
    api.fixClock.mockReset();
  });

  it("getClock asks the DAPPMANAGER", async () => {
    api.getClock.mockResolvedValue({ offsetAtBootSeconds: 0 });
    expect(await getClock()).toEqual({ offsetAtBootSeconds: 0 });
    expect(api.getClock).toHaveBeenCalledWith({});
  });

  it("fixClock: a progress toast, a second click joins the first, listeners run after it", async () => {
    let finish;
    api.fixClock.mockReturnValue(new Promise(resolve => (finish = resolve)));
    const after = vi.fn();
    const unsubscribe = subscribeClockFix(after);
    const a = fixClock();
    const b = fixClock();
    expect(a).toBe(b);
    await vi.waitFor(() => expect(api.fixClock).toHaveBeenCalledTimes(1));
    expect(api.fixClock).toHaveBeenCalledWith({}, { toastMessage: FIX_PROGRESS_TEXT });
    expect(after).not.toHaveBeenCalled();
    finish({ rtc: "utc", chrony: "installed" });
    await a;
    expect(after).toHaveBeenCalledTimes(1);
    unsubscribe();
    api.fixClock.mockResolvedValue(undefined);
    await fixClock();
    expect(after).toHaveBeenCalledTimes(1);
    expect(api.fixClock).toHaveBeenCalledTimes(2);
  });
});
