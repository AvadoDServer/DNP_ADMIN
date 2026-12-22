import React, { useState } from "react";
import { Link } from "react-router-dom";
import AppAvatar from "components/ui/AppAvatar";
import Button from "components/ui/Button";
import { cn } from "components/ui/cn";
import FixButton, { isIpfsReset } from "components/health/FixButton";
import SeverityIcon from "components/health/SeverityIcon";
import useFindingAbout from "components/health/useFindingAbout";
import { canDismiss, stoppedApp } from "health/dismissals";
import { useHealth } from "health/HealthProvider";
import { IpfsResetStatus } from "pages/system/components/IpfsReset";
import { isProblem } from "../todo";

const PROBLEMS_SHOWN = 6;
const TIPS_SHOWN = 3;
const LINK = "font-medium text-accent hover:underline";

function Chevron({ open }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"
      className={cn("h-4 w-4 flex-shrink-0 text-fg-subtle transition-transform sm:ml-1.5 sm:inline-block sm:align-[-0.2em] duration-150 motion-reduce:transition-none", open && "rotate-180")}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/**
 * Severity, title (opens the explanation) and the one button that fixes it.
 * On a phone a closed entry is its title only and the button follows the
 * explanation; from sm the button always sits at the end of the title line.
 */
function Row({ item, open, onToggle, action, children }) {
  const panelId = `todo-${item.id.replace(/[^\w-]/g, "-")}`;
  return (
    <li className="flex gap-3 py-3.5 first:pt-0 last:pb-0" data-testid="todo-row">
      <SeverityIcon severity={item.severity} className="mt-2 sm:mt-1" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
            onClick={onToggle}
            className="flex min-h-[40px] min-w-0 grow basis-full items-center justify-between gap-3 rounded-sm text-left font-semibold text-fg sm:block sm:min-h-[32px] sm:basis-60"
          >
            <span className="min-w-0 break-words">{item.title}</span>
            <Chevron open={open} />
          </button>
          {action && <div className={cn("order-last sm:order-none", !open && "hidden sm:block")}>{action}</div>}
          {open && (
            <div id={panelId} className="flex basis-full flex-col gap-3 text-sm text-fg-muted sm:-mt-1 [&>p]:max-w-[68ch] [&>ol]:max-w-[68ch]">
              {children}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

function FindingItem({ item, first }) {
  const { finding } = item;
  const { dismiss } = useHealth();
  const about = useFindingAbout(finding);
  const [open, setOpen] = useState(first);
  const toggle = () => setOpen(o => !o);
  const links = [
    about.secondary && <Link to={about.secondary.to} className={LINK}>{about.secondary.label}</Link>,
    about.learnMore && <a href={about.learnMore} target="_blank" rel="noopener noreferrer" className={LINK}>Read more</a>,
    about.chart && <a href={about.chart} target="_blank" rel="noopener noreferrer" className={LINK}>See the chart</a>,
    canDismiss(finding) && (
      <button type="button" className="font-medium hover:text-fg hover:underline" onClick={() => dismiss(finding.id)}>
        {stoppedApp(finding.id) ? "I stopped it on purpose" : "Hide this"}
      </button>
    ),
  ].filter(Boolean);

  return (
    <Row
      item={item}
      open={open}
      onToggle={toggle}
      action={<FixButton finding={finding} variant={first ? undefined : "secondary"} stepsOpen={open} onToggleSteps={toggle} />}
    >
      {finding.why && <p className="mb-0">{finding.why}</p>}
      {about.showDetail && <p className="mb-0 break-words text-xs text-fg-subtle">{finding.detail}</p>}
      {about.hasSteps && (
        <ol className="mb-0 list-decimal space-y-1.5 pl-5">
          {finding.steps.map((s, i) => <li key={i}>{s}</li>)}
        </ol>
      )}
      {isIpfsReset(finding) && <IpfsResetStatus />}
      {links.length > 0 && (
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {links.map((link, i) => <React.Fragment key={i}>{link}</React.Fragment>)}
        </div>
      )}
    </Row>
  );
}

/** Several stopped apps in one entry. Every app is started on its own: two clients with the same keys get slashed. */
function StoppedAppsItem({ item, first }) {
  const { dismiss } = useHealth();
  const [open, setOpen] = useState(first);
  const toggle = () => setOpen(o => !o);
  return (
    <Row
      item={item}
      open={open}
      onToggle={toggle}
      action={!open && <Button size="sm" variant="secondary" onClick={toggle}>Choose what to start</Button>}
    >
      <p className="mb-0">
        {item.severity === "critical"
          ? "A stopped client does not follow the chain, so its validators miss attestations and rewards."
          : "Anything that depends on a stopped app does not work until it runs again."}
        {item.sharesKeys && (
          <strong className="font-semibold text-fg"> Start only the one your validators are in: the same key running in two apps gets slashed, which costs you ETH.</strong>
        )}
      </p>
      <ul className="mb-0 grid gap-x-8 gap-y-1 sm:grid-cols-2">
        {item.apps.map(({ finding, pkg, name }) => (
          <li key={finding.id} className="flex min-h-[44px] items-center gap-3">
            <AppAvatar pkg={pkg} size={28} />
            <Link to={`/packages/${finding.appId}`} className="min-w-0 flex-1 break-words font-medium text-fg hover:text-fg hover:underline">{name}</Link>
            <FixButton finding={finding} variant="secondary" about={name} />
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="self-start font-medium hover:text-fg hover:underline"
        onClick={() => item.apps.forEach(a => dismiss(a.finding.id))}
      >
        I stopped these on purpose
      </button>
    </Row>
  );
}

function Items({ items, limit, firstOpen }) {
  const [all, setAll] = useState(false);
  const shown = all || items.length <= limit + 1 ? items : items.slice(0, limit);
  return (
    <>
      <ul className="mb-0 divide-y divide-border">
        {shown.map((item, i) => {
          const Item = item.apps ? StoppedAppsItem : FindingItem;
          const first = firstOpen && i === 0;
          // `first` is part of the key: an entry that moves to the top opens
          return <Item key={`${item.id}${first ? ":first" : ""}`} item={item} first={first} />;
        })}
      </ul>
      {(all || shown.length < items.length) && (
        <button type="button" className={cn(LINK, "mt-3 self-start text-sm")} onClick={() => setAll(a => !a)}>
          {all ? "Show fewer" : `Show ${items.length - shown.length} more`}
        </button>
      )}
    </>
  );
}

/**
 * What the owner can do, most urgent first. Only the first problem is open
 * and has the filled button, so there is always one obvious next step. Tips
 * follow under their own heading and never look like problems.
 */
export default function TodoList({ items }) {
  const problems = items.filter(isProblem);
  const tips = items.filter(i => !isProblem(i));
  return (
    <>
      {problems.length > 0 && (
        <div className="flex flex-col">
          <Items items={problems} limit={PROBLEMS_SHOWN} firstOpen />
        </div>
      )}
      {tips.length > 0 && (
        <div className={cn("flex flex-col", problems.length > 0 && "border-t border-border pt-4")}>
          <h2 className="mb-3 text-sm font-semibold text-fg-muted">Suggestions</h2>
          <Items items={tips} limit={TIPS_SHOWN} />
        </div>
      )}
    </>
  );
}
