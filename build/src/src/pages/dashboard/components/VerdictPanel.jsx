import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Card from "components/ui/Card";
import Spinner from "components/ui/Spinner";
import { cn } from "components/ui/cn";
import CarePrompt from "components/health/CarePrompt";
import { useHealth } from "health/HealthProvider";
import { homeHeadline, isProblem, todoItems } from "../todo";
import TodoList from "./TodoList";

const LIGHT = {
  critical: "bg-danger ring-danger/25",
  warning: "bg-warning ring-warning/25",
  ok: "bg-success ring-success/25",
};

const HEADLINE = "mb-0 min-w-0 break-words font-display text-[1.625rem] font-bold leading-tight tracking-tight text-fg sm:text-[2rem]";

const CHECKING_MAX_MS = 6000;

/** "Checking…" until the checks have run again: `checkedAt` moves with every run. */
function CheckAgain({ checkedAt, onRefresh }) {
  const [asked, setAsked] = useState(false);
  const at = checkedAt.getTime();
  useEffect(() => setAsked(false), [at]);
  useEffect(() => {
    if (!asked) return undefined;
    const timer = setTimeout(() => setAsked(false), CHECKING_MAX_MS);
    return () => clearTimeout(timer);
  }, [asked]);
  return (
    <button type="button" disabled={asked} className="font-medium text-accent hover:underline disabled:text-fg-muted disabled:no-underline"
      onClick={() => {
        setAsked(true);
        onRefresh();
      }}>
      {asked ? "Checking…" : "Check again"}
    </button>
  );
}

/**
 * The top of Home: one sentence that says how the box is, then what to do
 * about it. Without problems or tips there is no list at all.
 */
export function VerdictView({ verdict, findings, checkedAt, onRefresh, checksPassed, ready = true, packages, catchingUp = false }) {
  const items = useMemo(() => todoItems(findings, packages), [findings, packages]);

  // Until the installed-packages list has loaded there is nothing to have a
  // verdict about: never a false "healthy".
  if (!ready) {
    return (
      <section aria-label="Your AVADO" className="flex items-center gap-4">
        <Spinner size="md" />
        <h1 className={HEADLINE}>Checking your AVADO…</h1>
      </section>
    );
  }

  return (
    <section aria-label="Your AVADO" className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <div className="flex items-start gap-4">
          <span aria-hidden="true" data-level={verdict.level} className={cn("ml-1 mt-2.5 h-3 w-3 flex-shrink-0 rounded-full ring-4 sm:mt-3.5", LIGHT[verdict.level] || LIGHT.ok)} />
          <h1 className={HEADLINE}>{homeHeadline(items, { catchingUp })}</h1>
        </div>
        <p className="mb-0 flex flex-wrap items-center gap-x-4 gap-y-1 pl-8 text-sm text-fg-muted">
          <span>{`${checksPassed} ${items.some(isProblem) ? "other checks" : "checks"} passed at ${checkedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}</span>
          <CheckAgain checkedAt={checkedAt} onRefresh={onRefresh} />
          <Link to="/help" className="font-medium text-accent hover:underline">See all checks</Link>
        </p>
      </div>
      {items.length > 0 && (
        <Card padding="lg" className="flex flex-col gap-5">
          <TodoList items={items} />
          {/* Last and only once: the Priority Care offer, while one of the
              findings above is a real problem (health/carePrompt.js). */}
          <CarePrompt findings={findings} packages={packages} />
        </Card>
      )}
    </section>
  );
}

/** @param {boolean} catchingUp see homeHeadline */
export default function VerdictPanel({ catchingUp }) {
  // Home lists `findings`, without what the owner put away here; Help and the
  // app pages list `allFindings`. No "Show hidden" link: it would stay on Home
  // for as long as a hidden tip keeps firing.
  const { verdict, findings, checkedAt, refresh, checksPassed, ready, packages } = useHealth();
  return (
    <VerdictView
      verdict={verdict}
      findings={findings}
      checkedAt={checkedAt}
      onRefresh={refresh}
      checksPassed={checksPassed}
      ready={ready}
      packages={packages}
      catchingUp={catchingUp}
    />
  );
}
