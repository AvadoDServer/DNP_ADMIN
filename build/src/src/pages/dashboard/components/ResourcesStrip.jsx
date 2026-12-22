import React from "react";
import { Link } from "react-router-dom";
import { parsePercent } from "health/rules/storage";
import { cn } from "components/ui/cn";
import { formatCelsius, HOT_HINT } from "../temperatures";

// Spec §6.0 ranges (design doc, 2026-09-23): each reading has its own
// warn/critical thresholds — a processor sustaining 85% is normal, but the
// same 85% on memory is already the warning band.
const RANGES = {
  processor: { warn: 80, crit: 95 },
  memory: { warn: 85, crit: 95 },
  disk: { warn: 80, crit: 90 },
};

const BAR_TONE = {
  ok: "bg-success",
  warn: "bg-warning",
  crit: "bg-danger",
};

function toneFor(kind, pct) {
  if (pct === null) return "ok";
  const { warn, crit } = RANGES[kind];
  if (pct >= crit) return "crit";
  if (pct >= warn) return "warn";
  return "ok";
}

const TEXT_TONE = { ok: "text-fg", warn: "text-warning-text", crit: "text-danger-text" };

/** Label and percentage over a thin bar, with a line below when there is more to say. */
function Gauge({ kind, label, pct, children }) {
  const tone = toneFor(kind, pct);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-fg-muted">{label}</span>
        {/* Missing values show "—", never 0: a 0% reading and "not reported" must never look the same. */}
        <span className={cn("font-medium tabular-nums", TEXT_TONE[tone])}>{pct === null ? "—" : `${Math.round(pct)}%`}</span>
      </div>
      <span className="block h-1.5 overflow-hidden rounded-full bg-border">
        <span className={cn("block h-1.5 rounded-full", BAR_TONE[tone])} style={{ width: `${Math.min(Math.max(pct ?? 0, 0), 100)}%` }} />
      </span>
      {children}
    </div>
  );
}

/** "0.64 TB free of 1.50 TB" from getStats' "0.86 TB" / "1.50 TB"; null when either is missing. */
export function freeSpace({ diskTotal, diskUsed } = {}) {
  const read = v => String(v || "").match(/^(\d+(?:\.\d+)?) ?TB$/);
  const [total, used] = [read(diskTotal), read(diskUsed)];
  if (!total || !used || !(Number(total[1]) > 0)) return null;
  return `${Math.max(0, total[1] - used[1]).toFixed(2)} TB free of ${total[1]} TB`;
}

/**
 * Temperatures (pickTemperatures rows). Nothing at all when there are none
 * (an older DAPPMANAGER, or a box without sensors).
 */
function Temperatures({ rows }) {
  if (!rows || !rows.length) return null;
  const hot = rows.some(r => r.tone !== "ok");
  return (
    <div role="group" aria-label="Temperature" className="flex flex-col gap-1.5 border-t border-border pt-4 text-sm">
      <span className="font-semibold text-fg">Temperature</span>
      {rows.map(r => (
        <div key={r.id} className="flex items-baseline justify-between gap-3">
          <span className="text-fg-muted">{r.label}</span>
          <span className={cn("font-medium tabular-nums", TEXT_TONE[r.tone])}>{formatCelsius(r.celsius)}</span>
        </div>
      ))}
      {hot && <p className="mb-0 mt-1 text-[0.8125rem] text-warning-text">{HOT_HINT}</p>}
    </div>
  );
}

/** The box itself: processor, memory, disk space, and temperatures when known. */
export default function ResourcesStrip({ stats = {}, temperatures = null }) {
  const free = freeSpace(stats);
  return (
    <section aria-label="Box readings" className="flex min-w-0 flex-col gap-4">
      <Gauge kind="processor" label="Processor" pct={parsePercent(stats.cpu)} />
      <Gauge kind="memory" label="Memory" pct={parsePercent(stats.memory)} />
      <Gauge kind="disk" label="Disk" pct={parsePercent(stats.disk)}>
        <Link to="/system/storage" className="self-start text-[0.8125rem] text-fg-muted hover:text-fg hover:underline">{free || "See what uses it"}</Link>
      </Gauge>
      <Temperatures rows={temperatures} />
    </section>
  );
}
