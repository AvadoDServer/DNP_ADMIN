import { appTitle } from "./rules/apps";
import { appDiskUse, formatDockerSize } from "./rules/storage";
import { canGetDiagnostics, DIAGNOSTICS_SINCE } from "./clients";
import { deriveProblems, formatDuration, scrub, titleOf } from "./diagnostics";

// The whole report stays under this; log lines go first (oldest first).
export const REPORT_MAX_CHARS = 200000;
// One log line longer than this is cut (a stack trace on one line).
const LOG_LINE_MAX = 2000;
const LOG_LINES_SHOWN = 20;
const CORE_LOGS = new Set(["ipfs.dnp.dappnode.eth", "dappmanager.dnp.dappnode.eth"]);
// Client settings worth reading, in this order (only the ones that exist are printed).
const SETTING_LABELS = [
  ["execution_engine", "execution client"],
  ["ee_endpoint", "execution endpoint"],
  ["initial_state", "checkpoint URL"],
  ["checkpoint_sync_url", "checkpoint URL"],
  ["validators_proposer_default_fee_recipient", "fee recipient"],
  ["fee_recipient", "fee recipient"],
  ["suggested_fee_recipient", "fee recipient"],
  ["mev_boost", "MEV-Boost"],
];

const gb = mb =>
  typeof mb !== "number" || !Number.isFinite(mb) ? "?" : mb < 1024 ? `${Math.round(mb)} MB` : `${(mb / 1024).toFixed(1)} GB`;
const or = (v, fallback = "?") => (v === null || v === undefined || v === "" ? fallback : v);
const logLine = l => {
  const s = scrub(l);
  return s.length > LOG_LINE_MAX ? `${s.slice(0, LOG_LINE_MAX)}… (line cut)` : s;
};

function findingLines(f) {
  const lines = [`- [${f.severity}] ${f.title}`];
  if (f.why) lines.push(`    Why: ${f.why}`);
  const first = (Array.isArray(f.steps) && f.steps[0]) || (f.fix && f.fix.label);
  if (first) lines.push(`    Fix: ${first}`);
  return lines;
}

function boxLines(d, beforeStop) {
  const lines = [];
  const h = d.host;
  if (!h) {
    lines.push("- host details not collected");
  } else {
    lines.push(`- up ${formatDuration(h.uptimeSeconds)}, booted at ${or(h.bootedAt)}`);
    const load = Array.isArray(h.loadavg) ? h.loadavg.join(" ") : "?";
    lines.push(`- load ${load} on ${or(h.cores)} cores`);
    const used = typeof h.memTotalMB === "number" && typeof h.memAvailableMB === "number" ? h.memTotalMB - h.memAvailableMB : null;
    lines.push(`- memory ${gb(used)} used of ${gb(h.memTotalMB)}, swap ${gb(h.swapUsedMB)} used of ${gb(h.swapTotalMB)}`);
    const disk = h.rootDisk || {};
    lines.push(`- system disk ${or(disk.usedGB)} GB used of ${or(disk.totalGB)} GB (${or(disk.availableGB)} GB free)`);
    lines.push(`- ${or(h.os, "unknown OS")}, kernel ${or(h.kernel)}`);
    const temps = (h.temperatures || []).filter(Boolean).map(t => `${t.name} ${t.celsius} °C`);
    lines.push(`- temperatures: ${temps.length ? temps.join(", ") : "none reported"}`);
    const dmesg = h.dmesg || {};
    for (const [key, label] of [["oom", "out of memory"], ["hardware", "hardware"], ["network", "network"]]) {
      const found = Array.isArray(dmesg[key]) ? dmesg[key] : [];
      lines.push(`- kernel log, ${label}: ${found.length ? `${found.length} line${found.length === 1 ? "" : "s"}` : "nothing"}`);
      for (const l of found) lines.push(`    ${logLine(l)}`);
    }
    const nic = Array.isArray(dmesg.nic) ? dmesg.nic : [];
    if (nic.length) {
      lines.push(`- kernel log, network card: ${nic.length} line${nic.length === 1 ? "" : "s"}`);
      for (const l of nic) lines.push(`    ${logLine(l)}`);
    }
    // DAPPMANAGER 10.0.63 and newer: null when there is nothing to say
    if (h.previousBoot !== undefined) lines.push(...previousBootLines(h.previousBoot, beforeStop));
    if (h.crashDumps !== undefined) lines.push(...crashDumpLines(h.crashDumps));
    // DAPPMANAGER 10.0.64 and newer
    if (h.nvme !== undefined) lines.push(...nvmeLines(h.nvme));
    if (h.lvm !== undefined) lines.push(...lvmLines(h.lvm));
    // DAPPMANAGER 10.0.65 and newer
    if (h.clock !== undefined) lines.push(clockLine(h.clock));
  }
  if (Array.isArray(d.errors) && d.errors.length) lines.push(`- could not read: ${d.errors.map(scrub).join("; ")}`);
  lines.push(`- collected at ${or(d.collectedAt)} in ${or(d.durationMs)} ms`);
  return lines;
}

const PREVIOUS_BOOT_KINDS = [
  ["crash", "crash or freeze"],
  ["nic", "network card"],
  ["hardware", "hardware"],
  ["oom", "out of memory"],
  ["network", "network"],
];

function previousBootLines(p, beforeStop) {
  if (!p) return ["- boot before this one: not in the journal"];
  const how =
    p.cleanShutdown === true
      ? "shut down properly"
      : p.cleanShutdown === false
        ? "did NOT shut down properly (power cut, or it froze and was switched off)"
        : "not known how it ended";
  const lines = [`- boot before this one: ${or(p.startedAt)} to ${or(p.endedAt)}, ${how}`];
  for (const [key, label] of PREVIOUS_BOOT_KINDS) {
    const found = Array.isArray(p[key]) ? p[key] : [];
    if (!found.length) continue;
    lines.push(`    kernel log, ${label}: ${found.length} line${found.length === 1 ? "" : "s"}`);
    for (const l of found) lines.push(`      ${logLine(l)}`);
  }
  const last = Array.isArray(p.lastLines) ? p.lastLines : [];
  lines.push(last.length ? "    its last kernel lines:" : "    its last kernel lines: none");
  for (const l of last) lines.push(`      ${logLine(l)}`);
  if (p.cleanShutdown !== true && beforeStop) lines.push(...beforeStopLines(beforeStop));
  return lines;
}

const BEFORE_STOP = "    the 2 hours before it stopped";
const fixed = (v, digits) => (v === null || v === undefined ? "-" : v.toFixed(digits));
// [header, value of a row]; a column is as wide as its header
const BEFORE_STOP_COLUMNS = [
  ["load", r => fixed(r.load, 2)],
  ["CPU %", r => fixed(r.cpuBusy, 0)],
  ["disk wait %", r => fixed(r.diskWait, 1)],
  ["blocked", r => fixed(r.blocked, 0)],
  ["disk busy %", r => fixed(r.diskBusy, 0)],
  ["mem free %", r => fixed(r.memFree, 0)],
  ["swap GB", r => (r.swapUsed === null || r.swapUsed === undefined ? "-" : (r.swapUsed / 1e9).toFixed(1))],
  ["hottest °C", r => fixed(r.hottest, 0)],
  ["net in KB/s", r => (r.netIn === null || r.netIn === undefined ? "-" : (r.netIn / 1e3).toFixed(0))],
  ["net out KB/s", r => (r.netOut === null || r.netOut === undefined ? "-" : (r.netOut / 1e3).toFixed(0))],
];
const beforeStopRow = (time, cells) =>
  `      ${time.padEnd(5)}  ${cells.map((c, i) => c.padStart(Math.max(BEFORE_STOP_COLUMNS[i][0].length, 5))).join("  ")}`;
const hhmm = iso => String(iso).slice(11, 16);

/**
 * What Prometheus recorded before the box stopped (see fetchBeforeStop in
 * health/prometheus.js): { status: "loading"|"ok"|"error"|"not-running",
 * data, error }. Rows without any value (the box was off, or Prometheus
 * wasn't running) are folded into one line per gap.
 */
function beforeStopLines(bs) {
  if (bs.status === "loading") return [`${BEFORE_STOP}: still collecting from Prometheus`];
  if (bs.status === "not-running") return [`${BEFORE_STOP}: not recorded (the Prometheus app is not installed or not running)`];
  if (bs.status === "error") return [`${BEFORE_STOP}: Prometheus did not answer (${scrub(bs.error || "unknown error")})`];
  const rows = (bs.data && Array.isArray(bs.data.rows) ? bs.data.rows : []).filter(Boolean);
  const hasData = r => BEFORE_STOP_COLUMNS.some(([, value]) => value(r) !== "-");
  if (!rows.some(hasData)) return [`${BEFORE_STOP}: Prometheus has no record of it (is the Node Exporter app installed?)`];
  const lines = [
    `${BEFORE_STOP}, from Prometheus (${hhmm(rows[0].t)} to ${hhmm(rows[rows.length - 1].t)} UTC, each row the 5 minutes before it):`,
    beforeStopRow("time", BEFORE_STOP_COLUMNS.map(([name]) => name)),
  ];
  let gap = null;
  const flush = () => {
    if (gap) lines.push(`      ${hhmm(gap[0].t)}${gap.length > 1 ? ` to ${hhmm(gap[gap.length - 1].t)}` : ""}: no data (the box was off, or Prometheus was not running)`);
    gap = null;
  };
  for (const r of rows) {
    if (!hasData(r)) {
      gap = gap ? [...gap, r] : [r];
      continue;
    }
    flush();
    lines.push(beforeStopRow(hhmm(r.t), BEFORE_STOP_COLUMNS.map(([, value]) => value(r))));
  }
  flush();
  const seen = bs.data.lastSeen;
  lines.push(seen ? `    Prometheus last heard from the box at ${seen}` : "    (Prometheus has no last record of the box; the rows end where its journal ends)");
  return lines;
}

function crashDumpLines(c) {
  const files = c && Array.isArray(c.files) ? c.files : [];
  if (!files.length) return ["- crash dumps: none"];
  const lines = [`- crash dumps: ${files.length >= 5 ? "the newest 5" : files.length}`];
  for (const f of files) lines.push(`    ${or(f && f.savedAt)} ${or(f && f.file)}`);
  for (const l of (c.lastLines || []).slice(0, 15)) lines.push(`    ${logLine(l)}`);
  return lines;
}

const tb = bytes => `${(bytes / 1e12).toFixed(1)} TB`;

function nvmeLines(n) {
  const drives = n && Array.isArray(n.drives) ? n.drives.filter(Boolean) : [];
  if (!drives.length) return ["- NVMe drives: none found"];
  const apst = n.apstMaxLatencyUs;
  const power = apst === 0 ? ", power saving (APST) off" : typeof apst === "number" ? `, power saving (APST) on, up to ${apst} µs` : "";
  const lines = [`- NVMe drives: ${drives.length}${power}`];
  for (const d of drives) {
    const about = [d.model, d.capacityBytes ? tb(d.capacityBytes) : null, d.firmware ? `firmware ${d.firmware}` : null, d.state].filter(Boolean);
    lines.push(`    ${d.name} ${about.join(", ")}`);
    const s = d.smart;
    if (!s) {
      lines.push(`      health not read (${scrub(d.smartError || "unknown")})`);
      continue;
    }
    const warn = typeof s.criticalWarning === "number" ? `0x${s.criticalWarning.toString(16).padStart(2, "0")}` : "?";
    lines.push(
      `      health ${s.passed === true ? "PASSED" : s.passed === false ? "FAILED" : "?"}, critical warning ${warn}, wear ${or(s.percentUsed)}%, ` +
        `spare ${or(s.availableSpare)}% (threshold ${or(s.spareThreshold)}%), media errors ${or(s.mediaErrors)}, error log entries ${or(s.errorLogEntries)}`
    );
    lines.push(
      `      unsafe shutdowns ${or(s.unsafeShutdowns)}, ${or(s.powerOnHours)} hours on, ${or(s.writtenTB)} TB written, ${or(s.temperature)} °C now, ` +
        `${or(s.warningTempMinutes)} min above its warning temperature, ${or(s.criticalTempMinutes)} min above critical`
    );
  }
  return lines;
}

// "/dev/nvme0n1p3" → "nvme0n1", "/dev/sda2" → "sda"
const driveOf = dev => {
  const m = String(dev).match(/^\/dev\/(nvme\d+n\d+|sd[a-z]+|vd[a-z]+|mmcblk\d+)/);
  return m ? m[1] : String(dev);
};

function lvmLines(volumes) {
  const list = Array.isArray(volumes) ? volumes.filter(Boolean) : [];
  if (!list.length) return ["- disk layout: no LVM volumes"];
  const lines = ["- disk layout (LVM):"];
  for (const v of list) {
    const devices = Array.isArray(v.devices) ? v.devices : [];
    const drives = new Set(devices.map(driveOf));
    const note = drives.size > 1 && v.segtype !== "raid1" && v.segtype !== "mirror" ? ` (spans ${drives.size} drives: if ${drives.size === 2 ? "either" : "any"} fails, the box stops)` : "";
    lines.push(`    ${v.vg}/${v.lv} ${or(v.segtype)} on ${devices.join(", ") || "?"}${note}`);
  }
  return lines;
}

function clockLine(c) {
  if (!c) return "- clock: not read";
  const off = c.offsetAtBootSeconds;
  const start =
    typeof off !== "number"
      ? "not known how far off it was when the box started"
      : off === 0
        ? "right when the box started"
        : `${formatDuration(Math.abs(off))} ${off > 0 ? "fast" : "slow"} when the box started`;
  const rtc = c.rtcLocal === true ? "hardware clock in local time" : c.rtcLocal === false ? "hardware clock in UTC" : "hardware clock mode not known";
  const keeper = c.timeDaemon ? `, time kept by ${c.timeDaemon}` : c.timeDaemon === null ? ", no time program found" : "";
  return `- clock: ${start}, ${rtc}, network time ${c.synced ? "synced" : "not synced (or not known)"}${keeper}`;
}

function networkLines(n) {
  if (!n) return ["- not collected"];
  const lines = [];
  for (const i of n.interfaces || []) {
    if (!i || i.name === "lo" || /^veth/.test(i.name)) continue;
    const ips = (i.ipv4 || []).join(", ");
    lines.push(`- ${i.name} ${i.type} ${i.up ? "up" : "down"} ${i.carrier ? "link" : "no link"}${ips ? ` ${ips}` : ""}`);
  }
  const r = n.defaultRoute;
  lines.push(r ? `- default route via ${r.interface} (gateway ${or(r.gateway)})` : "- no default route");
  const dns = Object.entries((n.dns && n.dns.resolves) || {}).map(
    ([name, v]) => `${name} ${v && v.ok ? `ok ${or(v.ms)} ms` : `failed (${scrub((v && v.error) || "no answer")})`}`
  );
  lines.push(`- DNS: ${dns.length ? dns.join(", ") : "not checked"}`);
  for (const [url, v] of Object.entries(n.internet || {}))
    lines.push(`- internet ${url}: ${v && v.ok ? `ok (${or(v.status)}, ${or(v.ms)} ms)` : `failed (${scrub((v && (v.error || v.status)) || "no answer")})`}`);
  const store = n.store || {};
  const ipfs = store.ipfs;
  if (ipfs) {
    const state = ipfs.restarting ? "restarting" : ipfs.running ? "running" : "not running";
    lines.push(
      `- IPFS ${state}, restarts ${or(ipfs.restartCount)} (${or(ipfs.restartsLastHour)} in the last hour), peers ${or(ipfs.peers)}, AVADO store nodes ${or(ipfs.storePeersConnected)} of ${or(ipfs.storePeersTotal)}`
    );
    for (const l of (ipfs.lastLogLines || []).slice(-5)) lines.push(`    ${logLine(l)}`);
  }
  const cat = store.catalogue;
  if (cat) lines.push(`- store catalogue: ${cat.ok ? `ok in ${or(cat.ms)} ms` : `failed after ${or(cat.ms)} ms (${scrub(cat.error || "no answer")})`}`);
  return lines;
}

function appLines(d, packages) {
  const lines = [];
  const byName = Object.fromEntries((packages || []).filter(Boolean).map(p => [p.name, p]));
  const seen = new Set();
  for (const c of d.containers || []) {
    if (!c) continue;
    seen.add(c.id);
    const p = byName[c.id];
    lines.push(
      `- ${titleOf(c.id, packages)} (${c.id}) ${or(c.version || (p && p.version))} ${or(c.state)}, ${or(c.status)}, restarts ${or(c.restartCount)}, exit ${or(c.exitCode)}` +
        `${c.oomKilled ? ", OOM-killed" : ""}${c.isCore ? " [system]" : ""}${p ? `, disk ${formatDockerSize(appDiskUse(p))}` : ""}`
    );
  }
  for (const p of packages || []) {
    if (p && !seen.has(p.name)) lines.push(`- ${appTitle(p)} (${p.name}) ${p.version || "?"} ${p.state || "?"}: no container found`);
  }
  return lines;
}

function processLines(d, packages) {
  const lines = [];
  for (const c of d.containers || []) {
    if (!c || !Array.isArray(c.processes) || !c.processes.length) continue;
    lines.push(`- ${titleOf(c.id, packages)}`);
    for (const p of c.processes) lines.push(`    ${p.name} ${p.state} ${scrub(p.description || "")}`.trimEnd());
  }
  return lines.length ? lines : ["- no app reports the programs inside it"];
}

function syncLine(c) {
  const api = c.api || {};
  // A validator client (Prysm's eth2validator) is read through its key manager only
  const what = c.role === "validator" ? "key manager" : "API";
  if (api.reachable === false) return `${what} not answering (${scrub(api.error || "no answer")})`;
  if (!api.reachable) return `${what} not checked`;
  if (c.role === "validator" && !api.version && !api.syncing && typeof api.peers !== "number") return "key manager answering";
  const parts = [api.version ? scrub(api.version) : "version unknown"];
  const s = api.syncing;
  if (s && "syncDistance" in s)
    parts.push(
      `${s.isSyncing ? "syncing" : "synced"}, head slot ${or(s.headSlot)}, ${or(s.syncDistance)} slots behind` +
        `${s.isOptimistic ? ", optimistic" : ""}${s.elOffline ? ", execution client offline" : ""}`
    );
  else if (s && "currentBlock" in s) parts.push(`${s.synced ? "synced" : "syncing"}, block ${or(s.currentBlock)} of ${or(s.highestBlock)}`);
  if (typeof api.peers === "number") parts.push(`${api.peers} peers`);
  return parts.join(", ");
}

function clientLines(d, packages) {
  const clients = Array.isArray(d.clients) ? d.clients.filter(Boolean) : [];
  if (!clients.length) return ["- none found"];
  const lines = [];
  for (const c of clients) {
    lines.push(`- ${titleOf(c.id, packages)}: ${c.role} (${or(c.client)}, ${or(c.network)}), ${syncLine(c)}`);
    if (c.validators && typeof c.validators.count === "number") lines.push(`    validator keys: ${c.validators.count}`);
    const container = (d.containers || []).find(x => x && x.id === c.id);
    const settings = (container && container.settings) || {};
    for (const [key, label] of SETTING_LABELS) {
      if (Object.prototype.hasOwnProperty.call(settings, key)) lines.push(`    ${label} (${key}): ${scrub(String(settings[key]))}`);
    }
  }
  return lines;
}

// One block per app whose logs support reads: every app, plus IPFS and the
// DAPPMANAGER among the system ones.
function logBlocks(d, packages) {
  return (d.containers || [])
    .filter(c => c && c.log && (!c.isCore || CORE_LOGS.has(c.id)))
    .map(c => ({
      title: `${titleOf(c.id, packages)} (${c.id})`,
      errorCount: c.log.errorCount,
      errors: (c.log.errors || []).map(logLine),
      lines: (c.log.lines || []).slice(-LOG_LINES_SHOWN).map(logLine),
      left: 0,
    }));
}

function renderLogs(blocks) {
  if (!blocks.length) return ["- not collected"];
  const lines = [];
  for (const b of blocks) {
    lines.push(`- ${b.title}: ${or(b.errorCount, 0)} error lines in the last 500`);
    if (b.errors.length) lines.push("    last errors:", ...b.errors.map(l => `      ${l}`));
    if (b.lines.length || b.left) lines.push(`    last lines${b.left ? ` (${b.left} older left out)` : ""}:`, ...b.lines.map(l => `      ${l}`));
  }
  return lines;
}

/**
 * Plain-text support report. Never holds env values or the public IP; log
 * lines, programs and client settings come scrubbed by the DAPPMANAGER and
 * are scrubbed here again (health/diagnostics.js scrub).
 *
 * `ready = false` (health/HealthProvider hasn't finished its first check
 * yet) reports "still checking" instead of the healthy-looking `verdict`
 * computed over an empty findings list — that would otherwise read as a
 * false "All good".
 *
 * `diagnostics`: DAPPMANAGER getDiagnostics (10.0.53), null while it is
 * collected, when it failed (`diagnosticsError`) or on an older core.
 */
export function buildReport({
  verdict,
  findings,
  packages,
  stats,
  params,
  chainData,
  userActionLogs,
  versions,
  now,
  ready = true,
  diagnostics = null,
  diagnosticsError = null,
  diagnosticsLoading = false,
  beforeStop = null,
}) {
  const d = diagnostics && typeof diagnostics === "object" ? diagnostics : null;
  const head = [];
  head.push("AVADO diagnostics report", `Created ${now.toISOString()}`, "");
  head.push(`Health: ${ready ? verdict.label : "still checking"}`);
  for (const f of findings) head.push(...findingLines(f));
  if (!findings.length) head.push(ready ? "- no findings" : "- still checking, no findings yet");

  head.push("", "What we found");
  if (d) {
    const problems = deriveProblems(d, packages, userActionLogs, now);
    for (const p of problems) head.push(`- [${p.severity}] ${p.text}`);
    if (!problems.length) head.push("- nothing beyond the health findings");
  } else {
    head.push("- box details not collected (see Box)");
  }

  head.push("", "Versions");
  for (const [k, v] of Object.entries(versions || {})) head.push(`- ${k} ${v || "?"}`);
  head.push("", "Box");
  // The core sends `internalip` (DAPPMANAGER getParams); `internalIp` is the old spelling.
  head.push(`- node id ${params.nodeid || "?"}`, `- internal IP ${params.internalip || params.internalIp || "?"}`);
  head.push(`- CPU ${stats.cpu || "?"}, memory ${stats.memory || "?"}, disk ${stats.disk || "?"} of ${stats.diskTotal || "?"}`);
  if (d) head.push(...boxLines(d, beforeStop));
  else if (!canGetDiagnostics(packages, versions && versions.dappmanager)) head.push(`- Box details need DAPPMANAGER ${DIAGNOSTICS_SINCE} or newer`);
  else if (diagnosticsError) head.push(`- Box details: could not be collected: ${scrub(diagnosticsError)}`);
  else if (diagnosticsLoading) head.push("- Box details: still collecting");
  else head.push("- Box details: not collected");

  if (d) head.push("", "Network", ...networkLines(d.network));
  head.push("", "Apps");
  if (d) head.push(...appLines(d, packages));
  else
    for (const p of packages || [])
      head.push(`- ${appTitle(p)} (${p.name}) ${p.version || "?"} ${p.state || "?"}${p.isCore ? " [system]" : ""}, disk ${formatDockerSize(appDiskUse(p))}`);
  if (d) head.push("", "Processes", ...processLines(d, packages), "", "Clients", ...clientLines(d, packages));
  head.push("", "Chains");
  for (const c of chainData || []) head.push(`- ${c.name}: ${c.syncing ? c.message || "syncing" : "synced"}`);

  const tail = ["", "Recent activity"];
  for (const l of (userActionLogs || []).slice(0, 20))
    tail.push(`- ${l.timestamp} ${l.level} ${String(l.event || "").split(".")[0]}: ${String(l.message || "").slice(0, 160)}`);

  const blocks = d ? logBlocks(d, packages) : null;
  const render = () => [...head, ...(blocks ? ["", "Logs", ...renderLogs(blocks)] : []), ...tail].join("\n");
  let text = render();
  if (text.length > REPORT_MAX_CHARS && blocks) {
    // Trim log lines first: the oldest line of the app with the most lines left
    let over = text.length - REPORT_MAX_CHARS + 200;
    while (over > 0) {
      const b = blocks.reduce((a, x) => (x.lines.length > a.lines.length ? x : a), blocks[0]);
      if (b.lines.length) {
        over -= b.lines.shift().length + 7;
        b.left++;
        continue;
      }
      const e = blocks.find(x => x.errors.length);
      if (!e) break;
      over -= e.errors.shift().length + 7;
    }
    text = render();
  }
  if (text.length > REPORT_MAX_CHARS) text = `${text.slice(0, REPORT_MAX_CHARS - 60)}\n… report cut at ${REPORT_MAX_CHARS} characters`;
  return text;
}

const ATTACH_LINE = "Please attach the diagnostics report you downloaded (Help → Download report).";

export function mailtoReport(report, verdict, findings, ready = true) {
  const healthLabel = ready ? verdict.label : "still checking";
  const subject = `AVADO support: ${healthLabel}`;

  const buildUrl = shownFindings => {
    const body = [
      "Hi AVADO support,",
      "",
      "(Describe what you were doing and what went wrong.)",
      "",
      `Health: ${healthLabel}`,
      ...shownFindings.map(f => `- [${f.severity}] ${f.title}`),
      "",
      ATTACH_LINE,
    ].join("\n");
    return `mailto:ziga@ava.do?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  let shown = findings.slice(0, 8);
  let url = buildUrl(shown);
  // Trim findings lines first (the least-severe of the ones shown, from the
  // end) rather than blindly truncating the body text, so the "Please
  // attach…" line — the actual point of this email — never gets cut off.
  while (url.length > 1800 && shown.length > 0) {
    shown = shown.slice(0, -1);
    url = buildUrl(shown);
  }
  return url;
}
