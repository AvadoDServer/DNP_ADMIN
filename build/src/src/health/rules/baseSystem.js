// The last Debian without free security updates (Debian 11: 2026-08-31)
export const LAST_OLD_DEBIAN = 11;

/**
 * The box runs Debian 11 or older (health/baseSystem.js, switched off there
 * with SHOW_OLD_BASE_SYSTEM_NOTE). A tip the owner can hide: there is nothing
 * for them to do. Never tell them to reinstall: the installer erases the
 * disks, validator keys and wallets included.
 */
export function oldBaseSystem({ baseSystem }) {
  const { debian } = baseSystem;
  if (!debian || debian > LAST_OLD_DEBIAN) return null;
  return {
    id: `old-base-system:${debian}`,
    severity: "info",
    topic: "core",
    title: "Your AVADO's base system is getting old",
    why: `The system under your apps (Debian ${debian}) no longer gets security updates. Your AVADO keeps working and your apps still update as usual. You don't need to do anything now: we are preparing an update for it and will tell you here when it is ready.`,
    fix: null,
    dismissable: true,
  };
}
oldBaseSystem.needs = "baseSystem";
