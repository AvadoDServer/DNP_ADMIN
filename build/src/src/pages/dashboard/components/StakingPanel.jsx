import React from "react";
import { Link } from "react-router-dom";
import { FiAlertTriangle, FiCheckCircle, FiClock } from "react-icons/fi";
import Card from "components/ui/Card";
import AppAvatar from "components/ui/AppAvatar";
import { StatusDot } from "components/ui/StatusPill";
import { cn } from "components/ui/cn";
import AppLink from "components/apps/AppLink";
import { useMode } from "settings/ModeProvider";

const TEXT_TONE = { success: "text-fg-muted", neutral: "text-fg-muted", warning: "text-warning-text", danger: "text-danger-text" };

const MISSING = {
  execution: { tone: "danger", text: "None installed", action: "Install one", to: "/installer?category=ethstaking" },
  consensus: { tone: "warning", text: "None installed", action: "Install one", to: "/installer?category=ethstaking" },
};

const ROW = "grid min-h-[52px] grid-cols-[12px_minmax(min-content,1fr)_auto] items-center gap-x-4 rounded-control px-3 py-2 sm:grid-cols-[12px_128px_minmax(0,1fr)_auto]";

/**
 * The line down the left side joins the parts a validator depends on, one to
 * the next. It is solid where both ends work and broken where they don't.
 */
function Spine({ tone, missing, above, below }) {
  const line = joined => cn("absolute left-1/2 w-0 -translate-x-1/2 border-l-2", joined ? "border-solid border-success/50" : "border-dashed border-border-strong");
  return (
    <span aria-hidden="true" className="relative flex h-full items-center justify-center self-stretch">
      {above !== undefined && <span className={cn(line(above), "-top-2 bottom-[calc(50%+9px)]")} />}
      {missing ? <span className={cn("h-3 w-3 rounded-full border-2 border-dashed", { danger: "border-danger", warning: "border-warning" }[missing.tone] || "border-border-strong")} /> : <StatusDot tone={tone} />}
      {below !== undefined && <span className={cn(line(below), "-bottom-2 top-[calc(50%+9px)]")} />}
    </span>
  );
}

function PartRow({ role, showRole, row, missing, above, below }) {
  const roleCell = <span className={cn("text-sm text-fg-muted", !showRole && "invisible hidden sm:block")}>{role}</span>;
  if (!row) {
    return (
      <li className={ROW} data-testid="staking-row">
        <Spine missing={missing} above={above} below={below} />
        {/* On a phone the role sits above the name, from sm in its own column */}
        <div className="flex min-w-0 flex-col sm:contents">
          {roleCell}
          <span className={cn("font-medium", TEXT_TONE[missing.tone])}>{missing.text}</span>
        </div>
        <Link to={missing.to} className="text-sm font-semibold text-accent hover:underline">{missing.action}</Link>
      </li>
    );
  }
  const keysOnly = !row.state;
  return (
    <li data-testid="staking-row">
      <AppLink pkg={row.pkg} className={cn(ROW, "text-fg no-underline transition-colors hover:bg-surface-hover hover:text-fg focus:outline-none focus-visible:shadow-focus")}>
        <Spine tone={row.tone} above={above} below={below} />
        <div className="flex min-w-0 flex-col sm:contents">
          {roleCell}
          <span className="flex min-w-0 items-center gap-3">
            {!keysOnly && <AppAvatar pkg={row.pkg} size={28} className="hidden sm:flex" />}
            <span className="min-w-0 break-words font-medium">{row.name}</span>
          </span>
        </div>
        {!keysOnly && (
          <span className="flex flex-col text-right text-sm sm:flex-row sm:gap-4">
            {row.peers && <span className="order-last text-fg-subtle sm:order-first">{row.peers}</span>}
            <span className={cn("max-w-[11rem] sm:max-w-none", TEXT_TONE[row.tone])}>{row.text}</span>
          </span>
        )}
      </AppLink>
    </li>
  );
}

const CELL_TONE = { seen: "bg-success", missing: "bg-success/40", now: "bg-accent", future: "bg-border" };

/** The current epoch, slot by slot (Advanced). */
function EpochStrip({ progress }) {
  const { cells, epoch, slotInEpoch } = progress;
  const count = kind => cells.filter(c => c === kind).length;
  return (
    <div className="mx-3 flex flex-col gap-2 border-t border-border pt-4">
      <div className="flex flex-wrap justify-between gap-x-4 text-sm">
        <span className="font-medium text-fg">{`Epoch ${epoch}`}</span>
        <span className="tabular-nums text-fg-muted">{`Slot ${slotInEpoch + 1} of ${cells.length}`}</span>
      </div>
      {/* On phones the epoch wraps into two rows so each cell stays visible down to 320 px */}
      <div
        data-testid="epoch-cells"
        role="img"
        className="grid grid-cols-[repeat(var(--epoch-cols-narrow),minmax(0,1fr))] gap-1 sm:grid-cols-[repeat(var(--epoch-cols),minmax(0,1fr))]"
        style={{ "--epoch-cols": cells.length, "--epoch-cols-narrow": Math.ceil(cells.length / 2) }}
        aria-label={`Slots in this epoch: ${count("seen")} seen, ${count("missing")} not seen yet, now at slot ${slotInEpoch + 1}`}
      >
        {cells.map((cell, i) => <span key={i} aria-hidden="true" className={cn("h-4 rounded-[4px]", CELL_TONE[cell])} />)}
      </div>
    </div>
  );
}

const UPGRADE = {
  ready: { Icon: FiCheckCircle, icon: "text-success-text", text: "text-fg-muted" },
  waiting: { Icon: FiClock, icon: "text-fg-subtle", text: "text-fg-muted" },
  update: { Icon: FiAlertTriangle, icon: "text-warning-text", text: "font-medium text-warning-text" },
};

/** Is the box ready for Ethereum's next upgrade (health/rules/networkUpgrade.js upgradeReadiness)? */
function UpgradeLine({ upgrade }) {
  const { Icon, icon, text } = UPGRADE[upgrade.state];
  return (
    <p data-testid="upgrade-line" data-state={upgrade.state} className={cn("mb-0 flex w-full items-start gap-2 text-sm", text)}>
      <Icon aria-hidden="true" className={cn("mt-0.5 h-4 w-4 flex-shrink-0", icon)} />
      <span className="min-w-0">
        {upgrade.text}{" "}
        {upgrade.action && <Link to="/system/updates" className="ml-2 font-semibold text-accent hover:underline">{upgrade.action}</Link>}
      </span>
    </p>
  );
}

function NetworkCard({ network, isAdvanced, upgrade }) {
  const { label, summary, parts, progress } = network;
  // Nothing runs here: then a missing client is no alarm
  const idle = parts.every(part => part.rows.every(row => row.state === "stopped" || !row.state));
  const rows = parts.flatMap(part =>
    part.rows.length
      ? part.rows.map((row, i) => ({ key: row.key, role: part.role, showRole: i === 0, row, extra: part.extra, works: row.tone === "success" }))
      : [{ key: part.missing, role: part.role, showRole: true, missing: { ...MISSING[part.missing], ...(idle && { tone: "neutral" }) }, works: false }]
  );
  // A validator does not depend on MEV-Boost, so the line ends before it
  const line = i => (rows[i] && rows[i + 1] && !rows[i + 1].extra ? rows[i].works && rows[i + 1].works : undefined);
  const messages = isAdvanced ? rows.filter(r => r.row && r.row.message) : [];
  const titleId = `staking-${network.network}`;
  return (
    <Card as="section" aria-labelledby={titleId} padding="none" className="flex flex-col gap-3 px-3 py-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3">
        <h2 id={titleId} className="mb-0 font-display text-lg font-bold text-fg">{label}</h2>
        <span className={cn("text-sm font-medium", summary.tone === "success" ? "text-success-text" : TEXT_TONE[summary.tone])}>{summary.text}</span>
        {upgrade && <UpgradeLine upgrade={upgrade} />}
      </div>
      <ul className="mb-0">
        {rows.map((r, i) => (
          <PartRow
            key={r.key}
            role={r.role}
            showRole={r.showRole}
            row={r.row}
            missing={r.missing}
            above={line(i - 1)}
            below={line(i)}
          />
        ))}
      </ul>
      {messages.map(r => (
        <p key={r.key} className="mx-3 mb-0 break-words text-xs text-fg-subtle">{`${r.row.name}: ${r.row.message}`}</p>
      ))}
      {isAdvanced && progress && <EpochStrip progress={progress} />}
    </Card>
  );
}

/**
 * Staking on this box, one card per network (see ../staking.js): the parts a
 * validator needs, joined in the order they depend on each other. Nothing
 * when the box has no execution or consensus client.
 *
 * @param {Array} networks stakingNetworks()
 * @param {object} upgrade upgradeReadiness(), null when there is nothing to say
 */
export default function StakingPanel({ networks, upgrade = null }) {
  const { isAdvanced } = useMode();
  return networks.map(n => <NetworkCard key={n.network} network={n} isAdvanced={isAdvanced} upgrade={n.network === "mainnet" ? upgrade : null} />);
}
