import { DAPPMANAGER_PACKAGE } from "health/clients";

// From this much off at a start the box gets the finding and its Fix button
export const CLOCK_OFF_SECONDS = 120;

const minutes = s => {
  const m = Math.round(s / 60);
  return m >= 120 ? `${Math.round(m / 60)} hours` : `${m} minute${m === 1 ? "" : "s"}`;
};

/**
 * The box's clock was off when it started (DAPPMANAGER 10.0.65 getClock,
 * fetched by HealthProvider as `clock`): its built-in (hardware) clock has
 * drifted. AVADO OS 1 keeps it in local time, so nothing writes the right
 * time back to it. After every restart the time is wrong until network time
 * corrects it; a clock that started fast also makes Prometheus throw away
 * its data for that long.
 *
 * The fix (fixClock) sets the hardware clock to UTC from the right time and,
 * where it can, installs chrony. Gone once the hardware clock is in UTC: that
 * is what makes the next start right (the offset itself is this boot's and
 * stays until the next start). chrony is not waited for: on most boxes it
 * can't be installed (the time service in use can't be saved for a way
 * back), and the standard time service keeps the time.
 */
export function clockOff({ clock }) {
  if (!clock || typeof clock !== "object") return [];
  const off = clock.offsetAtBootSeconds;
  if (typeof off !== "number" || !Number.isFinite(off) || Math.abs(off) < CLOCK_OFF_SECONDS) return [];
  if (clock.rtcLocal === false) return [];
  const by = `${minutes(Math.abs(off))} ${off > 0 ? "fast" : "slow"}`;
  // DAPPMANAGER 10.0.68: Fix the clock first finishes an install a power cut
  // left half-done, and finishing containerd or Docker restarts every app
  // (Jessiequeen's box, 2026-12-09: the page just lost its connection).
  const restarts =
    clock.restartsApps === true
      ? ` A power cut interrupted a system update on your AVADO (${(clock.unfinishedInstall || [])
          .filter(p => /^(containerd|docker|runc)/.test(p))
          .join(", ")}). Fixing the clock finishes it first: all apps restart for about a minute, and this page disconnects and reconnects by itself.`
      : "";
  return [
    {
      id: "clock-off",
      severity: "warning",
      topic: "core",
      appId: DAPPMANAGER_PACKAGE,
      title: "The box's clock is off after restarts",
      why:
        `When your AVADO last started, its clock was ${by}. Its built-in clock has drifted, so after every restart the time is wrong until it is corrected over the internet. ` +
        "Validators need the right time, and the monitoring app loses its data meanwhile. Fixing it sets the built-in clock right and, where it can, installs chrony, which keeps the time exact." +
        restarts,
      fix: { kind: "action", action: "fixClock", label: "Fix the clock" },
      dismissable: true,
    },
  ];
}
