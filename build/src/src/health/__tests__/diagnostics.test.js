import { deriveProblems, scrub, lastError, clip, formatDuration, storeCause, processesDown, shortTime, kernelText } from "health/diagnostics";
import { ticket0928, healthy, tekuOptionCrash } from "./fixtures-diagnostics";

const clone = v => JSON.parse(JSON.stringify(v));
const NOW = ticket0928.now;
const problems = (d, logs = [], packages = ticket0928.packages) => deriveProblems(d, packages, logs, NOW);
const texts = list => list.map(p => p.text);

describe("deriveProblems on ticket-0928", () => {
  const found = problems(ticket0928.diagnostics, ticket0928.userActionLogs);

  it("finds Teku's program down with its last error and the checkpoint URL in use, first", () => {
    expect(found[0].severity).toBe("critical");
    expect(found[0].appId).toBe("teku.avado.dnp.dappnode.eth");
    expect(found[0].text).toMatch(/^Teku Consensus Client: the teku process is not running \(FATAL: Exited too quickly/);
    expect(found[0].text).toContain('Last error: "FATAL - Exiting due to fatal error in BeaconChainController');
    expect(found[0].text).toContain("Connect timed out");
    expect(found[0].text).toContain("Checkpoint URL in use: https://sync-mainnet.beaconcha.in");
  });

  it("explains 'Can't check for updates': IPFS reaches none of the AVADO store nodes", () => {
    expect(texts(found)).toContain(
      "Can't check for updates because IPFS could not fetch the catalogue (timed out after 8000 ms); IPFS is not connected to the AVADO store nodes (peers: 3)"
    );
  });

  it("says the box is on Wi-Fi with no Ethernet link, as a warning", () => {
    const wifi = found.find(p => p.text.startsWith("The box uses Wi-Fi"));
    expect(wifi).toEqual({ severity: "warning", text: "The box uses Wi-Fi (wlan0) for its internet connection; the Ethernet port has no link", appId: undefined });
  });

  it("nothing else: no API line for Teku (its program is down), two Wi-Fi blips are not flapping", () => {
    expect(found).toHaveLength(3);
    expect(texts(found).join("\n")).not.toContain("API does not answer");
  });

  it("is most severe first", () => {
    const order = ["critical", "warning", "info"];
    const ranks = found.map(p => order.indexOf(p.severity));
    expect([...ranks].sort()).toEqual(ranks);
  });
});

describe("deriveProblems on a healthy box", () => {
  it("finds nothing", () => {
    expect(problems(healthy.diagnostics, [], healthy.packages)).toEqual([]);
  });
  it("finds nothing without diagnostics", () => {
    expect(problems(null)).toEqual([]);
  });
});

describe("deriveProblems, one rule at a time", () => {
  const box = () => clone(healthy.diagnostics);
  const pkgs = healthy.packages;
  const nimbus = d => d.containers.find(c => c.id === "nimbus.avado.dnp.dappnode.eth");

  it("an exited, OOM-killed app; a restart loop", () => {
    const d = box();
    Object.assign(nimbus(d), { state: "exited", exitCode: 137, status: "Exited (137) 5 minutes ago", oomKilled: true, processes: [] });
    Object.assign(d.containers[1], { restartCount: 5, uptimeSeconds: 120 });
    const t = texts(problems(d, [], pkgs));
    expect(t).toContain("Nimbus is exited (exit code 137, Exited (137) 5 minutes ago)");
    expect(t).toContain("Nimbus was killed because the box ran out of memory");
    expect(t).toContain("Nethermind Execution Client restarted 5 times recently");
  });

  it("a program stopped from the app's page is only info; FATAL, BACKOFF and EXITED are not running", () => {
    const d = box();
    nimbus(d).processes[0] = { name: "nimbus", state: "STOPPED", description: "Oct 14 10:00 AM" };
    expect(problems(d, [], pkgs)).toEqual([
      { severity: "info", text: "Nimbus: the nimbus process is stopped (stopped from the app)", appId: "nimbus.avado.dnp.dappnode.eth" },
    ]);
    for (const state of ["FATAL", "BACKOFF", "EXITED"]) {
      nimbus(d).processes[0] = { name: "nimbus", state, description: "Exited too quickly" };
      expect(problems(d, [], pkgs)[0]).toMatchObject({ severity: "critical", text: expect.stringContaining(`the nimbus process is not running (${state}: Exited too quickly)`) });
    }
  });

  it("the light variant (no programs, no log) finds nothing and does not crash", () => {
    const d = box();
    for (const c of d.containers) Object.assign(c, { processes: [], log: null, settings: null });
    Object.assign(d, { host: null, network: null, clients: null });
    expect(problems(d, [], pkgs)).toEqual([]);
  });

  it("the store chain: DNS, then internet, then IPFS, then the step the catalogue error names, then store nodes", () => {
    const d = box();
    d.network.store.catalogue = { ok: false, ms: 8000, error: "boom" };
    expect(storeCause(d.network)).toBe("boom");
    d.network.store.catalogue.error = "rpc.ava.do: request timed out after 5000 ms";
    expect(storeCause(d.network)).toBe("the AVADO update server did not answer (request timed out after 5000 ms)");
    d.network.store.catalogue.error = "IPFS: no providers found";
    expect(storeCause(d.network)).toBe("IPFS could not fetch the catalogue (no providers found)");
    d.network.store.ipfs.storePeersConnected = 0;
    expect(storeCause(d.network)).toBe("IPFS could not fetch the catalogue (no providers found); IPFS is not connected to the AVADO store nodes (peers: 41)");
    d.network.store.catalogue.error = "rpc.ava.do: 502 Bad Gateway";
    expect(storeCause(d.network)).toBe("the AVADO update server did not answer (502 Bad Gateway)");
    // No step named: the error as it came
    d.network.store.catalogue.error = "boom";
    expect(storeCause(d.network)).toBe("boom");
    Object.assign(d.network.store.ipfs, { restarting: true, restartCount: 9, lastLogLines: ["Error: repo corrupted"] });
    expect(storeCause(d.network)).toBe("IPFS is restarting (9 restarts, last line: Error: repo corrupted)");
    d.network.internet["https://bo.ava.do/"] = { ok: true, status: 404, ms: 90 };
    expect(storeCause(d.network)).toMatch(/^IPFS is restarting/);
    d.network.internet["https://bo.ava.do/"] = { ok: false, error: "ETIMEDOUT" };
    expect(storeCause(d.network)).toBe("the box has no internet connection (ETIMEDOUT)");
    d.network.dns.resolves["bo.ava.do"] = { ok: false, error: "EAI_AGAIN" };
    expect(texts(problems(d, [], pkgs))).toContain("Can't check for updates because the box cannot resolve internet names (DNS)");
  });

  it("Wi-Fi with a working Ethernet port is only info", () => {
    const d = box();
    d.network.interfaces.push({ name: "wlp3s0", type: "wifi", up: true, carrier: true, ipv4: ["192.168.1.9/24"] });
    d.network.defaultRoute = { interface: "wlp3s0", gateway: "192.168.1.1" };
    expect(problems(d, [], pkgs)).toEqual([{ severity: "info", text: "The box uses Wi-Fi (wlp3s0) for its internet connection", appId: undefined }]);
  });

  it("a restart without a reboot from the dashboard: a warning under 6 h, info under 24 h", () => {
    const booted = hours => {
      const d = box();
      d.host.uptimeSeconds = hours * 3600;
      d.host.bootedAt = new Date(NOW.getTime() - hours * 3600 * 1000).toISOString();
      return d;
    };
    expect(problems(booted(3), [], pkgs)).toEqual([
      {
        severity: "warning",
        text: "The box restarted 3 h ago without a reboot from the AVADO dashboard (power loss, crash or a reboot from the terminal)",
        appId: undefined,
      },
    ]);
    expect(problems(booted(10), [], pkgs)[0].severity).toBe("info");
    expect(problems(booted(25), [], pkgs)).toEqual([]);
    // rebootHost (DAPPMANAGER 10.0.53 logs it) up to 15 min before the boot explains it
    const at = minutes => [{ timestamp: new Date(NOW.getTime() - 3 * 3600 * 1000 - minutes * 60 * 1000).toISOString(), event: "rebootHost", level: "info" }];
    expect(problems(booted(3), at(1), pkgs)).toEqual([]);
    expect(problems(booted(3), [{ ...at(1)[0], event: "rebootHost.dappmanager.dnp.dappnode.eth" }], pkgs)).toEqual([]);
    expect(problems(booted(3), at(20), pkgs)).toHaveLength(1);
  });

  it("kernel log, temperatures and memory", () => {
    const d = box();
    d.host.dmesg = {
      oom: ["Out of memory: Killed process 123 (java)", "oom-kill: constraint=CONSTRAINT_NONE"],
      hardware: ["nvme nvme0: I/O 12 QID 3 timeout, reset controller"],
      network: ["enp2s0: Link is Down", "enp2s0: Link is Up", "enp2s0: Link is Down"],
    };
    d.host.temperatures.push({ name: "nvme Composite", celsius: 84.9 });
    Object.assign(d.host, { memAvailableMB: 900, swapUsedMB: 950 });
    const t = texts(problems(d, [], pkgs));
    expect(t).toContain("The system killed processes for lack of memory (2 times in the kernel log)");
    expect(t).toContain('Kernel reports hardware errors: "nvme nvme0: I/O 12 QID 3 timeout, reset controller"');
    expect(t).toContain("The network link went down and up 3 times");
    expect(t).toContain("nvme Composite is at 84.9 °C");
    expect(t).toContain("The box is out of memory (900 MB of 31862 MB free, swap 950 of 976 MB used)");
  });

  // DAPPMANAGER 10.0.63: how the boot before this one ended
  const booted = hours => {
    const d = box();
    d.host.uptimeSeconds = hours * 3600;
    d.host.bootedAt = new Date(NOW.getTime() - hours * 3600 * 1000).toISOString();
    return d;
  };
  const prevBoot = extra => ({
    startedAt: "2026-10-12T08:00:00.000Z",
    endedAt: "2026-10-14T05:59:58.000Z",
    cleanShutdown: false,
    oom: [],
    hardware: [],
    network: [],
    nic: [],
    crash: [],
    lastLines: [],
    ...extra,
  });

  it("a restart after the box went off without shutting down, or after a proper shutdown", () => {
    const d = booted(3);
    d.host.previousBoot = prevBoot();
    expect(problems(d, [], pkgs)).toEqual([
      {
        severity: "warning",
        text: "The box restarted 3 h ago after it went off without shutting down (a power cut, or it froze and was switched off); its log ends at 2026-10-14 05:59 UTC",
        appId: undefined,
      },
    ]);
    d.host.previousBoot = prevBoot({ cleanShutdown: true });
    expect(texts(problems(d, [], pkgs))).toEqual([
      "The box restarted 3 h ago without a reboot from the AVADO dashboard (a reboot from the terminal or the power button)",
    ]);
    // the dashboard's Restart explains it either way
    const asked = [{ timestamp: new Date(NOW.getTime() - 3 * 3600 * 1000 - 60 * 1000).toISOString(), event: "rebootHost", level: "info" }];
    expect(problems(d, asked, pkgs)).toEqual([]);
    // no earlier boot in the journal: as before
    d.host.previousBoot = null;
    expect(texts(problems(d, [], pkgs))[0]).toContain("(power loss, crash or a reboot from the terminal)");
  });

  it("what the kernel said before the last restart; old news after a week", () => {
    const d = booted(30);
    d.host.previousBoot = prevBoot({
      crash: ["2026-10-14T07:55:00+02:00 AVADO kernel: watchdog: BUG: soft lockup - CPU#2 stuck for 22s! [java:4242]"],
      nic: ["2026-10-14T07:40:00+02:00 AVADO kernel: NETDEV WATCHDOG: enp2s0 (r8169): transmit queue 0 timed out"],
      hardware: ["2026-10-14T07:41:00+02:00 AVADO kernel: nvme nvme0: I/O 12 QID 3 timeout, reset controller"],
      oom: ["2026-10-14T07:50:00+02:00 AVADO kernel: Out of memory: Killed process 4242 (java)"],
      network: ["a: Link is Down", "a: Link is Up", "a: Link is Down"],
    });
    expect(problems(d, [], pkgs)).toEqual([
      { severity: "critical", text: 'Before the last restart the kernel crashed or froze: "watchdog: BUG: soft lockup - CPU#2 stuck for 22s! [java:4242]"', appId: undefined },
      { severity: "critical", text: 'Before the last restart the network card stopped working: "NETDEV WATCHDOG: enp2s0 (r8169): transmit queue 0 timed out"', appId: undefined },
      { severity: "critical", text: 'Before the last restart the kernel reported hardware errors: "nvme nvme0: I/O 12 QID 3 timeout, reset controller"', appId: undefined },
      { severity: "warning", text: "Before the last restart the system killed processes for lack of memory (1 time in the kernel log)", appId: undefined },
      { severity: "warning", text: "Before the last restart the network link went down and up 3 times", appId: undefined },
    ]);
    const old = booted(8 * 24);
    old.host.previousBoot = d.host.previousBoot;
    expect(problems(old, [], pkgs).map(p => p.severity)).toEqual(["info", "info", "info", "info", "info"]);
    // a proper shutdown with nothing in its kernel log: nothing to say
    const clean = booted(30);
    clean.host.previousBoot = prevBoot({ cleanShutdown: true });
    expect(problems(clean, [], pkgs)).toEqual([]);
  });

  it("a frozen network card in this boot's kernel log", () => {
    const d = box();
    d.host.dmesg = { oom: [], hardware: [], network: [], nic: ["[Wed Oct 14 10:50:00 2026] NETDEV WATCHDOG: enp2s0 (r8169): transmit queue 0 timed out"] };
    expect(problems(d, [], pkgs)).toEqual([
      { severity: "critical", text: 'The network card stopped working: "[Wed Oct 14 10:50:00 2026] NETDEV WATCHDOG: enp2s0 (r8169): transmit queue 0 timed out"', appId: undefined },
    ]);
  });

  it("crash dumps the kernel saved: a warning for a recent one, info for old ones", () => {
    const d = box();
    const day = 86400 * 1000;
    const file = (daysAgo, i) => ({ savedAt: new Date(NOW.getTime() - daysAgo * day).toISOString(), file: `/sys/fs/pstore/dmesg-efi-${i}` });
    d.host.crashDumps = {
      files: [file(40, 1), file(2, 2)],
      lastLines: ["Panic#1 Part1", "<0>[ 9000.123456] Kernel panic - not syncing: Fatal exception in interrupt"],
    };
    expect(problems(d, [], pkgs)).toEqual([
      {
        severity: "warning",
        text: `The kernel saved 2 crash reports, the newest on ${shortTime(file(2, 2).savedAt)}: "Kernel panic - not syncing: Fatal exception in interrupt"`,
        appId: undefined,
      },
    ]);
    d.host.crashDumps = { files: [file(60, 1), file(50, 2), file(45, 3), file(40, 4), file(35, 5)], lastLines: [] };
    expect(problems(d, [], pkgs)).toEqual([
      { severity: "info", text: `The kernel saved 5 or more crash reports, the newest on ${shortTime(file(35, 5).savedAt)}`, appId: undefined },
    ]);
    d.host.crashDumps = { files: [{ savedAt: null, file: "/sys/fs/pstore/dmesg-efi-1" }], lastLines: [] };
    expect(texts(problems(d, [], pkgs))).toEqual(["The kernel saved a crash report"]);
    d.host.crashDumps = null;
    expect(problems(d, [], pkgs)).toEqual([]);
  });

  it("NVMe drives: failing, worn, too hot, media errors, a drive that stopped; a healthy one says nothing", () => {
    const healthy = { passed: true, criticalWarning: 0, percentUsed: 3, mediaErrors: 0, criticalTempMinutes: 0, errorLogEntries: 12, unsafeShutdowns: 45 };
    const drive = (name, smart, extra = {}) => ({ name, model: "Samsung SSD 990 PRO 2TB", state: "live", smart, smartError: null, ...extra });
    const d = box();
    d.host.nvme = { apstMaxLatencyUs: 100000, drives: [drive("nvme0", healthy)] };
    expect(problems(d, [], pkgs)).toEqual([]);
    d.host.nvme.drives = [
      drive("nvme0", { ...healthy, passed: false, criticalWarning: 0x0c, mediaErrors: 17 }),
      drive("nvme1", { ...healthy, percentUsed: 93, criticalTempMinutes: 12 }),
      drive("nvme2", null, { model: null, state: "dead", smartError: "Smartctl open device: /dev/nvme2 failed: No such device" }),
      drive("nvme3", null, { smartError: "smartctl is not installed" }),
    ];
    expect(problems(d, [], pkgs)).toEqual([
      {
        severity: "critical",
        text: "The disk nvme0 (Samsung SSD 990 PRO 2TB) reports that it is failing: it is wearing out (media errors), it has switched itself to read-only",
        appId: undefined,
      },
      { severity: "critical", text: "The disk nvme2 is not working (state: dead)", appId: undefined },
      { severity: "warning", text: "The disk nvme0 (Samsung SSD 990 PRO 2TB) could not read or write parts of its storage (17 media errors)", appId: undefined },
      { severity: "warning", text: "The disk nvme1 (Samsung SSD 990 PRO 2TB) has used 93% of its rated life", appId: undefined },
      { severity: "warning", text: "The disk nvme1 (Samsung SSD 990 PRO 2TB) has spent 12 minutes above its critical temperature", appId: undefined },
    ]);
    d.host.nvme.drives = [drive("nvme0", { ...healthy, percentUsed: 104 }), drive("nvme1", { ...healthy, passed: false })];
    expect(problems(d, [], pkgs)).toEqual([
      { severity: "critical", text: "The disk nvme0 (Samsung SSD 990 PRO 2TB) has used 104% of its rated life", appId: undefined },
      { severity: "critical", text: "The disk nvme1 (Samsung SSD 990 PRO 2TB) reports that it is failing: its own health check failed", appId: undefined },
    ]);
  });

  it("a clock that was off when the box started: a warning from 2 minutes, info from 30 s", () => {
    const d = box();
    d.host.clock = { offsetAtBootSeconds: 3120, rtcLocal: true, synced: true };
    expect(problems(d, [], pkgs)).toEqual([
      {
        severity: "warning",
        text: "The box's clock was 52 min fast when it started: its hardware clock is off, so after every restart the time is wrong until network time corrects it, and Prometheus throws away its data for about 52 min",
        appId: undefined,
      },
    ]);
    d.host.clock.offsetAtBootSeconds = -45;
    expect(problems(d, [], pkgs)).toEqual([
      {
        severity: "info",
        text: "The box's clock was 45 s slow when it started: its hardware clock is off, so after every restart the time is wrong until network time corrects it",
        appId: undefined,
      },
    ]);
    for (const offsetAtBootSeconds of [0, 29, -29, null]) {
      d.host.clock.offsetAtBootSeconds = offsetAtBootSeconds;
      expect(problems(d, [], pkgs)).toEqual([]);
    }
    d.host.clock = null;
    expect(problems(d, [], pkgs)).toEqual([]);
  });

  it("shortTime and kernelText", () => {
    expect(shortTime("2026-11-30T05:59:58.000Z")).toBe("2026-11-30 05:59 UTC");
    expect(shortTime("nonsense")).toBe("nonsense");
    expect(kernelText("2026-11-30T07:55:00+02:00 AVADO kernel: watchdog: BUG: soft lockup")).toBe("watchdog: BUG: soft lockup");
    expect(kernelText("2026-10-20T22:34:36+0200 AVADO kernel: r8169 0000:02:00.0 enp2s0: Link is Down")).toBe("r8169 0000:02:00.0 enp2s0: Link is Down");
    expect(kernelText("<4>[ 9000.100000] RIP: 0010:net_rx_action+0x29f/0x3c0")).toBe("RIP: 0010:net_rx_action+0x29f/0x3c0");
  });

  it("the clients' own view", () => {
    const d = box();
    const [beacon, exec] = d.clients;
    beacon.api.syncing = { isSyncing: true, headSlot: 100, syncDistance: 5000, isOptimistic: false, elOffline: true };
    beacon.api.peers = 4;
    exec.api.syncing = { currentBlock: 100, highestBlock: 200, startingBlock: 0, synced: false };
    d.clients.push({ id: "eth2validator.avado.dnp.dappnode.eth", role: "validator", client: "prysm", network: "mainnet", api: { reachable: true }, validators: { count: 0 } });
    const t = texts(problems(d, [], pkgs));
    expect(t).toContain("Nimbus is syncing (5000 slots behind)");
    expect(t).toContain("Nimbus is not connected to the execution client");
    expect(t).toContain("Nimbus has only 4 peers");
    expect(t).toContain("Nethermind Execution Client is syncing (block 100 of 200)");
    expect(t).toContain("eth2validator has no validator keys");
  });

  it("no validator keys is said only for a validator client, not for a beacon node without keys", () => {
    const d = box();
    d.clients[0].validators = { count: 0 };
    expect(problems(d, [], pkgs)).toEqual([]);
  });

  it("Prysm's validator has only `reachable`: nothing when it answers, its key manager when it does not", () => {
    const d = box();
    const vc = { id: "eth2validator.avado.dnp.dappnode.eth", role: "validator", client: "prysm", network: "mainnet", api: { reachable: true }, validators: { count: 3 } };
    d.clients.push(vc);
    expect(problems(d, [], pkgs)).toEqual([]);
    vc.api = { reachable: false, error: "timeout" };
    expect(texts(problems(d, [], pkgs))).toEqual(["eth2validator's key manager does not answer (timeout)"]);
  });

  it("a program being stopped (UNKNOWN \"STOPPING …\") is only info, and its API is not blamed", () => {
    const d = box();
    nimbus(d).processes[0] = { name: "nimbus", state: "UNKNOWN", description: "STOPPING Oct 14 11:45 AM" };
    d.clients[0].api = { reachable: false, error: "connect ECONNREFUSED" };
    expect(problems(d, [], pkgs)).toEqual([
      { severity: "info", text: "Nimbus: the nimbus process is stopping (stopped from the app)", appId: "nimbus.avado.dnp.dappnode.eth" },
    ]);
    nimbus(d).processes[0] = { name: "nimbus", state: "UNKNOWN", description: "unknown state" };
    expect(texts(problems(d, [], pkgs))).not.toContain(expect.stringContaining("process is not running"));
  });

  it("an API that does not answer while its program runs", () => {
    const d = box();
    d.clients[0].api = { reachable: false, error: "connect ECONNREFUSED 172.33.0.9:5052" };
    expect(texts(problems(d, [], pkgs))).toEqual(["Nimbus's API does not answer (connect ECONNREFUSED 172.33.0.9:5052)"]);
  });
});

describe("helpers", () => {
  it("scrub: long hex, key=value secrets, bearer tokens, URL passwords, mnemonics; keeps addresses", () => {
    expect(scrub("root " + "ab".repeat(40))).toBe("root ababab…");
    expect(scrub("PASSWORD=hunter2 and api_key: xyz")).toBe("PASSWORD=<redacted> and api_key=<redacted>");
    expect(scrub("Authorization: Bearer eyJ.abc")).toBe("Authorization: Bearer <redacted>");
    expect(scrub("https://user:pa55@node.example/x")).toBe("https://<redacted>@node.example/x");
    expect(scrub("a b c d e f g h i j k l")).toBe("<12+ words redacted>");
    expect(scrub("fee recipient 0x4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f70")).toBe("fee recipient 0x4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f70");
  });

  it("lastError: skips supervisord's bookkeeping and prefers a line with an error level", () => {
    const c = ticket0928.diagnostics.containers[0];
    expect(lastError(c)).toMatch(/^FATAL - Exiting due to fatal error/);
    expect(lastError(c).length).toBeLessThanOrEqual(160);
    expect(lastError({ log: { errors: ["x INFO gave up: teku entered FATAL state"] } })).toBe("x INFO gave up: teku entered FATAL state");
    expect(lastError({ log: null })).toBeNull();
  });

  it("lastError on the test box: the client's own complaint before supervisord's crash marker, not the monitor's polling", () => {
    expect(lastError(tekuOptionCrash, "teku")).toBe("Invalid value for option '--p2p-peer-lower-bound': cannot convert 'null' to OptionalInt");
    expect(lastError(tekuOptionCrash)).toBe("Invalid value for option '--p2p-peer-lower-bound': cannot convert 'null' to OptionalInt");
    // The ticket's still is the checkpoint failure
    expect(lastError(ticket0928.diagnostics.containers[0], "teku")).toMatch(/^FATAL - Exiting .*Connect timed out$/);
  });

  it("lastError when the marker has left the last lines: never the monitor's noise or jq", () => {
    const noisy = {
      log: {
        lines: Array.from({ length: 40 }, (_, i) => `2026-10-14T14:${String(i).padStart(2, "0")}:00.000Z request failed: get https://teku.my.ava.do:5052/eth/v1/keystores`),
        errors: [
          "2026-10-14T13:02:13.611Z 2026-10-14 13:02:13,611 INFO gave up: teku entered FATAL state, too many start retries too quickly",
          "2026-10-14T14:38:00.000Z request failed: get https://teku.my.ava.do:5052/eth/v1/keystores",
          "2026-10-14T14:38:00.002Z jq: error (at <stdin>:0): Cannot iterate over null (null)",
          "2026-10-14T14:39:00.000Z fetching validators returned 502",
        ],
      },
    };
    expect(lastError(noisy, "teku")).toBe("INFO gave up: teku entered FATAL state, too many start retries too quickly");
    // Another program's marker is not this one's
    const other = { log: { lines: ["boom error in teku", "INFO exited: monitor (exit status 1; not expected)"], errors: ["boom error in teku"] } };
    expect(lastError(other, "teku")).toBe("boom error in teku");
  });

  it("the problem line quotes the test box's real cause", () => {
    const d = JSON.parse(JSON.stringify(ticket0928.diagnostics));
    d.containers[0] = JSON.parse(JSON.stringify(tekuOptionCrash));
    const [first] = deriveProblems(d, ticket0928.packages, [], NOW);
    expect(first.text).toContain(`Last error: "Invalid value for option '--p2p-peer-lower-bound': cannot convert 'null' to OptionalInt"`);
    expect(first.text).not.toContain("request failed");
  });

  it("clip keeps both ends", () => {
    const s = `start ${"x".repeat(300)} end`;
    expect(clip(s, 40)).toHaveLength(40);
    expect(clip(s, 40).startsWith("start")).toBe(true);
    expect(clip(s, 40).endsWith(" end")).toBe(true);
  });

  it("formatDuration", () => {
    expect(formatDuration(444217)).toBe("5 days 3 h");
    expect(formatDuration(4161)).toBe("1 h 9 min");
    expect(formatDuration(86400)).toBe("1 day");
    expect(formatDuration(50)).toBe("50 s");
    expect(formatDuration(null)).toBe("?");
  });

  it("processesDown: nothing for a stopped container (that is the container's own finding)", () => {
    const c = { ...ticket0928.diagnostics.containers[0], state: "exited" };
    expect(processesDown(c)).toEqual([]);
  });
});
