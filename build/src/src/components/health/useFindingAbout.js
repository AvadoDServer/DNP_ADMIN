import { findingChartUrl } from "health/grafanaLinks";
import { kitFindingLink } from "health/diskUpgrade";
import { useHealth } from "health/HealthProvider";
import { useMode } from "settings/ModeProvider";

/** What a finding offers besides its fix: explanation links, technical detail, written steps. */
export default function useFindingAbout(finding) {
  const { packages, stats, diskForecast } = useHealth();
  const { isAdvanced } = useMode();
  return {
    hasSteps: Array.isArray(finding.steps) && finding.steps.length > 0,
    // Only https links: `learnMore` opens outside the Admin, in a new tab.
    learnMore: typeof finding.learnMore === "string" && /^https:\/\//.test(finding.learnMore) ? finding.learnMore : null,
    // `detail` is mostly technical (slot numbers, error text), so Simple mode
    // shows it only when the rule marks it as plain enough (detailInSimple).
    showDetail: Boolean(finding.detail) && (isAdvanced || finding.detailInSimple === true),
    // The client's Grafana dashboard, for findings that show on it (falling
    // behind, few peers, missed attestations). Null unless Grafana can open it.
    chart: findingChartUrl(finding, packages),
    // A disk finding on a box the 4 TB kit fits also gets "Get more space",
    // which opens the kit card on System > Storage (health/diskUpgrade.js).
    secondary: finding.secondary || kitFindingLink(finding, stats, diskForecast),
  };
}
