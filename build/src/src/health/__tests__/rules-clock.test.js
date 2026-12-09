import { clockOff, CLOCK_OFF_SECONDS } from "health/rules/clock";

const clock = over => ({ offsetAtBootSeconds: 3120, rtcLocal: true, synced: true, timeDaemon: "systemd-timesyncd", ...over });

describe("clockOff", () => {
  it("a clock that started 52 minutes fast: a warning with the Fix button", () => {
    expect(clockOff({ clock: clock() })).toEqual([
      {
        id: "clock-off",
        severity: "warning",
        topic: "core",
        appId: "dappmanager.dnp.dappnode.eth",
        title: "The box's clock is off after restarts",
        why:
          "When your AVADO last started, its clock was 52 minutes fast. Its built-in clock has drifted, so after every restart the time is wrong until it is corrected over the internet. " +
          "Validators need the right time, and the monitoring app loses its data meanwhile. Fixing it sets the built-in clock right and, where it can, installs chrony, which keeps the time exact.",
        fix: { kind: "action", action: "fixClock", label: "Fix the clock" },
        dismissable: true,
      },
    ]);
  });

  it("warns that every app restarts when a cut-off Docker install has to be finished first (DAPPMANAGER 10.0.68)", () => {
    const [f] = clockOff({ clock: clock({ unfinishedInstall: ["containerd.io", "man-db"], restartsApps: true }) });
    expect(f.why).toMatch(/A power cut interrupted a system update on your AVADO \(containerd\.io\)\. Fixing the clock finishes it first: all apps restart for about a minute, and this page disconnects and reconnects by itself\.$/);
    // a half-done package that doesn't restart Docker: no warning
    const [g] = clockOff({ clock: clock({ unfinishedInstall: ["man-db"], restartsApps: false }) });
    expect(g.why).not.toMatch(/restart for about a minute/);
  });

  it("slow, hours, and the 2-minute line", () => {
    expect(clockOff({ clock: clock({ offsetAtBootSeconds: -150 }) })[0].why).toContain("its clock was 3 minutes slow.");
    expect(clockOff({ clock: clock({ offsetAtBootSeconds: 3 * 3600 }) })[0].why).toContain("its clock was 3 hours fast.");
    expect(clockOff({ clock: clock({ offsetAtBootSeconds: CLOCK_OFF_SECONDS }) })).toHaveLength(1);
    expect(clockOff({ clock: clock({ offsetAtBootSeconds: CLOCK_OFF_SECONDS - 1 }) })).toEqual([]);
    expect(clockOff({ clock: clock({ offsetAtBootSeconds: -(CLOCK_OFF_SECONDS - 1) }) })).toEqual([]);
  });

  it("gone once the hardware clock is in UTC, with or without chrony", () => {
    expect(clockOff({ clock: clock({ rtcLocal: false, timeDaemon: "chronyd" }) })).toEqual([]);
    // Fix the clock set the hardware clock but could not install chrony (most
    // boxes: the time service in use can't be saved for a way back). The
    // offset is from this boot's start; the next start is right.
    expect(clockOff({ clock: clock({ rtcLocal: false, timeDaemon: "systemd-timesyncd" }) })).toEqual([]);
    expect(clockOff({ clock: clock({ rtcLocal: false, timeDaemon: null }) })).toEqual([]);
  });

  it("stays while the hardware clock is in local time, or its mode is not known", () => {
    expect(clockOff({ clock: clock({ rtcLocal: true, timeDaemon: "chronyd" }) })).toHaveLength(1);
    expect(clockOff({ clock: clock({ rtcLocal: null }) })).toHaveLength(1);
    expect(clockOff({ clock: clock({ rtcLocal: undefined }) })).toHaveLength(1);
  });

  it("nothing without a reading", () => {
    expect(clockOff({ clock: null })).toEqual([]);
    expect(clockOff({})).toEqual([]);
    expect(clockOff({ clock: clock({ offsetAtBootSeconds: null }) })).toEqual([]);
  });
});
