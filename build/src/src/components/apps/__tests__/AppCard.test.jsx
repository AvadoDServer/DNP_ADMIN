import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AppCard from "components/apps/AppCard";

const { useHealthMock } = vi.hoisted(() => ({ useHealthMock: vi.fn() }));
vi.mock("health/HealthProvider", () => ({ useHealth: useHealthMock }));

const LONG_TITLE =
  "Nimbus Beacon Chain and Validator Client for Ethereum Mainnet Staking Operations";

const nimbus = (overrides = {}) => ({
  name: "nimbus.avado.dnp.dappnode.eth",
  state: "running",
  running: true,
  manifest: { title: LONG_TITLE, shortDescription: "Beacon chain and validator" },
  ...overrides,
});

const renderCard = pkg =>
  render(
    <MemoryRouter>
      <AppCard pkg={pkg} />
    </MemoryRouter>
  );

beforeEach(() => {
  useHealthMock.mockReturnValue({ findings: [], updates: {} });
});

describe("AppCard", () => {
  it("renders the full title, uncut, with break-words instead of truncate", () => {
    renderCard(nimbus());

    const heading = screen.getByRole("heading", { name: LONG_TITLE });
    expect(heading).toHaveClass("break-words");
    expect(heading).not.toHaveClass("truncate");
    expect(heading.textContent).toBe(LONG_TITLE);
  });

  it("is a single link wrapping the whole row, and carries the focus-ring class", () => {
    renderCard(nimbus());

    const link = screen.getByRole("link", { name: new RegExp(LONG_TITLE) });
    expect(link).toHaveAttribute("href", "/packages/nimbus.avado.dnp.dappnode.eth");
    expect(link).toHaveClass("focus-visible:shadow-focus");
  });

  it("opens the app's own pages in a new tab when it has them, and says so", () => {
    const url = "http://nimbus.my.ava.do";
    renderCard(nimbus({ manifest: { title: "Nimbus", ui: { OnboardingWizard: { external: true, url } } } }));
    const link = screen.getByRole("link", { name: /Nimbus.*Opens in a new tab/ });
    expect(link).toHaveAttribute("href", url);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("a running app with a serious problem says so; a lesser one does not", () => {
    const pkg = nimbus();
    const withFinding = severity => useHealthMock.mockReturnValue({ findings: [{ appId: pkg.name, severity, id: "x" }], updates: {} });
    withFinding("critical");
    const { unmount } = renderCard(pkg);
    expect(screen.getByText("Needs attention")).toHaveClass("text-danger-text");
    unmount();
    withFinding("warning");
    renderCard(pkg);
    expect(screen.getByText("Running")).toBeInTheDocument();
  });

  it("a stopped app is called stopped, also with a critical finding", () => {
    const pkg = nimbus({ state: "exited", running: false });
    useHealthMock.mockReturnValue({ findings: [{ appId: pkg.name, severity: "critical", id: "x" }], updates: {} });
    renderCard(pkg);
    expect(screen.getByText("Stopped")).toBeInTheDocument();
  });
});
