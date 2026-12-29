import React from "react";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { healthy } from "health/__tests__/fixtures-diagnostics";
import StakingPanel from "pages/dashboard/components/StakingPanel";
import { stakingNetworks } from "pages/dashboard/staking";

const mode = vi.hoisted(() => ({ isAdvanced: false }));
vi.mock("settings/ModeProvider", () => ({ useMode: () => mode }));

const app = (name, more) => ({ name, running: true, ...more });
const NIMBUS = "nimbus.avado.dnp.dappnode.eth";
const NETHERMIND = "avado-dnp-nethermind.public.dappnode.eth";

const renderPanel = (snapshot, upgrade) =>
  render(
    <MemoryRouter>
      <StakingPanel networks={stakingNetworks(snapshot)} upgrade={upgrade} />
    </MemoryRouter>
  );
const rowWith = text => screen.getAllByTestId("staking-row").find(r => r.textContent.includes(text));

beforeEach(() => {
  mode.isAdvanced = false;
});

describe("StakingPanel", () => {
  it("is not there on a box that does not stake", () => {
    expect(renderPanel({ packages: [app("grafana.avado.dappnode.eth")] }).container).toBeEmptyDOMElement();
  });

  it("one region per network, its state next to its name", () => {
    renderPanel({ packages: [app(NIMBUS), app(NETHERMIND)], diagnostics: healthy.diagnostics });
    const panel = screen.getByRole("region", { name: "Ethereum mainnet" });
    expect(within(panel).getByText("In step with the network")).toBeInTheDocument();
    expect(rowWith("Nethermind")).toHaveTextContent(/Execution client.*Nethermind.*50 peers.*Synced/);
    expect(rowWith("validator keys")).toHaveTextContent("4 validator keys");
  });

  it("each row opens its app: its own pages when it has them, else its page in the Admin", () => {
    const ui = { manifest: { ui: { OnboardingWizard: { external: true, url: "http://nimbus.my.ava.do" } } } };
    renderPanel({ packages: [app(NIMBUS, ui), app(NETHERMIND)] });
    expect(within(rowWith("Nimbus")).getByRole("link")).toHaveAttribute("href", "http://nimbus.my.ava.do");
    expect(within(rowWith("Nimbus")).getByRole("link")).toHaveAttribute("target", "_blank");
    expect(within(rowWith("Nethermind")).getByRole("link")).toHaveAttribute("href", `/packages/${NETHERMIND}`);
  });

  it("a missing client says so and links to the store", () => {
    renderPanel({ packages: [app(NIMBUS)] });
    expect(rowWith("Execution client")).toHaveTextContent("None installed");
    expect(screen.getByRole("link", { name: "Install one" })).toHaveAttribute("href", "/installer?category=ethstaking");
  });

  it("the epoch and a client's own error text are for Advanced only", () => {
    const failing = { packages: [app(NIMBUS), app(NETHERMIND)], diagnostics: healthy.diagnostics, chainData: [{ name: "Avado-dnp-nethermind", error: true, message: "RPC timeout" }] };
    const simple = renderPanel(failing);
    expect(screen.queryByTestId("epoch-cells")).not.toBeInTheDocument();
    expect(screen.queryByText(/RPC timeout/)).not.toBeInTheDocument();
    simple.unmount();
    mode.isAdvanced = true;
    renderPanel(failing);
    expect(screen.getByText("Nethermind: RPC timeout")).toBeInTheDocument();
    const cells = screen.getByTestId("epoch-cells");
    expect(cells).toHaveAccessibleName(/Slots in this epoch/);
    expect(cells.children).toHaveLength(32);
    // Two rows of 16 on a phone
    expect(cells.style.getPropertyValue("--epoch-cols-narrow")).toBe("16");
  });

  it("the upgrade line is in the mainnet card only", () => {
    const packages = [app(NIMBUS), app(NETHERMIND), app("teku-gnosis.avado.dnp.dappnode.eth")];
    const { unmount } = renderPanel({ packages }, { state: "ready", text: "Ready for Ethereum's January upgrades" });
    expect(screen.getAllByTestId("upgrade-line")).toHaveLength(1);
    expect(within(screen.getByRole("region", { name: "Ethereum mainnet" })).getByText("Ready for Ethereum's January upgrades")).toBeInTheDocument();
    unmount();
    renderPanel({ packages });
    expect(screen.queryByTestId("upgrade-line")).not.toBeInTheDocument();
  });

  it("an app that needs an update links to the updates", () => {
    renderPanel({ packages: [app(NIMBUS), app(NETHERMIND)] }, { state: "update", text: "Not ready for 7 January", action: "Update Nimbus" });
    expect(screen.getByTestId("upgrade-line")).toHaveTextContent("Not ready for 7 January");
    expect(screen.getByRole("link", { name: "Update Nimbus" })).toHaveAttribute("href", "/system/updates");
  });
});
