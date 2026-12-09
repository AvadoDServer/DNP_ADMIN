import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Provider } from "react-redux";
import { createStore } from "redux";
import SystemUpdates from "pages/system/components/SystemUpdates";

const { useHealthMock, getDnpInstalledMock, getCoreUpdateAvailableMock, getCoreDepsMock } = vi.hoisted(() => ({
  useHealthMock: vi.fn(),
  getDnpInstalledMock: vi.fn(),
  getCoreUpdateAvailableMock: vi.fn(),
  getCoreDepsMock: vi.fn(),
}));

const { installMock, listMock } = vi.hoisted(() => ({ installMock: vi.fn(), listMock: vi.fn() }));

vi.mock("health/HealthProvider", () => ({ useHealth: useHealthMock }));
vi.mock("API/rpcMethods", () => ({ default: { installPackage: installMock, listPackages: listMock } }));
vi.mock("API/start", () => ({ getSession: () => ({ isOpen: true }) }));
vi.mock("services/dnpInstalled/selectors", () => ({ getDnpInstalled: getDnpInstalledMock }));
vi.mock("services/coreUpdate/selectors", () => ({
  getCoreUpdateAvailable: getCoreUpdateAvailableMock,
  getCoreDeps: getCoreDepsMock,
}));

const renderPage = () =>
  render(
    <Provider store={createStore(() => ({}))}>
      <MemoryRouter>
        <SystemUpdates />
      </MemoryRouter>
    </Provider>
  );

beforeEach(() => {
  getDnpInstalledMock.mockReturnValue([]);
  getCoreUpdateAvailableMock.mockReturnValue(false);
  getCoreDepsMock.mockReturnValue([]);
});

describe("SystemUpdates", () => {
  it("shows the empty state when everything is up to date", () => {
    useHealthMock.mockReturnValue({ updates: {}, sources: { updates: "ok" } });
    renderPage();
    expect(screen.getByText("All apps are up to date.")).toBeInTheDocument();
    expect(screen.getByText("Your AVADO system is up to date.")).toBeInTheDocument();
  });

  it("shows 'Checking for updates…' while sources.updates is 'loading' (incl. before nodeid ever arrives)", () => {
    useHealthMock.mockReturnValue({ updates: {}, sources: { updates: "loading" } });
    renderPage();
    expect(screen.getByText("Checking for updates…")).toBeInTheDocument();
    expect(screen.queryByText("All apps are up to date.")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Can't check for updates right now: your AVADO can't reach the AVADO store.")
    ).not.toBeInTheDocument();
  });

  it("shows a quiet explanation when the store can't be reached, instead of the empty state", () => {
    useHealthMock.mockReturnValue({ updates: {}, sources: { updates: "failed" } });
    renderPage();
    expect(
      screen.getByText("Can't check for updates right now: your AVADO can't reach the AVADO store.")
    ).toBeInTheDocument();
    expect(screen.queryByText("All apps are up to date.")).not.toBeInTheDocument();
  });

  it("lists app updates with an Update link, and the core update with Update system", () => {
    useHealthMock.mockReturnValue({
      updates: { "nimbus.avado.dnp.dappnode.eth": { from: "0.0.48", to: "0.0.49" } },
      sources: { updates: "ok" },
    });
    getDnpInstalledMock.mockReturnValue([
      { name: "nimbus.avado.dnp.dappnode.eth", manifest: { title: "Nimbus" } },
    ]);
    getCoreUpdateAvailableMock.mockReturnValue(true);
    getCoreDepsMock.mockReturnValue([
      { name: "dappmanager.dnp.dappnode.eth", from: "0.2.0", to: "0.2.1", manifest: { title: "DAppManager" } },
    ]);

    renderPage();

    expect(screen.getByText("Nimbus")).toBeInTheDocument();
    expect(screen.getByText("0.0.48 → 0.0.49")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Update" })).toHaveAttribute(
      "href",
      "/installer/nimbus.avado.dnp.dappnode.eth"
    );

    expect(screen.getByText("DAppManager")).toBeInTheDocument();
    expect(screen.getByText("0.2.0 → 0.2.1")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Update system" })).toHaveAttribute("href", "/system/update");
  });

  describe("Update all", () => {
    const TEKU = "teku.avado.dnp.dappnode.eth";
    const RP = "rocketpool.avado.dnp.dappnode.eth";
    const DM = "dappmanager.dnp.dappnode.eth";
    const setup = (updates, installed) => {
      useHealthMock.mockReturnValue({ updates, sources: { updates: "ok" } });
      getDnpInstalledMock.mockReturnValue(installed);
      installMock.mockReset();
      installMock.mockResolvedValue(undefined);
    };
    const pkgs = [
      { name: DM, isCore: true, version: "10.0.67", manifest: { title: "Dappmanager" } },
      { name: TEKU, isCore: false, version: "0.0.77", manifest: { title: "Teku" } },
      { name: RP, isCore: false, version: "1.0.1", manifest: { title: "Rocket Pool" } },
    ];

    it("updates every app one at a time, Dappmanager last, and says when all are done", async () => {
      // by store hash, as the auto-updater does: a name alone needs an Ethereum node to resolve
      setup({ [DM]: { from: "10.0.67", to: "10.0.68", hash: "QmD" }, [TEKU]: { from: "0.0.77", to: "0.0.82", hash: "QmT" }, [RP]: { from: "1.0.1", to: "1.0.3", hash: "QmR" } }, pkgs);
      renderPage();
      fireEvent.click(screen.getByRole("button", { name: "Update all" }));
      await waitFor(() => expect(screen.getByText(/All apps are updated/)).toBeInTheDocument());
      expect(installMock.mock.calls.map(c => c[0].id)).toEqual([`${TEKU}@QmT`, `${RP}@QmR`, `${DM}@QmD`]);
    });

    it("stops at a failed update and says which app and why", async () => {
      setup({ [TEKU]: { from: "0.0.77", to: "0.0.82" }, [RP]: { from: "1.0.1", to: "1.0.3" } }, pkgs);
      installMock.mockRejectedValueOnce(Error("Ipfs hash not available"));
      renderPage();
      fireEvent.click(screen.getByRole("button", { name: "Update all" }));
      await waitFor(() => expect(screen.getByText("Couldn't update Teku: Ipfs hash not available")).toBeInTheDocument(), { timeout: 4000 });
      expect(installMock).toHaveBeenCalledTimes(1);
    });

    it("on a Dappmanager older than 10.0.54 updates only it first and asks to click again", async () => {
      setup({ [DM]: { from: "10.0.52", to: "10.0.67" }, [TEKU]: { from: "0.0.77", to: "0.0.82" } }, [{ ...pkgs[0], version: "10.0.52" }, pkgs[1]]);
      renderPage();
      fireEvent.click(screen.getByRole("button", { name: "Update all" }));
      await waitFor(() => expect(screen.getByText(/Click Update all again/)).toBeInTheDocument());
      expect(installMock.mock.calls.map(c => c[0].id)).toEqual([DM]);
    });
  });
});
