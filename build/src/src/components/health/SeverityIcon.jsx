import React from "react";
import { cn } from "components/ui/cn";

const ICON = {
  critical: { glyph: "M18 6 6 18M6 6l12 12", cls: "bg-danger/15 text-danger-text", label: "Action required" },
  warning: { glyph: "M12 5v8.5M12 18.5h.01", cls: "bg-warning/15 text-warning-text", label: "Needs attention" },
  info: { glyph: "M12 10.5V19M12 5.5h.01", cls: "bg-accent/15 text-accent", label: "Tip" },
};

/** The round mark in front of a finding: its shape says the severity too, not only its colour. */
export default function SeverityIcon({ severity, className }) {
  const icon = ICON[severity] || ICON.info;
  return (
    <span className={cn("mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full", icon.cls, className)}>
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
        <path d={icon.glyph} />
      </svg>
      <span className="sr-only">{icon.label}</span>
    </span>
  );
}
