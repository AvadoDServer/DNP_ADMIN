import React from "react";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Dashboard } from "pages/dashboard/components/Dashboard";

const { useHealthMock } = vi.hoisted(() => ({ useHealthMock: vi.fn() }));
vi.mock("health/HealthProvider", () => ({ useHealth: useHealthMock }));
vi.mock("settings/ModeProvider", () => ({ useMode: () => ({ isAdvanced: false }) }));
vi.mock("react-redux", async importOriginal => ({ ...(await importOriginal()), useDispatch: () => () => {} }));
// EthPrice fetches from CoinGecko — stub it so these tests never touch the network.
vi.mock("pages/dashboard/components/EthPrice", () => ({ default: () => <div data-testid="eth-price" /> }));
// NewsCard fetches the news item from bo.ava.do — same reason. Its own tests are in NewsCard.test.jsx.
vi.mock("pages/dashboard/components/NewsCard", () => ({ default: () => <div data-testid="news-card" /> }));
// The factory-password notice asks the DAPPMANAGER through redux; its own tests are in boxPassword.test.jsx.
vi.mock("pages/system/components/BoxPassword", () => ({ DefaultPasswordNotice: () => <div data-testid="password-notice" /> }));
vi.mock("pwa/PhoneAlerts", () => ({ HomeScreenHint: () => <div data-testid="home-screen-hint" /> }));
// Temperatures come from the DAPPMANAGER over WAMP; its own tests are in temperatures.test.jsx.
const { useTemperaturesMock } = vi.hoisted(() => ({ useTemperaturesMock: vi.fn(() => null) }));
vi.mock("pages/dashboard/temperatures", async importOriginal => ({ ...(await importOriginal()), useTemperatures: useTemperaturesMock }));

const baseProps = {
  dappnodeStats: {},
  fetchDappnodeStats: () => {},
  installedpackages: [],
  history: { push: vi.fn() },
};

const renderDashboard = props =>
  render(
    <MemoryRouter>
      <Dashboard {...baseProps} {...props} />
    </MemoryRouter>
  );

const app = (id, running = true) => ({ name: `${id}.avado.dnp.dappnode.eth`, isCore: false, running, state: running ? "running" : "exited" });
const ready = overrides => ({
  findings: [],
  updates: {},
  verdict: { level: "ok", label: "All good" },
  checkedAt: new Date(0),
  refresh: () => {},
  checksPassed: 5,
  ready: true,
  ...overrides,
});

describe("Dashboard apps section", () => {
  it("shows skeletons instead of the empty state while health is not ready, even with zero apps", () => {
    useHealthMock.mockReturnValue({
      verdict: { level: "ok", label: "All good" },
      findings: [],
      checkedAt: new Date(0),
      refresh: () => {},
      checksPassed: 0,
      ready: false,
    });
    const { container } = renderDashboard();
    expect(screen.queryByText("Your AVADO is ready")).not.toBeInTheDocument();
    expect(screen.getByText("Checking your AVADO…")).toBeInTheDocument();
    // Skeleton placeholders fill the apps grid instead (aria-hidden, so not by role).
    expect(container.querySelectorAll(".ui-skeleton").length).toBeGreaterThan(0);
  });

  it("shows the ready empty state once health is ready and there are no apps", () => {
    useHealthMock.mockReturnValue({
      verdict: { level: "ok", label: "All good" },
      findings: [],
      checkedAt: new Date(0),
      refresh: () => {},
      checksPassed: 5,
      ready: true,
    });
    renderDashboard();
    expect(screen.getByText("Your AVADO is ready")).toBeInTheDocument();
  });

  it("includes a non-core package with no manifest, using the package-name fallback", () => {
    useHealthMock.mockReturnValue({
      findings: [],
      updates: {},
      verdict: { level: "ok", label: "All good" },
      checkedAt: new Date(0),
      refresh: () => {},
      checksPassed: 5,
      ready: true,
    });
    renderDashboard({
      installedpackages: [
        { name: "weird.public.dappnode.eth", isCore: false, state: "running", running: true },
      ],
    });
    expect(screen.queryByText("Your AVADO is ready")).not.toBeInTheDocument();
    expect(screen.getByText("weird")).toBeInTheDocument();
  });

  it("lists the apps under Apps, with a link to add one", () => {
    useHealthMock.mockReturnValue(ready());
    renderDashboard({ installedpackages: [app("tailscale"), app("vaultwarden", false)] });
    const apps = screen.getByRole("region", { name: "Apps" });
    expect(within(apps).getByText("1 running, 1 stopped")).toBeInTheDocument();
    expect(within(apps).getByRole("link", { name: "Add an app" })).toHaveAttribute("href", "/installer");
  });

  it("needs attention first, then what runs, then what is stopped; by name within each", () => {
    const packages = [app("aaa", false), app("ccc"), app("bbb"), app("zzz")];
    useHealthMock.mockReturnValue(ready({ findings: [{ id: "x", appId: packages[3].name, severity: "critical", title: "x" }] }));
    renderDashboard({ installedpackages: packages });
    const names = within(screen.getByRole("region", { name: "Apps" })).getAllByRole("heading", { level: 3 }).map(h => h.textContent);
    expect(names).toEqual(["zzz", "bbb", "ccc", "aaa"]);
  });

  it("an app in the staking panel is not listed again", () => {
    const packages = [app("nimbus"), app("tailscale"), { name: "bind.dnp.dappnode.eth", isCore: true, running: true }];
    useHealthMock.mockReturnValue(ready({ packages }));
    renderDashboard({ installedpackages: packages });
    expect(screen.getByRole("region", { name: "Ethereum mainnet" })).toHaveTextContent("Nimbus");
    const others = screen.getByRole("region", { name: "Other apps" });
    expect(within(others).getAllByRole("heading", { level: 3 }).map(h => h.textContent)).toEqual(["tailscale"]);
  });

  it("only staking apps: not the empty box's welcome", () => {
    const packages = [app("nimbus")];
    useHealthMock.mockReturnValue(ready({ packages }));
    renderDashboard({ installedpackages: packages });
    expect(screen.queryByText("Your AVADO is ready")).not.toBeInTheDocument();
    expect(screen.getByText("Nothing else is installed.")).toBeInTheDocument();
  });
});

describe("Dashboard order", () => {
  it("the verdict, then the notices, staking and the apps; readings, price and news beside them", () => {
    const packages = [app("nimbus")];
    useHealthMock.mockReturnValue(ready({ packages }));
    renderDashboard({ installedpackages: packages });
    const inOrder = [
      screen.getByRole("heading", { level: 1, name: "Your AVADO is healthy" }),
      screen.getByTestId("password-notice"),
      screen.getByTestId("home-screen-hint"),
      screen.getByRole("region", { name: "Ethereum mainnet" }),
      screen.getByRole("region", { name: "Other apps" }),
      screen.getByRole("region", { name: "Box readings" }),
      screen.getByTestId("eth-price"),
      screen.getByTestId("news-card"),
    ];
    for (let i = 1; i < inOrder.length; i++)
      expect(inOrder[i - 1].compareDocumentPosition(inOrder[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "Your box" })).toContainElement(inOrder[5]);
  });

  it("a box whose client still catches up is not just called healthy", () => {
    const packages = [app("nimbus")];
    useHealthMock.mockReturnValue(ready({ packages, chainData: [{ name: "Nimbus", syncing: true }] }));
    renderDashboard({ installedpackages: packages });
    expect(screen.getByRole("heading", { level: 1, name: "Your AVADO is healthy and still syncing" })).toBeInTheDocument();
  });
});

describe("Dashboard lost data", () => {
  it("asks for a new lost-data scan once on each visit", () => {
    const refreshLostData = vi.fn();
    useHealthMock.mockReturnValue({
      verdict: { level: "ok", label: "All good" },
      findings: [],
      checkedAt: new Date(0),
      refresh: () => {},
      checksPassed: 5,
      ready: true,
      refreshLostData,
    });
    const { rerender } = renderDashboard();
    rerender(
      <MemoryRouter>
        <Dashboard {...baseProps} />
      </MemoryRouter>
    );
    expect(refreshLostData).toHaveBeenCalledTimes(1);
  });
});

describe("Dashboard temperatures", () => {
  const healthy = {
    findings: [],
    updates: {},
    verdict: { level: "ok", label: "All good" },
    checkedAt: new Date(0),
    refresh: () => {},
    checksPassed: 5,
    ready: true,
  };
  const core = version => [{ name: "dappmanager.dnp.dappnode.eth", version, isCore: true }];

  it("an older DAPPMANAGER is never asked, and no temperatures are shown", () => {
    useHealthMock.mockReturnValue(healthy);
    useTemperaturesMock.mockClear();
    renderDashboard({ dnps: core("10.0.61") });
    expect(useTemperaturesMock).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("group", { name: "Temperature" })).not.toBeInTheDocument();
  });

  it("DAPPMANAGER 10.0.62: shows them next to processor, memory and disk", () => {
    useHealthMock.mockReturnValue(healthy);
    useTemperaturesMock.mockClear();
    useTemperaturesMock.mockReturnValue([
      { chip: "k10temp", device: "0000:00:18.3", label: "Tctl", celsius: 68.5, high: null, crit: null },
      { chip: "nvme", device: "0000:01:00.0", label: "Composite", celsius: 47.9, high: 117.9, crit: null },
    ]);
    renderDashboard({ dnps: core("10.0.62") });
    expect(useTemperaturesMock).toHaveBeenCalledWith(true);
    const readings = screen.getByRole("region", { name: "Box readings" });
    const temps = screen.getByRole("group", { name: "Temperature" });
    expect(readings).toContainElement(temps);
    expect(temps).toHaveTextContent("Processor69 °C");
    expect(temps).toHaveTextContent("Disk48 °C");
    useTemperaturesMock.mockReturnValue(null);
  });
});
