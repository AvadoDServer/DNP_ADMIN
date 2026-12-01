import { buildReport, mailtoReport, REPORT_MAX_CHARS } from "health/report";
import { ticket0928, healthy, PLANTED_SECRETS } from "./fixtures-diagnostics";

const input = {
  verdict: { level: "critical", label: "Action required" },
  findings: [{ id: "consensus-without-execution:mainnet", severity: "critical", topic: "setup", title: "Nimbus has no execution client" }],
  packages: [{ name: "nimbus.avado.dnp.dappnode.eth", version: "0.0.48", state: "running", isCore: false,
    envs: { GF_SECURITY_ADMIN_PASSWORD: "hunter2", FEE_RECIPIENT: "0xabc" },
    volumes: [{ size: 2e11 }], manifest: { title: "Nimbus" } }],
  stats: { cpu: "4%", memory: "10%", disk: "12%", diskTotal: "3.6 TB" },
  // As the core sends them (DAPPMANAGER getParams): `internalip`, lower-case.
  params: { internalip: "192.168.1.20", ip: "85.84.83.82", nodeid: "0xNODE", name: "My AVADO" },
  chainData: [{ name: "Nimbus", syncing: false, message: "Synced" }],
  userActionLogs: [{ event: "restartPackage.dappmanager.dnp.dappnode.eth", level: "info", message: "Restarted", timestamp: "2026-09-22T10:00:00Z", kwargs: { id: "x", privateKey: "0xSECRET" } }],
  versions: { admin: "10.0.52", dappmanager: "10.0.47" },
  now: new Date("2026-09-22T12:00:00Z"),
};

describe("buildReport", () => {
  const r = buildReport(input);
  it("contains the verdict, findings, versions and apps", () => {
    expect(r).toContain("Action required");
    expect(r).toContain("[critical] Nimbus has no execution client");
    expect(r).toContain("admin 10.0.52");
    expect(r).toContain("Nimbus (nimbus.avado.dnp.dappnode.eth) 0.0.48 running");
    expect(r).toContain("- internal IP 192.168.1.20");
    expect(r).toContain("0xNODE");
  });
  it("also reads the old internalIp spelling", () => {
    expect(buildReport({ ...input, params: { internalIp: "192.168.1.30" } })).toContain("- internal IP 192.168.1.30");
    expect(buildReport({ ...input, params: {} })).toContain("- internal IP ?");
  });
  it("never leaks env values, public IPs or log arguments", () => {
    expect(r).not.toContain("hunter2");
    expect(r).not.toContain("0xabc");
    expect(r).not.toContain("85.84.83.82");
    expect(r).not.toContain("0xSECRET");
  });
  it("keeps the mailto link short", () => {
    const url = mailtoReport(r, input.verdict, input.findings);
    expect(url.startsWith("mailto:ziga@ava.do?subject=")).toBe(true);
    expect(url.length).toBeLessThanOrEqual(1800);
  });
  it("asks the user to attach the downloaded report, since a mailto link can't attach files", () => {
    const url = mailtoReport(r, input.verdict, input.findings);
    const body = decodeURIComponent(url.split("&body=")[1]);
    expect(body).toContain("Please attach the diagnostics report you downloaded (Help → Download report).");
    expect(body).not.toContain("is attached");
  });

  it("when trimming for length, drops findings lines first — the attach line always survives", () => {
    const manyLongFindings = Array.from({ length: 8 }, (_, i) => ({
      id: `f${i}`,
      severity: "warning",
      title: `Finding number ${i}: `.padEnd(220, "x"),
    }));
    const url = mailtoReport(r, input.verdict, manyLongFindings);
    expect(url.length).toBeLessThanOrEqual(1800);
    const body = decodeURIComponent(url.split("&body=")[1]);
    expect(body).toContain("Please attach the diagnostics report you downloaded (Help → Download report).");
    // At least one finding line had to be dropped to fit under the budget.
    const shownCount = manyLongFindings.filter(f => body.includes(f.title)).length;
    expect(shownCount).toBeLessThan(manyLongFindings.length);
  });

  it("reports 'still checking' instead of the verdict label when ready is false", () => {
    const stillChecking = buildReport({ ...input, findings: [], ready: false });
    expect(stillChecking).toContain("Health: still checking");
    expect(stillChecking).not.toContain("Action required");
  });

  it("mailtoReport also says 'still checking' (subject and body) when ready is false", () => {
    const url = mailtoReport(r, input.verdict, [], false);
    expect(url).toContain(encodeURIComponent("AVADO support: still checking"));
    const body = decodeURIComponent(url.split("&body=")[1]);
    expect(body).toContain("Health: still checking");
    expect(body).not.toContain("Action required");
  });

  it("still reports the real verdict when ready is true (or omitted, the default)", () => {
    expect(buildReport(input)).toContain("Health: Action required");
    const url = mailtoReport(r, input.verdict, input.findings, true);
    const body = decodeURIComponent(url.split("&body=")[1]);
    expect(body).toContain("Health: Action required");
  });
});

describe("buildReport with diagnostics (DAPPMANAGER 10.0.53)", () => {
  const ticket = buildReport({ ...ticket0928, ready: true });
  const sectionOrder = ["Health:", "What we found", "Versions", "Box", "Network", "Apps", "Processes", "Clients", "Chains", "Logs", "Recent activity"];
  const lines = ticket.split("\n");

  it("has every section, in order", () => {
    const at = sectionOrder.map(h => lines.findIndex(l => l === h || (h.endsWith(":") && l.startsWith(h))));
    expect(at.every(i => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("follows each finding with why and its first step", () => {
    expect(ticket).toContain("- [info] Can't check for updates\n    Why: Your AVADO could not reach the AVADO store.");
    expect(ticket).toContain("    Fix: Check that the network cable is plugged in and your router has internet.");
    expect(ticket).toContain("- [warning] MEV-Boost relays need a look\n    Why: Some relays you use are offline or retired.\n    Fix: Review relays");
  });

  it("finds the fault of ticket-0928: Teku's program down, the checkpoint URL, why updates fail", () => {
    const found = ticket.slice(ticket.indexOf("What we found"), ticket.indexOf("\nVersions"));
    expect(found).toContain("- [critical] Teku Consensus Client: the teku process is not running (FATAL: Exited too quickly");
    expect(found).toContain("Checkpoint URL in use: https://sync-mainnet.beaconcha.in");
    expect(found).toContain(
      "- [warning] Can't check for updates because IPFS could not fetch the catalogue (timed out after 8000 ms); IPFS is not connected to the AVADO store nodes (peers: 3)"
    );
    expect(found).toContain("- [warning] The box uses Wi-Fi (wlan0) for its internet connection; the Ethernet port has no link");
  });

  it("prints the box, network, apps, programs and clients", () => {
    expect(ticket).toContain("- up 5 days 3 h, booted at 2026-10-09T08:22:14.000Z");
    expect(ticket).toContain("- load 1.21 1.08 0.94 on 8 cores");
    expect(ticket).toContain("- memory 14.0 GB used of 31.1 GB, swap 12 MB used of 976 MB");
    expect(ticket).toContain("- system disk 1577 GB used of 3667 GB (1904 GB free)");
    expect(ticket).toContain("- temperatures: k10temp Tctl 61.4 °C");
    expect(ticket).toContain("- could not read: validators teku.avado.dnp.dappnode.eth: connect ECONNREFUSED 127.0.0.1:5052");
    expect(ticket).toContain("- wlan0 wifi up link 192.168.20.2/24");
    expect(ticket).toContain("- enp2s0 ethernet down no link");
    expect(ticket).not.toContain("veth8c2d1e4");
    expect(ticket).toContain("- default route via wlan0 (gateway 192.168.20.1)");
    expect(ticket).toContain("- IPFS running, restarts 0 (0 in the last hour), peers 3, AVADO store nodes 0 of 2");
    expect(ticket).toContain("- store catalogue: failed after 8003 ms (IPFS: timed out after 8000 ms)");
    expect(ticket).toContain("- Teku Consensus Client (teku.avado.dnp.dappnode.eth) 0.0.77 running, Up About an hour, restarts 0, exit 0, disk 1.0 GB");
    expect(ticket).toContain("    teku FATAL Exited too quickly (process log may have details)");
    expect(ticket).toContain("- Teku Consensus Client: beacon (teku, mainnet), API not answering (connect ECONNREFUSED 172.33.0.7:5051)");
    expect(ticket).toContain("    checkpoint URL (initial_state): https://sync-mainnet.beaconcha.in");
    expect(ticket).toContain("    execution endpoint (ee_endpoint): http://avado-dnp-nethermind.my.ava.do:8551");
    expect(ticket).toContain("    MEV-Boost (mev_boost): true");
    expect(ticket).toContain("synced, block 23571234 of 23571234, 50 peers");
  });

  it("prints the logs of every app plus IPFS and the DAPPMANAGER, not of other system apps", () => {
    const logs = ticket.slice(ticket.indexOf("\nLogs\n"), ticket.indexOf("\nRecent activity"));
    expect(logs).toContain("- Teku Consensus Client (teku.avado.dnp.dappnode.eth): 47 error lines in the last 500");
    expect(logs).toContain("- Dappmanager (dappmanager.dnp.dappnode.eth): 12 error lines");
    expect(logs).toContain("- ipfs (ipfs.dnp.dappnode.eth)");
    expect(logs).not.toContain("bind.dnp.dappnode.eth");
  });

  it("never shows a planted secret, env values or the public IP", () => {
    for (const s of PLANTED_SECRETS) expect(ticket).not.toContain(s);
    expect(ticket).toContain("keystore password=<redacted>");
    expect(ticket).toContain("<12+ words redacted>");
    expect(ticket).not.toContain("85.84.83.82");
    expect(ticket).not.toContain("keystore_password");
  });

  it("a healthy box: nothing beyond the health findings", () => {
    const r = buildReport({ ...healthy, ready: true });
    expect(r).toContain("What we found\n- nothing beyond the health findings\n");
    expect(r).toContain("    validator keys: 4");
  });

  it("stays under 200 000 characters, trimming the oldest log lines first", () => {
    const d = JSON.parse(JSON.stringify(ticket0928.diagnostics));
    const big = Array.from({ length: 40 }, (_, i) => `line ${i} ${"x".repeat(1900)}`);
    d.containers = Array.from({ length: 12 }, (_, i) => ({ ...d.containers[0], id: `app${i}.avado.dnp.dappnode.eth`, log: { lines: big, errors: big.slice(0, 5), errorCount: 500 } }));
    const r = buildReport({ ...ticket0928, diagnostics: d });
    expect(r.length).toBeLessThanOrEqual(REPORT_MAX_CHARS);
    expect(r).toContain("older left out");
    expect(r).toContain("\nRecent activity\n");
    // The newest line of an app survives, its oldest shown one is gone
    expect(r).toContain("line 39 ");
    expect(r).not.toMatch(/ {6}line 20 /);
  });
});

describe("buildReport: the boot before this one and crash dumps (DAPPMANAGER 10.0.63)", () => {
  const withHost = host => {
    const input = JSON.parse(JSON.stringify(ticket0928));
    Object.assign(input.diagnostics.host, host);
    return buildReport({ ...input, now: ticket0928.now, ready: true });
  };

  it("an older DAPPMANAGER sends neither: nothing printed", () => {
    const r = buildReport({ ...ticket0928, ready: true });
    expect(r).not.toContain("boot before this one");
    expect(r).not.toContain("crash dumps");
  });

  it("a boot that did not shut down properly, its kernel lines and the crash dumps", () => {
    const r = withHost({
      dmesg: { oom: [], hardware: [], network: [], nic: ["[Wed Oct 14 10:50:00 2026] NETDEV WATCHDOG: enp2s0 (r8169): transmit queue 0 timed out"] },
      previousBoot: {
        startedAt: "2026-10-12T08:00:00.000Z",
        endedAt: "2026-10-14T05:59:58.000Z",
        cleanShutdown: false,
        oom: [],
        hardware: [],
        network: [],
        nic: ["2026-10-14T07:40:00+02:00 AVADO kernel: NETDEV WATCHDOG: enp2s0 (r8169): transmit queue 0 timed out"],
        crash: [],
        lastLines: ["2026-10-14T07:40:00+02:00 AVADO kernel: NETDEV WATCHDOG: enp2s0 (r8169): transmit queue 0 timed out", "2026-10-14T07:59:58+02:00 AVADO kernel: r8169 0000:02:00.0 enp2s0: Link is Down"],
      },
      crashDumps: {
        files: [{ savedAt: "2026-10-13T10:00:00.000Z", file: "/sys/fs/pstore/dmesg-efi-176037840001001" }],
        lastLines: ["Panic#1 Part1", "<0>[ 9000.123456] Kernel panic - not syncing: Fatal exception in interrupt"],
      },
    });
    expect(r).toContain("- kernel log, network card: 1 line\n    [Wed Oct 14 10:50:00 2026] NETDEV WATCHDOG: enp2s0 (r8169): transmit queue 0 timed out");
    expect(r).toContain(
      [
        "- boot before this one: 2026-10-12T08:00:00.000Z to 2026-10-14T05:59:58.000Z, did NOT shut down properly (power cut, or it froze and was switched off)",
        "    kernel log, network card: 1 line",
        "      2026-10-14T07:40:00+02:00 AVADO kernel: NETDEV WATCHDOG: enp2s0 (r8169): transmit queue 0 timed out",
        "    its last kernel lines:",
        "      2026-10-14T07:40:00+02:00 AVADO kernel: NETDEV WATCHDOG: enp2s0 (r8169): transmit queue 0 timed out",
        "      2026-10-14T07:59:58+02:00 AVADO kernel: r8169 0000:02:00.0 enp2s0: Link is Down",
        "- crash dumps: 1",
        "    2026-10-13T10:00:00.000Z /sys/fs/pstore/dmesg-efi-176037840001001",
        "    Panic#1 Part1",
        "    <0>[ 9000.123456] Kernel panic - not syncing: Fatal exception in interrupt",
      ].join("\n")
    );
    const found = r.slice(r.indexOf("What we found"), r.indexOf("\nVersions"));
    expect(found).toContain('- [critical] Before the last restart the network card stopped working: "NETDEV WATCHDOG: enp2s0 (r8169): transmit queue 0 timed out"');
  });

  it("no earlier boot in the journal, no crash dumps, a proper shutdown", () => {
    expect(withHost({ previousBoot: null, crashDumps: null })).toContain("- boot before this one: not in the journal\n- crash dumps: none");
    const r = withHost({ previousBoot: { startedAt: null, endedAt: "2026-10-14T05:59:58.000Z", cleanShutdown: true, lastLines: [] }, crashDumps: null });
    expect(r).toContain("- boot before this one: ? to 2026-10-14T05:59:58.000Z, shut down properly\n    its last kernel lines: none\n- crash dumps: none");
  });
});

describe("buildReport: the 2 hours before the boot before this one stopped (Prometheus)", () => {
  const PREV = {
    startedAt: "2026-11-30T20:08:47.000Z",
    endedAt: "2026-11-30T20:33:44.000Z",
    cleanShutdown: false,
    oom: [],
    hardware: [],
    network: [],
    nic: [],
    crash: [],
    lastLines: [],
  };
  const report = (beforeStop, previousBoot = PREV) => {
    const input = JSON.parse(JSON.stringify(ticket0928));
    Object.assign(input.diagnostics.host, { previousBoot, crashDumps: null });
    return buildReport({ ...input, now: ticket0928.now, ready: true, beforeStop });
  };
  const row = (t, v = {}) => ({
    t,
    load: 1.7,
    cpuBusy: 11.4,
    diskWait: 0.42,
    blocked: 0,
    diskBusy: 12.2,
    memFree: 57.3,
    swapUsed: 9.68e8,
    hottest: 66,
    netIn: 1234567,
    netOut: 812345,
    ...v,
  });
  const empty = t => row(t, { load: null, cpuBusy: null, diskWait: null, blocked: null, diskBusy: null, memFree: null, swapUsed: null, hottest: null, netIn: null, netOut: null });

  it("one row every 5 minutes, a gap folded into one line, and when Prometheus last heard from the box", () => {
    const r = report({
      status: "ok",
      data: {
        lastSeen: "2026-11-30T20:34:30.000Z",
        rows: [
          row("2026-11-30T19:14:30.000Z"),
          empty("2026-11-30T19:19:30.000Z"),
          empty("2026-11-30T19:24:30.000Z"),
          row("2026-11-30T20:29:30.000Z", { diskWait: 45.04, blocked: 12, netIn: 0 }),
          row("2026-11-30T20:34:30.000Z", { load: null, netIn: null }),
        ],
      },
    });
    expect(r).toContain(
      [
        "    its last kernel lines: none",
        "    the 2 hours before it stopped, from Prometheus (19:14 to 20:34 UTC, each row the 5 minutes before it):",
        "      time    load  CPU %  disk wait %  blocked  disk busy %  mem free %  swap GB  hottest °C  net in KB/s  net out KB/s",
        "      19:14   1.70     11          0.4        0           12          57      1.0          66         1235           812",
        "      19:19 to 19:24: no data (the box was off, or Prometheus was not running)",
        "      20:29   1.70     11         45.0       12           12          57      1.0          66            0           812",
        "      20:34      -     11          0.4        0           12          57      1.0          66            -           812",
        "    Prometheus last heard from the box at 2026-11-30T20:34:30.000Z",
        "- crash dumps: none",
      ].join("\n")
    );
  });

  it("says why there is nothing: still collecting, Prometheus not running, no answer, no record", () => {
    expect(report({ status: "loading" })).toContain("    the 2 hours before it stopped: still collecting from Prometheus\n");
    expect(report({ status: "not-running" })).toContain("    the 2 hours before it stopped: not recorded (the Prometheus app is not installed or not running)\n");
    expect(report({ status: "error", error: "timed out" })).toContain("    the 2 hours before it stopped: Prometheus did not answer (timed out)\n");
    expect(report({ status: "ok", data: null })).toContain("    the 2 hours before it stopped: Prometheus has no record of it (is the Node Exporter app installed?)\n");
    expect(report({ status: "ok", data: { lastSeen: null, rows: [empty("2026-11-30T20:33:44.000Z")] } })).toContain(
      "Prometheus has no record of it"
    );
  });

  it("nothing after a proper shutdown, or when the caller didn't ask", () => {
    expect(report({ status: "loading" }, { ...PREV, cleanShutdown: true })).not.toContain("the 2 hours before it stopped");
    expect(report(null)).not.toContain("the 2 hours before it stopped");
  });
});

describe("buildReport: NVMe drives and the disk layout (DAPPMANAGER 10.0.64)", () => {
  const withHost = host => {
    const input = JSON.parse(JSON.stringify(ticket0928));
    Object.assign(input.diagnostics.host, host);
    return buildReport({ ...input, now: ticket0928.now, ready: true });
  };
  const SMART = {
    passed: true,
    criticalWarning: 0,
    temperature: 47,
    availableSpare: 100,
    spareThreshold: 10,
    percentUsed: 3,
    mediaErrors: 0,
    errorLogEntries: 12,
    unsafeShutdowns: 45,
    powerOnHours: 7311,
    writtenTB: 120.1,
    warningTempMinutes: 0,
    criticalTempMinutes: 0,
  };

  it("each drive's health record, and a volume that spans both drives", () => {
    const r = withHost({
      nvme: {
        apstMaxLatencyUs: 100000,
        drives: [
          { name: "nvme0", model: "Samsung SSD 990 PRO 2TB", firmware: "4B2QJXD7", state: "live", capacityBytes: 2000398934016, smart: SMART, smartError: null },
          { name: "nvme1", model: "WD_BLACK SN850X 2000GB", firmware: "620311WD", state: "live", capacityBytes: null, smart: null, smartError: "smartctl is not installed" },
        ],
      },
      lvm: [
        { lv: "root", vg: "rootvg", segtype: "linear", devices: ["/dev/nvme0n1p3", "/dev/nvme1n1"] },
        { lv: "swap_1", vg: "rootvg", segtype: "linear", devices: ["/dev/nvme0n1p3"] },
      ],
    });
    expect(r).toContain(
      [
        "- NVMe drives: 2, power saving (APST) on, up to 100000 µs",
        "    nvme0 Samsung SSD 990 PRO 2TB, 2.0 TB, firmware 4B2QJXD7, live",
        "      health PASSED, critical warning 0x00, wear 3%, spare 100% (threshold 10%), media errors 0, error log entries 12",
        "      unsafe shutdowns 45, 7311 hours on, 120.1 TB written, 47 °C now, 0 min above its warning temperature, 0 min above critical",
        "    nvme1 WD_BLACK SN850X 2000GB, firmware 620311WD, live",
        "      health not read (smartctl is not installed)",
        "- disk layout (LVM):",
        "    rootvg/root linear on /dev/nvme0n1p3, /dev/nvme1n1 (spans 2 drives: if either fails, the box stops)",
        "    rootvg/swap_1 linear on /dev/nvme0n1p3",
      ].join("\n")
    );
  });

  it("the clock: how far off it was when the box started (DAPPMANAGER 10.0.65)", () => {
    expect(withHost({ clock: { offsetAtBootSeconds: 3120, rtcLocal: true, synced: true } })).toContain(
      "- clock: 52 min fast when the box started, hardware clock in local time, network time synced\n"
    );
    expect(withHost({ clock: { offsetAtBootSeconds: 0, rtcLocal: false, synced: true, timeDaemon: "chronyd" } })).toContain(
      "- clock: right when the box started, hardware clock in UTC, network time synced, time kept by chronyd\n"
    );
    expect(withHost({ clock: { offsetAtBootSeconds: 0, rtcLocal: false, synced: null, timeDaemon: null } })).toContain(", no time program found\n");
    expect(withHost({ clock: { offsetAtBootSeconds: -90, rtcLocal: false, synced: null } })).toContain(
      "- clock: 1 min slow when the box started, hardware clock in UTC, network time not synced (or not known)\n"
    );
    expect(withHost({ clock: { offsetAtBootSeconds: 0, rtcLocal: null, synced: true } })).toContain(
      "- clock: right when the box started, hardware clock mode not known, network time synced\n"
    );
    expect(withHost({ clock: { offsetAtBootSeconds: null, rtcLocal: true, synced: true } })).toContain("- clock: not known how far off it was when the box started,");
    expect(withHost({ clock: null })).toContain("- clock: not read\n");
    expect(buildReport({ ...ticket0928, ready: true })).not.toContain("- clock:");
  });

  it("no NVMe drive, no LVM, APST off; an older DAPPMANAGER prints nothing", () => {
    expect(withHost({ nvme: null, lvm: null })).toContain("- NVMe drives: none found\n- disk layout: no LVM volumes");
    expect(withHost({ nvme: { apstMaxLatencyUs: 0, drives: [{ name: "nvme0", state: "live", smart: { ...SMART, criticalWarning: 12, passed: false }, smartError: null }] } })).toContain(
      "- NVMe drives: 1, power saving (APST) off\n    nvme0 live\n      health FAILED, critical warning 0x0c,"
    );
    const old = buildReport({ ...ticket0928, ready: true });
    expect(old).not.toContain("NVMe drives");
    expect(old).not.toContain("disk layout");
  });
});

describe("buildReport without diagnostics", () => {
  it("an older DAPPMANAGER: one line under Box", () => {
    const r = buildReport({
      ...ticket0928,
      packages: ticket0928.packages.map(p => (p.name === "dappmanager.dnp.dappnode.eth" ? { ...p, version: "10.0.52" } : p)),
      versions: { ...ticket0928.versions, dappmanager: "10.0.52" },
      diagnostics: null,
    });
    expect(r).toContain("- Box details need DAPPMANAGER 10.0.53 or newer");
    expect(r).toContain("What we found\n- box details not collected (see Box)");
    expect(r).not.toContain("\nNetwork\n");
    expect(r).toContain("- Teku Consensus Client (teku.avado.dnp.dappnode.eth) 0.0.77 running, disk 1.0 GB");
  });

  it("the call failed: the report is still built and says why", () => {
    const r = buildReport({ ...ticket0928, diagnostics: null, diagnosticsError: "timed out after 30 s" });
    expect(r).toContain("- Box details: could not be collected: timed out after 30 s");
    expect(r).toContain("\nRecent activity\n");
  });

  it("while it is collected", () => {
    expect(buildReport({ ...ticket0928, diagnostics: null, diagnosticsLoading: true })).toContain("- Box details: still collecting");
  });
});

describe("buildReport snapshots", () => {
  it("ticket-0928 with diagnostics", () => {
    expect(buildReport({ ...ticket0928, ready: true })).toMatchSnapshot();
  });
  it("ticket-0928 without diagnostics (older DAPPMANAGER)", () => {
    const packages = ticket0928.packages.map(p => (p.name === "dappmanager.dnp.dappnode.eth" ? { ...p, version: "10.0.52" } : p));
    const versions = { ...ticket0928.versions, dappmanager: "10.0.52" };
    expect(buildReport({ ...ticket0928, packages, versions, diagnostics: null, ready: true })).toMatchSnapshot();
  });
});

describe("buildReport, client lines", () => {
  const withClients = (clients, containers = []) => {
    const d = JSON.parse(JSON.stringify(healthy.diagnostics));
    d.clients.push(...clients);
    d.containers.push(...containers);
    return buildReport({ ...healthy, diagnostics: d });
  };
  const PRYSM_VC = "eth2validator.avado.dnp.dappnode.eth";

  it("Prysm's validator: its key manager answering or not, its keys and its settings", () => {
    const r = withClients(
      [{ id: PRYSM_VC, role: "validator", client: "prysm", network: "mainnet", api: { reachable: true }, validators: { count: 2 } }],
      [{ id: PRYSM_VC, state: "running", processes: [], log: null, settings: { mev_boost: true, fee_recipient: "0x4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f70" } }]
    );
    expect(r).toContain("- eth2validator: validator (prysm, mainnet), key manager answering\n    validator keys: 2");
    expect(r).toContain("    fee recipient (fee_recipient): 0x4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f70");
    const down = withClients([{ id: PRYSM_VC, role: "validator", client: "prysm", network: "mainnet", api: { reachable: false, error: "timeout" }, validators: null }]);
    expect(down).toContain("- eth2validator: validator (prysm, mainnet), key manager not answering (timeout)");
    expect(down).toContain("- [critical] eth2validator's key manager does not answer (timeout)");
  });

  it("a client without settings, and an app without a client entry, still print", () => {
    const r = withClients([], [{ id: "ethchain-geth.public.dappnode.eth", version: "0.1.0", state: "running", status: "Up 2 hours", restartCount: 0, exitCode: 0, processes: [{ name: "geth", state: "RUNNING", description: "pid 7, uptime 2:00:01" }], log: { lines: ["INFO Imported new chain segment"], errors: [], errorCount: 0 }, settings: null }]);
    expect(r).toContain("- Nethermind Execution Client: execution (nethermind, mainnet), Nethermind/v1.33.1, synced");
    expect(r).toContain("- ethchain-geth (ethchain-geth.public.dappnode.eth) 0.1.0 running, Up 2 hours, restarts 0, exit 0");
    expect(r).toContain("    geth RUNNING pid 7, uptime 2:00:01");
    expect(r).toContain("- ethchain-geth (ethchain-geth.public.dappnode.eth): 0 error lines in the last 500");
  });

  it("an HTTP answer of any status is internet", () => {
    const d = JSON.parse(JSON.stringify(healthy.diagnostics));
    d.network.internet["https://bo.ava.do/"] = { ok: true, status: 404, ms: 90 };
    const r = buildReport({ ...healthy, diagnostics: d });
    expect(r).toContain("- internet https://bo.ava.do/: ok (404, 90 ms)");
    expect(r).toContain("What we found\n- nothing beyond the health findings");
  });
});

describe("buildReport on the light variant", () => {
  it("containers with programs [] and log null, no host, network or clients: no crash, no process line", () => {
    const d = JSON.parse(JSON.stringify(ticket0928.diagnostics));
    for (const c of d.containers) Object.assign(c, { processes: [], log: null, settings: null });
    Object.assign(d, { host: null, network: null, clients: null });
    const r = buildReport({ ...ticket0928, diagnostics: d });
    expect(r).toContain("What we found\n- nothing beyond the health findings");
    expect(r).toContain("- no app reports the programs inside it");
    expect(r).toContain("- host details not collected");
    expect(r).toContain("Clients\n- none found");
    expect(r).toContain("Logs\n- not collected");
  });
});

describe("buildReport gate", () => {
  it("a test build: the package list says 10.0.52, the DAPPMANAGER itself 10.0.53 — still collected, no 'need' line", () => {
    const packages = ticket0928.packages.map(p => (p.name === "dappmanager.dnp.dappnode.eth" ? { ...p, version: "10.0.52" } : p));
    const r = buildReport({ ...ticket0928, packages, diagnostics: null, diagnosticsLoading: true });
    expect(r).not.toContain("need DAPPMANAGER");
    expect(r).toContain("- Box details: still collecting");
  });
});

