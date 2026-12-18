import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Provider } from "react-redux";
import { createStore } from "redux";
import SystemUpdates from "pages/system/components/SystemUpdates";

const { useHealthMock, getDnpInstalledMock } = vi.hoisted(() => ({
  useHealthMock: vi.fn(),
  getDnpInstalledMock: vi.fn(),
}));

const { installMock, listMock } = vi.hoisted(() => ({ installMock: vi.fn(), listMock: vi.fn() }));

vi.mock("health/HealthProvider", () => ({ useHealth: useHealthMock }));
vi.mock("API/rpcMethods", () => ({ default: { installPackage: installMock, listPackages: listMock } }));
vi.mock("API/start", () => ({ getSession: () => ({ isOpen: true }) }));
vi.mock("services/dnpInstalled/selectors", () => ({ getDnpInstalled: getDnpInstalledMock }));

const renderPage = () =>
  render(
    <Provider store={createStore(() => ({}))}>
      <MemoryRouter>
        <SystemUpdates />
      </MemoryRouter>
    </Provider>
  );

const core = (name, title, over = {}) => ({ name, isCore: true, version: "10.0.68", manifest: { title, autoupdate: true }, ...over });
const DM_CORE = core("dappmanager.dnp.dappnode.eth", "Dappmanager");
const WIFI_CORE = core("wifi.dnp.dappnode.eth", "WiFi", { version: "10.0.6" });
// What the AVADO store lists (useHealth().storePackages)
const STORE = [{ manifest: { name: DM_CORE.name, version: "10.0.69" } }, { manifest: { name: WIFI_CORE.name, version: "10.0.7" } }];

beforeEach(() => {
  getDnpInstalledMock.mockReturnValue([DM_CORE, WIFI_CORE]);
});

describe("SystemUpdates", () => {
  it("shows the empty state when everything is up to date", () => {
    useHealthMock.mockReturnValue({ updates: {}, storePackages: STORE, sources: { updates: "ok" } });
    renderPage();
    expect(screen.getByText("All apps are up to date.")).toBeInTheDocument();
    expect(screen.getByText("Your AVADO system is up to date.")).toBeInTheDocument();
  });

  describe("System update card", () => {
    const card = () => screen.getByTestId("system-update");
    const show = (health, installed) => {
      useHealthMock.mockReturnValue({ updates: {}, storePackages: STORE, sources: { updates: "ok" }, ...health });
      if (installed) getDnpInstalledMock.mockReturnValue(installed);
      renderPage();
    };

    it("a system update that installs by itself: says so, with no alarm and nothing to click", () => {
      show({ updates: { [DM_CORE.name]: { from: "10.0.68", to: "10.0.69" }, "teku.avado.dnp.dappnode.eth": { from: "1.0.0", to: "1.0.1" } } });
      expect(card()).toHaveTextContent("An update is ready for Dappmanager. Your AVADO installs it by itself, usually within a day. You don't need to do anything.");
      expect(card()).not.toHaveTextContent(/up to date|teku/i);
      expect(card().querySelector("a, button")).toBe(null);
    });

    it("names every system app that has an update", () => {
      show({ updates: { [DM_CORE.name]: { from: "10.0.68", to: "10.0.69" }, [WIFI_CORE.name]: { from: "10.0.6", to: "10.0.7" } } });
      expect(card()).toHaveTextContent("Updates are ready for Dappmanager and WiFi. Your AVADO installs them by itself, usually within a day.");
    });

    it("automatic updates are off for a system app: it is the owner's to install", () => {
      const off = { ...WIFI_CORE, manifest: { title: "WiFi", autoupdate: false } };
      show({ updates: { [DM_CORE.name]: { from: "10.0.68", to: "10.0.69" }, [WIFI_CORE.name]: { from: "10.0.6", to: "10.0.7" } } }, [DM_CORE, off]);
      expect(card()).toHaveTextContent("An update is ready for Dappmanager. Your AVADO installs it by itself");
      expect(card()).toHaveTextContent("Automatic updates are off for WiFi. Click Update in the list above to install its update.");
    });

    it("an app update alone leaves the system up to date", () => {
      show({ updates: { "teku.avado.dnp.dappnode.eth": { from: "1.0.0", to: "1.0.1" } } });
      expect(card()).toHaveTextContent("Your AVADO system is up to date.");
    });

    it("the store does not answer: can't check, whatever an earlier answer said", () => {
      show({ sources: { updates: "failed" } });
      expect(card()).toHaveTextContent("Can't check right now: your AVADO can't reach the AVADO store.");
      expect(card()).not.toHaveTextContent("up to date");
    });

    it("still checking: no answer yet", () => {
      show({ sources: { updates: "loading" }, storePackages: null });
      expect(card()).toHaveTextContent("Checking for updates…");
      expect(card()).not.toHaveTextContent("up to date");
    });

    it("never says up to date when the system apps were not compared with the store", () => {
      // the store's answer has none of them
      show({ storePackages: [] });
      expect(card()).toHaveTextContent("Can't check right now");
    });

    it("never says up to date while the list of installed apps is not there", () => {
      show({}, []);
      expect(card()).toHaveTextContent("Can't check right now");
    });
  });

  it("shows 'Checking for updates…' while sources.updates is 'loading' (incl. before nodeid ever arrives)", () => {
    useHealthMock.mockReturnValue({ updates: {}, sources: { updates: "loading" } });
    renderPage();
    // both cards: the apps and the system
    expect(screen.getAllByText("Checking for updates…")).toHaveLength(2);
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

  it("lists app updates with an Update link", () => {
    useHealthMock.mockReturnValue({
      updates: { "nimbus.avado.dnp.dappnode.eth": { from: "0.0.48", to: "0.0.49" } },
      sources: { updates: "ok" },
    });
    getDnpInstalledMock.mockReturnValue([
      { name: "nimbus.avado.dnp.dappnode.eth", manifest: { title: "Nimbus" } },
    ]);

    renderPage();

    expect(screen.getByText("Nimbus")).toBeInTheDocument();
    expect(screen.getByText("0.0.48 → 0.0.49")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Update" })).toHaveAttribute(
      "href",
      "/installer/nimbus.avado.dnp.dappnode.eth"
    );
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
