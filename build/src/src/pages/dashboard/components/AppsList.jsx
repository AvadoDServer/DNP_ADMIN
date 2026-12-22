import React from "react";
import { Link } from "react-router-dom";
import AppCard, { homeAppStatus } from "components/apps/AppCard";
import Button from "components/ui/Button";
import Card from "components/ui/Card";
import Skeleton from "components/ui/Skeleton";
import { useHealth } from "health/HealthProvider";
import { appTitle } from "health/rules/apps";

const GRID = "grid grid-cols-1 gap-1 sm:grid-cols-2 xl:grid-cols-3";
const isDown = pkg => pkg.running === false || ["exited", "created", "paused"].includes(pkg.state);

// What needs a look first, then what runs, then what is stopped
function rank(pkg, health) {
  if (isDown(pkg)) return 2;
  return ["warning", "danger"].includes(homeAppStatus(pkg, health).tone) ? 0 : 1;
}

function countLine(packages) {
  const stopped = packages.filter(isDown).length;
  const running = packages.length - stopped;
  if (!stopped) return `${running} running`;
  return running ? `${running} running, ${stopped} stopped` : `${stopped} stopped`;
}

/**
 * The installed apps on Home.
 *
 * @param {Array} packages the apps to list
 * @param {boolean} others some apps are already shown above, under Staking
 */
export default function AppsList({ packages, others = false, ready, onNavigate }) {
  const { findings, updates } = useHealth();

  if (ready && packages.length === 0 && !others) {
    return (
      <Card as="section" padding="lg" aria-label="Apps">
        <h2 className="mb-1 font-display text-lg font-bold text-fg">Your AVADO is ready</h2>
        <p className="mb-4 max-w-[60ch] text-sm text-fg-muted">
          Nothing is installed yet. Staking setup walks you through running a validator; the DappStore has everything else.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => onNavigate("/staking")}>Staking setup</Button>
          <Button size="sm" variant="secondary" onClick={() => onNavigate("/installer")}>DappStore</Button>
        </div>
      </Card>
    );
  }

  const sorted = [...packages].sort(
    (a, b) => rank(a, { findings, updates }) - rank(b, { findings, updates }) || appTitle(a).localeCompare(appTitle(b))
  );

  return (
    <Card as="section" aria-labelledby="apps-title" padding="none" className="flex flex-col gap-3 px-3 py-5">
      <div className="flex items-baseline justify-between gap-4 px-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
          <h2 id="apps-title" className="mb-0 font-display text-lg font-bold text-fg">{others ? "Other apps" : "Apps"}</h2>
          {ready && packages.length > 0 && <span className="text-sm text-fg-muted">{countLine(packages)}</span>}
        </div>
        <Link to="/installer" className="flex-shrink-0 text-sm font-semibold text-accent hover:underline">Add an app</Link>
      </div>
      {!ready ? (
        <div className={GRID} aria-hidden="true">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 px-3 py-2.5" data-testid="app-skeleton">
              <Skeleton className="h-9 w-9" rounded="lg" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
          ))}
        </div>
      ) : packages.length === 0 ? (
        <p className="mb-0 px-3 text-sm text-fg-muted">Nothing else is installed.</p>
      ) : (
        <div className={GRID}>{sorted.map(p => <AppCard key={p.name} pkg={p} />)}</div>
      )}
    </Card>
  );
}
