import React from "react";
import AppAvatar from "components/ui/AppAvatar";
import { cn } from "components/ui/cn";
import { appStatus } from "components/appStatus";
import { appTitle } from "health/rules/apps";
import { useHealth } from "health/HealthProvider";
import AppLink, { openUrl } from "./AppLink";

const TONE = {
  success: "text-fg-muted",
  warning: "text-warning-text",
  danger: "text-danger-text",
  accent: "text-accent",
  neutral: "text-fg-subtle",
};

/** An app's state in one word; a running app with a serious problem says so. */
export function homeAppStatus(pkg, { findings, updates } = {}) {
  const status = appStatus(pkg, { findings, updates });
  const critical = (findings || []).some(f => f.appId === pkg.name && f.severity === "critical");
  return critical && status.key === "running" ? { key: "problem", label: "Needs attention", tone: "danger" } : status;
}

/**
 * One app on Home: icon, name and state, the whole thing one link. The arrow
 * marks the apps that open in a new tab. A stopped app steps back.
 */
export default function AppCard({ pkg }) {
  const { findings, updates } = useHealth();
  const status = homeAppStatus(pkg, { findings, updates });
  const stopped = status.key === "stopped" || status.key === "paused";
  return (
    <AppLink
      pkg={pkg}
      className="group flex min-w-0 items-center gap-3 rounded-control px-3 py-2.5 text-fg no-underline transition-colors hover:bg-surface-hover hover:text-fg focus:outline-none focus-visible:shadow-focus"
    >
      <AppAvatar pkg={pkg} size={36} className={cn(stopped && "opacity-50 grayscale")} />
      <span className="min-w-0 flex-1">
        <h3 className={cn("mb-0 break-words text-[0.9375rem] font-semibold leading-snug", stopped ? "text-fg-muted" : "text-fg")}>{appTitle(pkg)}</h3>
        <span className={cn("block text-[0.8125rem] leading-5", TONE[status.tone] || TONE.neutral)}>{status.label}</span>
      </span>
      {openUrl(pkg) && (
        <>
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
            className="h-3.5 w-3.5 flex-shrink-0 text-fg-subtle group-hover:text-fg">
            <path d="M8 16 17 7M9 7h8v8" />
          </svg>
          <span className="sr-only">Opens in a new tab</span>
        </>
      )}
    </AppLink>
  );
}
