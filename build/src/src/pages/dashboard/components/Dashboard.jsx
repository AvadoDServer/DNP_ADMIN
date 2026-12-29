import PropTypes from "prop-types";
import { useEffect, useMemo } from "react";
import { connect } from "react-redux";
import { createStructuredSelector } from "reselect";
import { fetchDappnodeStats } from "services/dappnodeStatus/actions";
// Selectors
import { getDappnodeStats, getDappmanagerVersionData } from "services/dappnodeStatus/selectors";
import { getDnpInstalled } from "services/dnpInstalled/selectors";
import { useHealth } from "health/HealthProvider";
import { canGetTemperatures } from "health/clients";
import { upgradeReadiness } from "health/rules/networkUpgrade";
import { pickTemperatures, useTemperatures } from "../temperatures";
// Own module
import VerdictPanel from "./VerdictPanel";
import ResourcesStrip from "./ResourcesStrip";
import StakingPanel from "./StakingPanel";
import AppsList from "./AppsList";
import EthPrice from "./EthPrice";
import NewsCard from "./NewsCard";
import { stakingNetworks, stakingPackageNames } from "../staking";
import { DefaultPasswordNotice } from "pages/system/components/BoxPassword";
import { HomeScreenHint } from "pwa/PhoneAlerts";
import * as s from "../../packages/selectors.js";

/**
 * @param {object} dappnodeStats = { cpu, disk, memory, ... }
 *
 * Home answers, in this order: is the box fine, what should I do, does
 * staking work, where are my apps. The box's own readings, the ETH price and
 * the news stay beside that, below it on a phone.
 */
function Dashboard({
  dappnodeStats,
  fetchDappnodeStats,
  installedpackages,
  dnps = [],
  dappmanagerVersionData = null,
  history,
}) {
  const { ready, refreshLostData, packages, chainData, diagnostics, metrics, metricsFetchedAt, checkedAt, updates, storePackages } = useHealth();

  // Box temperatures, from DAPPMANAGER 10.0.62 on (none shown before that)
  const temperaturesAllowed =
    Boolean(import.meta.env.REACT_APP_MOCK_DATA) ||
    canGetTemperatures(dnps, dappmanagerVersionData && dappmanagerVersionData.version);
  const sensors = useTemperatures(temperaturesAllowed);
  const temperatures = useMemo(() => pickTemperatures(sensors), [sensors]);

  // Look for app data in unused storage volumes again on each Home visit
  // (DAPPMANAGER 10.0.51 and newer; HealthProvider skips an older one).
  useEffect(() => {
    if (refreshLostData) refreshLostData();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const interval = setInterval(fetchDappnodeStats, 5 * 1000);
    return () => {
      clearInterval(interval);
    };
  }, []);

  const networks = ready ? stakingNetworks({ packages, chainData, diagnostics, metrics, metricsFetchedAt, checkedAt }) : [];
  const upgrade = ready ? upgradeReadiness({ packages, diagnostics, updates, storePackages, now: Date.now() }) : null;
  const inStaking = stakingPackageNames(networks);

  // A manifest-less package (e.g. its manifest failed to fetch) is listed too:
  // its name stands in for the title.
  const apps = installedpackages.filter(p => p && p.isCore === false && !inStaking.has(p.name));

  return (
    <div className="grid animate-fade-in grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_288px] lg:gap-7">
      <div className="flex min-w-0 flex-col gap-6">
        <VerdictPanel catchingUp={networks.some(n => n.catchingUp)} />

        {/* While the box still has the factory password avado; closes with
            "Not now" or once the password is changed */}
        <DefaultPasswordNotice />

        {/* Phones only: add AVADO to the home screen, then turn on alerts
            (src/pwa). Closes with "Not now". */}
        <HomeScreenHint />

        <StakingPanel networks={networks} upgrade={upgrade} />

        <AppsList packages={apps} others={networks.length > 0} ready={ready} onNavigate={to => history.push(to)} />
      </div>

      {/* No cards here: this column is for a glance, the cards are the page */}
      <aside aria-label="Your box" className="grid min-w-0 content-start gap-x-10 sm:grid-cols-2 lg:grid-cols-1 lg:pt-3">
        <ResourcesStrip stats={dappnodeStats} temperatures={temperatures} />
        <div className="flex min-w-0 flex-col max-sm:mt-6 max-sm:border-t max-sm:border-border lg:mt-6 lg:border-t lg:border-border">
          <EthPrice />
          {/* Nothing is rendered until an item has arrived and is meant for this box */}
          <NewsCard stats={dappnodeStats} />
        </div>
      </aside>
    </div>
  );
}

Dashboard.propTypes = {
  installedpackages: PropTypes.array.isRequired,
  dappnodeStats: PropTypes.object.isRequired,
};

const mapStateToProps = createStructuredSelector({
  dappnodeStats: getDappnodeStats,
  installedpackages: s.getFilteredPackages,
  // Which DAPPMANAGER runs (canGetTemperatures)
  dnps: getDnpInstalled,
  dappmanagerVersionData: getDappmanagerVersionData,
});

// Uses bindActionCreators to wrap action creators with dispatch
const mapDispatchToProps = {
  fetchDappnodeStats,
};

export default connect(mapStateToProps, mapDispatchToProps)(Dashboard);
export { Dashboard };
