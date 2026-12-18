import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import ChainStatus from "pages/dashboard/components/ChainStatus";
import { NETWORKS } from "health/clients";

const { useHealthMock, useModeMock } = vi.hoisted(() => ({
  useHealthMock: vi.fn(),
  useModeMock: vi.fn(),
}));
vi.mock("health/HealthProvider", () => ({ useHealth: useHealthMock }));
vi.mock("settings/ModeProvider", () => ({ useMode: useModeMock }));

const nimbus = { name: "nimbus.avado.dnp.dappnode.eth" };

// wallSlot 100 in epoch 3, slot 4 of the epoch (mainnet: genesis + 100*12s).
const now = (NETWORKS.mainnet.genesis + 100 * 12) * 1000;
const checkedAt = new Date(now);

const health = (overrides = {}) => ({
  packages: [nimbus],
  chainData: [],
  metrics: null,
  checkedAt,
  ...overrides,
});

beforeEach(() => {
  useModeMock.mockReturnValue({ isAdvanced: false });
});

describe("ChainStatus — hidden when no consensus client", () => {
  it("renders nothing when no consensus client is installed", () => {
    useHealthMock.mockReturnValue(health({ packages: [] }));
    const { container } = render(<ChainStatus />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing for a box with only non-consensus packages", () => {
    useHealthMock.mockReturnValue(health({ packages: [{ name: "grafana.avado.dappnode.eth" }] }));
    const { container } = render(<ChainStatus />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("ChainStatus — simple line sentence (chainData + epochProgress)", () => {
  it("shows a waiting sentence when chainData hasn't reported this client yet", () => {
    useHealthMock.mockReturnValue(health({ chainData: [] }));
    render(<ChainStatus />);
    expect(screen.getByText("Waiting for chain data.")).toBeInTheDocument();
  });

  it("shows syncing when chainData reports it", () => {
    useHealthMock.mockReturnValue(health({ chainData: [{ name: "Nimbus", syncing: true }] }));
    render(<ChainStatus />);
    expect(screen.getByText("Nimbus is syncing with the network.")).toBeInTheDocument();
  });

  it("shows synced (no metrics) when chainData says not syncing and there is no Prometheus data", () => {
    useHealthMock.mockReturnValue(health({ chainData: [{ name: "Nimbus", syncing: false }] }));
    render(<ChainStatus />);
    expect(screen.getByText("Nimbus is synced.")).toBeInTheDocument();
  });

  it("shows in step with the network when metrics confirm it (behind <= 2)", () => {
    useHealthMock.mockReturnValue(
      health({
        chainData: [{ name: "Nimbus", syncing: false }],
        metrics: { headSlot: [{ client: "nimbus", network: "mainnet", value: 99 }], peers: [] },
      })
    );
    render(<ChainStatus />);
    expect(screen.getByText("Nimbus is in step with the network.")).toBeInTheDocument();
  });

  it("shows N slots behind when chainData says synced but metrics show it has drifted (> 2 behind)", () => {
    useHealthMock.mockReturnValue(
      health({
        chainData: [{ name: "Nimbus", syncing: false }],
        metrics: { headSlot: [{ client: "nimbus", network: "mainnet", value: 90 }], peers: [] },
      })
    );
    render(<ChainStatus />);
    expect(screen.getByText("Nimbus is 10 slots behind.")).toBeInTheDocument();
  });

  it("has a status light matching the state (success dot when synced)", () => {
    useHealthMock.mockReturnValue(health({ chainData: [{ name: "Nimbus", syncing: false }] }));
    const { container } = render(<ChainStatus />);
    expect(container.querySelector('[data-tone="success"]')).toBeInTheDocument();
  });
});

describe("ChainStatus — Show details (component state, not global mode)", () => {
  it("starts collapsed in Simple mode, with a Show details link", () => {
    useHealthMock.mockReturnValue(health({ chainData: [{ name: "Nimbus", syncing: false }] }));
    render(<ChainStatus />);
    expect(screen.getByRole("button", { name: "Show details" })).toBeInTheDocument();
  });

  it("expands the strip inline when Show details is clicked, without touching global mode", () => {
    const setModeSpy = vi.fn();
    useModeMock.mockReturnValue({ isAdvanced: false, setMode: setModeSpy, toggleMode: setModeSpy });
    useHealthMock.mockReturnValue(
      health({
        chainData: [{ name: "Nimbus", syncing: false }],
        metrics: { headSlot: [{ client: "nimbus", network: "mainnet", value: 100 }], peers: [{ client: "nimbus", network: "mainnet", value: 16 }] },
      })
    );
    render(<ChainStatus />);
    expect(screen.queryByText(/Epoch/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show details" }));

    expect(screen.getByText("Epoch 3")).toBeInTheDocument();
    expect(screen.getByText("In step with the network")).toBeInTheDocument();
    expect(screen.getByText("16 peers")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide details" })).toBeInTheDocument();
    expect(setModeSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Hide details" }));
    expect(screen.queryByText(/Epoch/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show details" })).toBeInTheDocument();
  });
});

describe("ChainStatus — Advanced (global) mode", () => {
  it("always shows the strip, with no Show/Hide details toggle", () => {
    useModeMock.mockReturnValue({ isAdvanced: true });
    useHealthMock.mockReturnValue(
      health({
        chainData: [{ name: "Nimbus", syncing: false }],
        metrics: { headSlot: [{ client: "nimbus", network: "mainnet", value: 90 }], peers: [{ client: "nimbus", network: "mainnet", value: 1 }] },
      })
    );
    render(<ChainStatus />);
    expect(screen.getByText("Epoch 3")).toBeInTheDocument();
    expect(screen.getByText("10 slots behind")).toBeInTheDocument();
    expect(screen.getByText("1 peer")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show details" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Hide details" })).not.toBeInTheDocument();
  });

  it("shows the simple line plus an install-monitoring note when metrics are unavailable", () => {
    useModeMock.mockReturnValue({ isAdvanced: true });
    useHealthMock.mockReturnValue(health({ chainData: [{ name: "Nimbus", syncing: false }], metrics: null }));
    render(<ChainStatus />);
    expect(screen.getByText("Nimbus is synced.")).toBeInTheDocument();
    expect(screen.getByText("Install monitoring to see the chain strip.")).toBeInTheDocument();
    expect(screen.queryByText(/Epoch/)).not.toBeInTheDocument();
  });

  it("falls back to the simple line when metrics exist but have no sample for this client/network yet", () => {
    useModeMock.mockReturnValue({ isAdvanced: true });
    useHealthMock.mockReturnValue(
      health({ chainData: [{ name: "Nimbus", syncing: false }], metrics: { headSlot: [], peers: [] } })
    );
    render(<ChainStatus />);
    expect(screen.getByText("Nimbus is synced.")).toBeInTheDocument();
    expect(screen.queryByText("Install monitoring to see the chain strip.")).not.toBeInTheDocument();
  });
});

describe("ChainStatus — behind/ahead copy rule", () => {
  const withHeadSlot = value =>
    health({
      chainData: [{ name: "Nimbus", syncing: false }],
      metrics: { headSlot: [{ client: "nimbus", network: "mainnet", value }], peers: [] },
    });

  beforeEach(() => {
    useModeMock.mockReturnValue({ isAdvanced: true });
  });

  it("0 behind reads as in step", () => {
    useHealthMock.mockReturnValue(withHeadSlot(100));
    render(<ChainStatus />);
    expect(screen.getByText("In step with the network")).toBeInTheDocument();
  });

  it("2 behind still reads as in step", () => {
    useHealthMock.mockReturnValue(withHeadSlot(98));
    render(<ChainStatus />);
    expect(screen.getByText("In step with the network")).toBeInTheDocument();
  });

  it("3 behind shows the slot count", () => {
    useHealthMock.mockReturnValue(withHeadSlot(97));
    render(<ChainStatus />);
    expect(screen.getByText("3 slots behind")).toBeInTheDocument();
  });

  it("ahead of wall-clock never shows a negative number — reads as in step", () => {
    useHealthMock.mockReturnValue(withHeadSlot(105));
    render(<ChainStatus />);
    expect(screen.getByText("In step with the network")).toBeInTheDocument();
    expect(screen.queryByText(/-\d+ slots/)).not.toBeInTheDocument();
  });
});

describe("ChainStatus — wall clock is taken from when the metrics sample was fetched", () => {
  const synced = {
    chainData: [{ name: "Nimbus", syncing: false }],
    // Head = wall slot at the fetch time `now`: a perfectly synced client.
    metrics: { headSlot: [{ client: "nimbus", network: "mainnet", value: 100 }], peers: [] },
    metricsFetchedAt: new Date(now),
    // The 5 s stats poll re-ran the health memo 50 s after the fetch.
    checkedAt: new Date(now + 50 * 1000),
  };

  it("a synced client stays in step when rendered 50 s after the sample was fetched (Simple)", () => {
    useHealthMock.mockReturnValue(health(synced));
    render(<ChainStatus />);
    expect(screen.getByText("Nimbus is in step with the network.")).toBeInTheDocument();
    expect(screen.queryByText(/behind/)).not.toBeInTheDocument();
  });

  it("a synced client stays in step when rendered 50 s after the sample was fetched (Advanced)", () => {
    useModeMock.mockReturnValue({ isAdvanced: true });
    useHealthMock.mockReturnValue(health(synced));
    render(<ChainStatus />);
    expect(screen.getByText("In step with the network")).toBeInTheDocument();
    expect(screen.queryByText(/behind/)).not.toBeInTheDocument();
  });

  it("still reports a real gap measured at fetch time", () => {
    useHealthMock.mockReturnValue(
      health({ ...synced, metrics: { headSlot: [{ client: "nimbus", network: "mainnet", value: 90 }], peers: [] } })
    );
    render(<ChainStatus />);
    expect(screen.getByText("Nimbus is 10 slots behind.")).toBeInTheDocument();
  });
});

describe("ChainStatus — chain client reports an error", () => {
  const errored = {
    chainData: [{ name: "Nimbus", error: true, message: "Could not connect to RPC" }],
  };

  it("never shows synced or a green light; says the client can't be reached (Simple)", () => {
    useHealthMock.mockReturnValue(health(errored));
    const { container } = render(<ChainStatus />);
    expect(screen.getByText("Nimbus can't be reached.")).toBeInTheDocument();
    expect(screen.queryByText(/synced|in step/i)).not.toBeInTheDocument();
    expect(container.querySelector('[data-tone="success"]')).not.toBeInTheDocument();
    expect(container.querySelector('[data-tone="danger"], [data-tone="warning"]')).toBeInTheDocument();
  });

  it("shows the client's message in Advanced, even when metrics are present", () => {
    useModeMock.mockReturnValue({ isAdvanced: true });
    useHealthMock.mockReturnValue(
      health({ ...errored, metrics: { headSlot: [{ client: "nimbus", network: "mainnet", value: 100 }], peers: [] } })
    );
    render(<ChainStatus />);
    expect(screen.getByText("Nimbus can't be reached.")).toBeInTheDocument();
    expect(screen.getByText("Could not connect to RPC")).toBeInTheDocument();
    expect(screen.queryByText(/In step/)).not.toBeInTheDocument();
  });
});

describe("ChainStatus — epoch strip layout", () => {
  it("wraps the epoch into two rows on narrow screens and one row from sm", () => {
    useModeMock.mockReturnValue({ isAdvanced: true });
    useHealthMock.mockReturnValue(
      health({
        chainData: [{ name: "Nimbus", syncing: false }],
        metrics: { headSlot: [{ client: "nimbus", network: "mainnet", value: 100 }], peers: [] },
      })
    );
    render(<ChainStatus />);
    const cells = screen.getByTestId("epoch-cells");
    expect(cells.style.getPropertyValue("--epoch-cols")).toBe("32");
    expect(cells.style.getPropertyValue("--epoch-cols-narrow")).toBe("16");
    expect(cells.children).toHaveLength(32);
  });
});

describe("ChainStatus — one row per consensus client", () => {
  const tekuGnosis = { name: "teku-gnosis.avado.dnp.dappnode.eth" };
  const tekuPrater = { name: "teku-prater.avado.dnp.dappnode.eth" };

  it("shows Ethereum and Gnosis when both clients are installed, mainnet first", () => {
    useHealthMock.mockReturnValue(
      health({
        // Gnosis listed first, as the box's package list can be in any order
        packages: [tekuGnosis, nimbus],
        chainData: [
          { name: "Teku-gnosis", syncing: true },
          { name: "Nimbus", syncing: false },
        ],
      })
    );
    render(<ChainStatus />);
    const rows = screen.getAllByTestId("chain-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Following Ethereum mainnet");
    expect(rows[0]).toHaveTextContent("Nimbus is synced.");
    expect(rows[1]).toHaveTextContent("Following Gnosis chain");
    expect(rows[1]).toHaveTextContent("Teku (Gnosis) is syncing with the network.");
    expect(screen.getAllByRole("button", { name: "Show details" })).toHaveLength(2);
    expect(screen.getAllByRole("region", { name: "Chain status" })).toHaveLength(1);
  });

  it("opens details only for the row whose Show details was clicked", () => {
    useHealthMock.mockReturnValue(
      health({
        packages: [nimbus, tekuGnosis],
        chainData: [
          { name: "Nimbus", syncing: false },
          { name: "Teku-gnosis", syncing: false },
        ],
      })
    );
    render(<ChainStatus />);
    fireEvent.click(screen.getAllByRole("button", { name: "Show details" })[0]);
    expect(screen.getAllByRole("button", { name: "Hide details" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Show details" })).toHaveLength(1);
  });

  it("keeps a single client on one row, as before", () => {
    useHealthMock.mockReturnValue(health({ chainData: [{ name: "Nimbus", syncing: false }] }));
    render(<ChainStatus />);
    expect(screen.getAllByTestId("chain-row")).toHaveLength(1);
    expect(screen.getByText("Following Ethereum mainnet")).toBeInTheDocument();
    expect(screen.queryByRole("separator")).not.toBeInTheDocument();
  });

  it("leaves out a client on a retired network when a live one is installed", () => {
    useHealthMock.mockReturnValue(health({ packages: [tekuPrater, nimbus] }));
    render(<ChainStatus />);
    expect(screen.getAllByTestId("chain-row")).toHaveLength(1);
    expect(screen.queryByText(/Goerli/)).not.toBeInTheDocument();
    expect(screen.getByText("Following Ethereum mainnet")).toBeInTheDocument();
  });

  it("still shows a retired-network client when it is the only one", () => {
    useHealthMock.mockReturnValue(health({ packages: [tekuPrater] }));
    render(<ChainStatus />);
    expect(screen.getAllByTestId("chain-row")).toHaveLength(1);
    expect(screen.getByText(/Goerli/)).toBeInTheDocument();
  });
});

// The state a client gives about itself (DAPPMANAGER getDiagnostics). No consensus client of the store
// reports chain data, so without this every staker's Home said "Waiting for chain data." for good.
describe("ChainStatus — the client's own sync state", () => {
  const teku = { name: "teku.avado.dnp.dappnode.eth", running: true };
  const checked = (pkg, api) => ({ packages: [pkg], diagnostics: { clients: [{ id: pkg.name, role: "consensus", api }] } });
  const at = syncing => ({ reachable: true, syncing: { isSyncing: false, headSlot: 100, syncDistance: 0, isOptimistic: false, elOffline: false, ...syncing } });
  const row = overrides => {
    useHealthMock.mockReturnValue(health(overrides));
    return render(<ChainStatus />).container;
  };

  it("is synced", () => {
    const c = row(checked(teku, at({})));
    expect(screen.getByText("Teku is synced.")).toBeInTheDocument();
    expect(c.querySelector(".bg-success")).not.toBeNull();
  });

  it("is syncing", () => {
    row(checked(teku, at({ isSyncing: true, syncDistance: 41000 })));
    expect(screen.getByText("Teku is syncing with the network.")).toBeInTheDocument();
  });

  it.each([{ elOffline: true }, { isOptimistic: true }])("is not called synced while the execution client is missing or behind: %j", syncing => {
    const c = row(checked(teku, at(syncing)));
    expect(screen.getByText("Teku is waiting for its execution client.")).toBeInTheDocument();
    expect(c.querySelector(".bg-success")).toBeNull();
  });

  it("does not answer", () => {
    row(checked(teku, { reachable: false, error: "connect ECONNREFUSED" }));
    expect(screen.getByText("Teku can't be reached.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(screen.getByText("connect ECONNREFUSED")).toBeInTheDocument();
  });

  it("is stopped, whatever was known about it before", () => {
    const stopped = { ...teku, running: false };
    row({ ...checked(stopped, at({})), chainData: [{ name: "Teku", syncing: false }] });
    expect(screen.getByText("Teku is stopped.")).toBeInTheDocument();
  });

  it("uses the metrics when the box has no answer of the client (DAPPMANAGER before 10.0.53)", () => {
    row({ packages: [teku], metrics: { headSlot: [{ client: "teku", network: "mainnet", value: 100 }], peers: [] } });
    expect(screen.getByText("Teku is in step with the network.")).toBeInTheDocument();
  });

  it("still calls out a client that says synced but is behind by the metrics", () => {
    row({ ...checked(teku, at({})), metrics: { headSlot: [{ client: "teku", network: "mainnet", value: 90 }], peers: [] } });
    expect(screen.getByText("Teku is 10 slots behind.")).toBeInTheDocument();
  });

  it("waits when nothing is known yet", () => {
    row({ packages: [teku], diagnostics: null });
    expect(screen.getByText("Waiting for chain data.")).toBeInTheDocument();
  });

  it("has one row for Prysm: its validator app does not follow the chain itself", () => {
    const beacon = { name: "prysm-beacon-chain-mainnet.avado.dnp.dappnode.eth", running: true };
    const validator = { name: "eth2validator.avado.dnp.dappnode.eth", running: true };
    const { diagnostics } = checked(beacon, at({}));
    row({ packages: [validator, beacon], diagnostics });
    expect(screen.getAllByTestId("chain-row")).toHaveLength(1);
    expect(screen.getByText("Prysm beacon chain is synced.")).toBeInTheDocument();
  });

  it("shows nothing for a Prysm validator alone", () => {
    expect(row({ packages: [{ name: "eth2validator.avado.dnp.dappnode.eth", running: true }] })).toBeEmptyDOMElement();
  });
});
