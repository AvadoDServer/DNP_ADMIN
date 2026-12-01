import React from "react";
import { render, screen, waitFor, fireEvent, act } from "@testing-library/react";
import { Provider } from "react-redux";
import { createStore } from "redux";
import ReportPanel from "../ReportPanel";
import { ticket0928, healthy, PLANTED_SECRETS } from "health/__tests__/fixtures-diagnostics";

const { saveAs } = vi.hoisted(() => ({ saveAs: vi.fn() }));
vi.mock("file-saver", () => ({ saveAs }));
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("react-toastify", () => ({ toast }));
vi.mock("health/HealthProvider", () => ({
  useHealth: () => ({ allFindings: ticket0928.findings, verdict: ticket0928.verdict, ready: true }),
}));
vi.mock("services/dnpInstalled/selectors", () => ({ getDnpInstalled: s => s.packages }));
vi.mock("services/dappnodeStatus/selectors", () => ({
  getDappnodeStats: s => s.stats,
  getDappnodeParams: s => s.params,
  getDappmanagerVersionData: s => s.dappmanagerVersionData,
}));
vi.mock("services/chainData/selectors", () => ({ getChainData: s => s.chainData }));
vi.mock("services/userActionLogs/selectors", () => ({ getUserActionLogs: s => s.userActionLogs }));

const stateWith = (packages = ticket0928.packages) => ({
  packages,
  stats: ticket0928.stats,
  params: ticket0928.params,
  chainData: ticket0928.chainData,
  userActionLogs: ticket0928.userActionLogs,
  dappmanagerVersionData: { version: dappmanagerOf(packages).version },
});
const dappmanagerOf = packages => packages.find(p => p.name === "dappmanager.dnp.dappnode.eth");
const renderPanel = (props, state = stateWith()) =>
  render(
    <Provider store={createStore(() => state)}>
      <ReportPanel {...props} />
    </Provider>
  );

// A call the test settles by hand
function deferredCalls() {
  const calls = [];
  const impl = vi.fn(
    () =>
      new Promise((resolve, reject) => {
        calls.push({ resolve, reject });
      })
  );
  return { impl, calls };
}

const showReport = () => fireEvent.click(screen.getByRole("button", { name: "Show what's in it" }));
const reportText = () => document.querySelector("pre").textContent;

describe("ReportPanel", () => {
  beforeEach(() => saveAs.mockClear());

  it("collects box details on open (every probe), then shows the report; Refresh collects again", async () => {
    const { impl, calls } = deferredCalls();
    renderPanel({ fetchDiagnosticsImpl: impl });
    expect(screen.getByRole("status")).toHaveTextContent("Collecting box details…");
    expect(screen.getByRole("button", { name: "Download report" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeDisabled();
    await waitFor(() => expect(impl).toHaveBeenCalledTimes(1));
    expect(impl).toHaveBeenCalledWith({});

    await act(async () => calls[0].resolve(ticket0928.diagnostics));
    expect(screen.queryByRole("status")).toBeNull();
    showReport();
    expect(reportText()).toContain("the teku process is not running");
    expect(reportText()).toContain("Checkpoint URL in use: https://sync-mainnet.beaconcha.in");
    for (const s of PLANTED_SECRETS) expect(reportText()).not.toContain(s);

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(screen.getByRole("status")).toHaveTextContent("Collecting box details…");
    await waitFor(() => expect(impl).toHaveBeenCalledTimes(2));
    // Refresh skips the DAPPMANAGER's 20 s cache
    expect(impl).toHaveBeenLastCalledWith({ fresh: true });
    await act(async () => calls[1].resolve(healthy.diagnostics));
    expect(reportText()).toContain("What we found\n- nothing beyond the health findings");
  });

  it("Download saves the full report", async () => {
    renderPanel({ fetchDiagnosticsImpl: async () => ticket0928.diagnostics });
    await waitFor(() => expect(screen.getByRole("button", { name: "Download report" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Download report" }));
    const blob = saveAs.mock.calls[0][0];
    expect(saveAs.mock.calls[0][1]).toBe("avado-report.txt");
    const text = await new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsText(blob);
    });
    expect(text).toContain("\nProcesses\n");
    expect(text).toContain("\nLogs\n");
  });

  it("Copy works on http://my.ava.do, where the browser has no navigator.clipboard", async () => {
    // jsdom, like the box's http page: no navigator.clipboard, not a secure context
    expect(navigator.clipboard).toBeUndefined();
    let copied = null;
    document.execCommand = vi.fn(cmd => {
      // copyText's hidden textarea, still in the page while it copies
      const area = document.querySelector("textarea[readonly]");
      copied = cmd === "copy" && area ? area.value : null;
      return true;
    });
    renderPanel({ fetchDiagnosticsImpl: async () => ticket0928.diagnostics });
    await waitFor(() => expect(screen.getByRole("button", { name: "Copy report" })).not.toBeDisabled());
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy report" })));
    expect(document.execCommand).toHaveBeenCalledWith("copy");
    expect(copied).toContain("\nProcesses\n");
    expect(toast).toHaveBeenLastCalledWith("Report copied");
    delete document.execCommand;
  });

  describe("the 2 hours before the boot before this one stopped", () => {
    const PREV = { startedAt: "2026-11-30T20:08:47.000Z", endedAt: "2026-11-30T20:33:44.000Z", cleanShutdown: false, lastLines: [] };
    const BOOTED = "2026-11-30T20:39:50.000Z";
    const diagnosticsWith = previousBoot => ({
      ...ticket0928.diagnostics,
      host: { ...ticket0928.diagnostics.host, bootedAt: BOOTED, previousBoot, crashDumps: null },
    });
    const prometheusApp = { ...ticket0928.packages.find(p => !p.isCore), name: "prometheus.avado.dappnode.eth", running: true, state: "running" };
    const ROW = { t: "2026-11-30T20:34:30.000Z", load: 1.7, cpuBusy: 11, diskWait: 0.4, blocked: 0, diskBusy: 12, memFree: 57, swapUsed: 9.7e8, hottest: 66, netIn: 1e6, netOut: 8e5 };

    it("asks Prometheus when the boot did not shut down properly, and the buttons wait for it", async () => {
      const { impl, calls } = deferredCalls();
      const fetchDiagnosticsImpl = vi.fn(async () => diagnosticsWith(PREV));
      renderPanel({ fetchDiagnosticsImpl, fetchBeforeStopImpl: impl }, stateWith([...ticket0928.packages, prometheusApp]));
      await waitFor(() => expect(impl).toHaveBeenCalledWith({ bootedAt: BOOTED, endedAt: PREV.endedAt }));
      expect(screen.getByRole("button", { name: "Download report" })).toBeDisabled();
      showReport();
      expect(reportText()).toContain("the 2 hours before it stopped: still collecting from Prometheus");
      await act(async () => calls[0].resolve({ lastSeen: ROW.t, rows: [ROW] }));
      expect(screen.getByRole("button", { name: "Download report" })).not.toBeDisabled();
      expect(reportText()).toContain("the 2 hours before it stopped, from Prometheus (20:34 to 20:34 UTC");
      expect(reportText()).toContain("Prometheus last heard from the box at 2026-11-30T20:34:30.000Z");
      expect(impl).toHaveBeenCalledTimes(1);
    });

    it("says so when the Prometheus app isn't there, and asks nothing", async () => {
      const impl = vi.fn();
      renderPanel({ fetchDiagnosticsImpl: async () => diagnosticsWith(PREV), fetchBeforeStopImpl: impl });
      await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
      showReport();
      expect(reportText()).toContain("the 2 hours before it stopped: not recorded (the Prometheus app is not installed or not running)");
      expect(impl).not.toHaveBeenCalled();
    });

    it("asks nothing after a proper shutdown", async () => {
      const impl = vi.fn();
      renderPanel(
        { fetchDiagnosticsImpl: async () => diagnosticsWith({ ...PREV, cleanShutdown: true }), fetchBeforeStopImpl: impl },
        stateWith([...ticket0928.packages, prometheusApp])
      );
      await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
      showReport();
      expect(reportText()).toContain("shut down properly");
      expect(reportText()).not.toContain("the 2 hours before it stopped");
      expect(impl).not.toHaveBeenCalled();
    });

    it("a Prometheus that doesn't answer in time doesn't hold the report", async () => {
      const impl = vi.fn(() => new Promise(() => {}));
      renderPanel(
        { fetchDiagnosticsImpl: async () => diagnosticsWith(PREV), fetchBeforeStopImpl: impl, beforeStopTimeoutMs: 20 },
        stateWith([...ticket0928.packages, prometheusApp])
      );
      await waitFor(() => expect(impl).toHaveBeenCalled());
      await waitFor(() => expect(screen.getByRole("button", { name: "Download report" })).not.toBeDisabled());
      showReport();
      expect(reportText()).toMatch(/the 2 hours before it stopped: Prometheus did not answer \(.+\)/);
    });
  });

  it("Email support keeps the short body", async () => {
    renderPanel({ fetchDiagnosticsImpl: async () => ticket0928.diagnostics });
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    const href = screen.getByRole("link", { name: "Email support" }).getAttribute("href");
    const body = decodeURIComponent(href.split("&body=")[1]);
    expect(body).toContain("- [warning] MEV-Boost relays need a look");
    expect(body).not.toContain("teku process");
    expect(href.length).toBeLessThanOrEqual(1800);
  });

  it("a failed call still gives a report that says why", async () => {
    renderPanel({ fetchDiagnosticsImpl: async () => { throw Error("wamp.error.no_such_procedure"); } });
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    showReport();
    expect(reportText()).toContain("- Box details: could not be collected: wamp.error.no_such_procedure");
    expect(reportText()).toContain("Teku Consensus Client (teku.avado.dnp.dappnode.eth)");
  });

  it("gives up after the timeout", async () => {
    vi.useFakeTimers();
    try {
      renderPanel({ fetchDiagnosticsImpl: () => new Promise(() => {}), timeoutMs: 30000 });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30001);
      });
      showReport();
      expect(reportText()).toContain("- Box details: could not be collected: timed out after 30 s");
    } finally {
      vi.useRealTimers();
    }
  });

  it("on a Help topic (compact) nothing is collected until Collect box details is pressed; then Refresh", async () => {
    const { impl, calls } = deferredCalls();
    renderPanel({ compact: true, fetchDiagnosticsImpl: impl });
    expect(impl).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("button", { name: "Download report" })).not.toBeDisabled();
    showReport();
    expect(reportText()).toContain("- Box details: not collected");

    fireEvent.click(screen.getByRole("button", { name: "Collect box details" }));
    expect(screen.getByRole("status")).toHaveTextContent("Collecting box details…");
    await waitFor(() => expect(impl).toHaveBeenCalledWith({}));
    await act(async () => calls[0].resolve(ticket0928.diagnostics));
    expect(reportText()).toContain("the teku process is not running");
    expect(screen.getByRole("button", { name: "Refresh" })).not.toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(impl).toHaveBeenCalledTimes(2));
    expect(impl).toHaveBeenLastCalledWith({ fresh: true });
  });

  it("asks a DAPPMANAGER whose own version is 10.0.53 while its image tag says 10.0.52 (a test build)", async () => {
    const fetchDiagnosticsImpl = vi.fn(async () => ticket0928.diagnostics);
    const packages = ticket0928.packages.map(p => (p.name === "dappmanager.dnp.dappnode.eth" ? { ...p, version: "10.0.52" } : p));
    renderPanel({ fetchDiagnosticsImpl }, { ...stateWith(packages), dappmanagerVersionData: { version: "10.0.53" } });
    await waitFor(() => expect(fetchDiagnosticsImpl).toHaveBeenCalledWith({}));
  });

  it("never asks an older DAPPMANAGER: no Refresh, one line under Box", () => {
    const fetchDiagnosticsImpl = vi.fn();
    const packages = ticket0928.packages.map(p => (p.name === "dappmanager.dnp.dappnode.eth" ? { ...p, version: "10.0.52" } : p));
    renderPanel({ fetchDiagnosticsImpl }, stateWith(packages));
    expect(fetchDiagnosticsImpl).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Refresh" })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    showReport();
    expect(reportText()).toContain("- Box details need DAPPMANAGER 10.0.53 or newer");
  });
});
