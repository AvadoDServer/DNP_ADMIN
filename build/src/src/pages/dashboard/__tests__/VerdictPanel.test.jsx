import React from "react";
import { act, render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import VerdictPanel, { VerdictView } from "pages/dashboard/components/VerdictPanel";
import { toast } from "react-toastify";
import { runFixAction } from "health/fixActions";

vi.mock("react-toastify", () => ({ toast: Object.assign(vi.fn(), { dismiss: vi.fn(), POSITION: {} }) }));
const { health, mode } = vi.hoisted(() => ({ health: { current: null }, mode: { isAdvanced: false } }));
vi.mock("health/HealthProvider", () => ({ useHealth: () => health.current }));
vi.mock("settings/ModeProvider", () => ({ useMode: () => mode }));
// What an action does is covered by health/__tests__/fixActions.test.js
vi.mock("health/fixActions", () => ({ runFixAction: vi.fn() }));
vi.mock("react-redux", () => ({ useDispatch: () => () => {} }));
vi.mock("pages/system/components/IpfsReset", () => ({
  IpfsResetButton: () => <button type="button">Reset IPFS storage</button>,
  IpfsResetStatus: () => <p>reset status</p>,
}));

beforeEach(() => {
  health.current = { packages: [], dismiss: vi.fn(), undismiss: vi.fn() };
  toast.mockClear();
  mode.isAdvanced = false;
  runFixAction.mockClear();
});

const f = (id, severity, more) => ({ id, severity, topic: "sync", title: `title ${id}`, why: `why ${id}`, ...more });
const link = (label, to = "/system") => ({ fix: { kind: "link", to, label } });
const start = (name, severity = "critical") =>
  f(`app-stopped:${name}`, severity, { appId: name, fix: { kind: "action", action: "restartPackage", label: "Start it" } });

const element = (findings, props) => (
  <MemoryRouter>
    <VerdictView
      verdict={{ level: findings.length ? findings[0].severity : "ok" }}
      findings={findings}
      checkedAt={new Date(0)}
      onRefresh={() => {}}
      checksPassed={12}
      packages={[{ name: "teku.avado.dnp.dappnode.eth" }]}
      {...props}
    />
  </MemoryRouter>
);
const view = (findings, props) => render(element(findings, props));
const title = name => screen.getByRole("button", { name });

describe("the top of Home", () => {
  it("healthy: the sentence, the checks and nothing to do", () => {
    const { container } = view([]);
    expect(screen.getByRole("heading", { level: 1, name: "Your AVADO is healthy" })).toBeInTheDocument();
    expect(container.querySelector("[data-level]")).toHaveAttribute("data-level", "ok");
    expect(screen.getByText(/^12 checks passed at/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See all checks" })).toHaveAttribute("href", "/help");
    expect(screen.queryByTestId("todo-row")).not.toBeInTheDocument();
  });

  it("with problems: how many, and that the other checks passed", () => {
    view([f("a", "critical"), f("b", "warning")]);
    expect(screen.getByRole("heading", { level: 1, name: "2 problems to fix" })).toBeInTheDocument();
    expect(screen.getByText(/^12 other checks passed at/)).toBeInTheDocument();
  });

  it("shows a neutral checking state, with no verdict and no checks line, while not ready", () => {
    const { container } = view([], { ready: false });
    expect(screen.getByRole("heading", { name: "Checking your AVADO…" })).toBeInTheDocument();
    expect(screen.queryByText(/checks passed/)).not.toBeInTheDocument();
    expect(container.querySelector("[data-level]")).toBeNull();
  });

  it("Check again shows that it checks, until the checks have run", () => {
    const onRefresh = vi.fn();
    const { rerender } = view([], { onRefresh });
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Checking…" })).toBeDisabled();
    rerender(element([], { onRefresh, checkedAt: new Date(5000) }));
    expect(screen.getByRole("button", { name: "Check again" })).toBeEnabled();
  });

  it("Check again never stays stuck when no answer comes", () => {
    vi.useFakeTimers();
    view([]);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    act(() => vi.advanceTimersByTime(6000));
    expect(screen.getByRole("button", { name: "Check again" })).toBeEnabled();
    vi.useRealTimers();
  });
});

describe("the to-do list", () => {
  it("opens the first problem only; a title opens and closes its own explanation", () => {
    view([f("a", "critical"), f("b", "critical")]);
    expect(screen.getByText("why a")).toBeInTheDocument();
    expect(screen.queryByText("why b")).not.toBeInTheDocument();
    expect(title("title a")).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(title("title b"));
    expect(screen.getByText("why b")).toBeInTheDocument();
    fireEvent.click(title("title a"));
    expect(screen.queryByText("why a")).not.toBeInTheDocument();
  });

  it("only the first problem has the filled button", () => {
    view([f("a", "critical", link("Fix a")), f("b", "critical", link("Fix b", "/help"))]);
    expect(screen.getByRole("link", { name: "Fix a" })).toHaveClass("bg-accent");
    expect(screen.getByRole("link", { name: "Fix b" })).not.toHaveClass("bg-accent");
    expect(screen.getByRole("link", { name: "Fix b" })).toHaveAttribute("href", "/help");
  });

  it("a solved problem leaves nothing behind for the next one: that one opens, its button is ready", () => {
    const { rerender } = view([start("x.eth"), start("y.eth", "warning")]);
    fireEvent.click(within(screen.getAllByTestId("todo-row")[0]).getByRole("button", { name: "Start it" }));
    expect(runFixAction).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Starting…" })).toBeDisabled();
    rerender(element([start("y.eth", "warning")]));
    expect(screen.getByText("why app-stopped:y.eth")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start it" })).toBeEnabled();
  });

  it("shows six problems and a link to the rest; one more than six is simply shown", () => {
    const findings = "abcdefgh".split("").map(id => f(id, "warning"));
    const { unmount } = view(findings);
    expect(screen.getAllByTestId("todo-row")).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: "Show 2 more" }));
    expect(screen.getAllByTestId("todo-row")).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(screen.getAllByTestId("todo-row")).toHaveLength(6);
    unmount();
    view(findings.slice(0, 7));
    expect(screen.getAllByTestId("todo-row")).toHaveLength(7);
  });

  it("suggestions come after the problems, closed, under their own heading", () => {
    view([f("a", "warning"), f("tip", "info")]);
    const heading = screen.getByRole("heading", { name: "Suggestions" });
    const after = node => Boolean(heading.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(after(title("title tip"))).toBe(true);
    expect(after(title("title a"))).toBe(false);
    expect(screen.queryByText("why tip")).not.toBeInTheDocument();
  });

  it("a fix that is a list of steps: its button opens them", () => {
    view([f("a", "critical"), f("b", "warning", { fix: { kind: "steps", label: "What to check" }, steps: ["Look at the cable."] })]);
    expect(screen.queryByText("Look at the cable.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "What to check" }));
    expect(screen.getByText("Look at the cable.")).toBeInTheDocument();
  });

  it("technical detail only in Advanced, unless it is plain enough", () => {
    const technical = f("a", "critical", { detail: "slot 12345" });
    const { unmount } = view([technical]);
    expect(screen.queryByText("slot 12345")).not.toBeInTheDocument();
    unmount();
    const plain = view([{ ...technical, detailInSimple: true }]);
    expect(screen.getByText("slot 12345")).toBeInTheDocument();
    plain.unmount();
    mode.isAdvanced = true;
    view([technical]);
    expect(screen.getByText("slot 12345")).toBeInTheDocument();
  });

  it("Read more is an https link to a new tab, never anything else", () => {
    const { unmount } = view([f("a", "critical", { learnMore: "https://docs.ava.do/" })]);
    expect(screen.getByRole("link", { name: "Read more" })).toHaveAttribute("rel", "noopener noreferrer");
    unmount();
    view([f("a", "critical", { learnMore: "javascript:alert(1)" })]);
    expect(screen.queryByRole("link", { name: "Read more" })).not.toBeInTheDocument();
  });

  it("an IPFS reset keeps its own button and progress", () => {
    view([f("ipfs-restarting", "critical", { fix: { kind: "action", action: "resetIpfsData", label: "x" } })]);
    expect(screen.getByRole("button", { name: "Reset IPFS storage" })).toBeInTheDocument();
    expect(screen.getByText("reset status")).toBeInTheDocument();
  });
});

describe("stopped apps", () => {
  const NIMBUS = "nimbus.avado.dnp.dappnode.eth";
  const TEKU = "teku.avado.dnp.dappnode.eth";
  const NETHERMIND = "avado-dnp-nethermind.public.dappnode.eth";

  it("several are one entry; each is started on its own and there is no button for all", () => {
    view([f("a", "critical"), start(NIMBUS), start(NETHERMIND)]);
    expect(screen.queryByRole("button", { name: /Start it/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Choose what to start" }));
    expect(screen.getByRole("button", { name: "Choose what to start" })).toHaveAttribute("aria-expanded", "true");
    const buttons = screen.getAllByRole("button", { name: /^Start it: / });
    expect(buttons.map(b => b.getAttribute("aria-label"))).toEqual(["Start it: Nimbus", "Start it: Nethermind"]);
    expect(screen.queryByRole("button", { name: /all/i })).not.toBeInTheDocument();
    fireEvent.click(buttons[1]);
    expect(runFixAction).toHaveBeenCalledTimes(1);
    expect(runFixAction.mock.calls[0][0].appId).toBe(NETHERMIND);
    expect(screen.queryByText(/gets slashed/)).not.toBeInTheDocument();
  });

  it("two that can hold the same keys: says to start only one", () => {
    view([start(NIMBUS), start(TEKU)]);
    expect(screen.getByText(/Start only the one your validators are in/)).toBeInTheDocument();
  });

  it("each app: its logs, and one at a time put away as stopped on purpose, where that is allowed", () => {
    const secondary = { kind: "link", to: "/packages/x/logs", label: "See why in the logs" };
    view([{ ...start(NIMBUS), secondary, dismissKey: "nimbus@1" }, { ...start(NETHERMIND), secondary }]);
    expect(screen.getAllByRole("link", { name: /^Logs: / })).toHaveLength(2);
    // Nethermind has no dismissKey: a running client needs it
    fireEvent.click(screen.getByRole("button", { name: /I stopped it on purpose/ }));
    expect(health.current.dismiss.mock.calls).toEqual([["nimbus@1"]]);
    // A slip can be taken back
    const [content] = toast.mock.calls[0];
    render(content);
    expect(screen.getByText("Hidden on Home: Nimbus is stopped")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(health.current.undismiss).toHaveBeenCalledWith("nimbus@1");
  });

  it("an app whose keys may run in another app keeps its own entry and warning", () => {
    const careful = { ...start(TEKU), why: "Start it only if they were not moved to Nimbus", ...link("Open the app") };
    view([careful, start(NETHERMIND), start("geth.eth")]);
    expect(screen.getByText(/Start it only if they were not moved to Nimbus/)).toBeInTheDocument();
    expect(title("Teku is stopped")).toBeInTheDocument();
    expect(title("2 staking apps are stopped")).toBeInTheDocument();
  });
});

describe("Priority Care prompt", () => {
  const view = (findings, packages) => render(element(findings, { packages, checksPassed: 3 }));

  beforeEach(() => localStorage.clear());

  it("shows once, below everything else, when a finding is a real problem", () => {
    const findings = [f("app-stopped:teku.avado.dnp.dappnode.eth", "critical"), f("disk-high", "critical"), f("updates-available", "warning")];
    view(findings, []);
    const prompts = screen.getAllByText(/Priority Care watches your AVADO for you/);
    expect(prompts).toHaveLength(1);
    expect(screen.getByRole("link", { name: "See Priority Care" })).toHaveAttribute("href", "/priority");
    // Below the last finding row and the "other checks passed" line.
    const after = node => Boolean(node.compareDocumentPosition(prompts[0]) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(after(title("title updates-available"))).toBe(true);
    expect(after(screen.getByText(/3 other checks passed/))).toBe(true);
  });

  it("does not show for findings that are only information, or when AVADO Care is installed", () => {
    const calm = view([f("updates-available", "warning"), f("no-upnp", "info")], []);
    expect(screen.queryByText(/Priority Care/)).not.toBeInTheDocument();
    calm.unmount();
    view([f("disk-high", "critical")], [{ name: "care.avado.dnp.dappnode.eth" }]);
    expect(screen.queryByText(/Priority Care/)).not.toBeInTheDocument();
  });

  it("does not show while healthy or still checking", () => {
    const healthy = render(<MemoryRouter><VerdictView verdict={{ level: "ok", label: "All good" }} findings={[]} packages={[]} checkedAt={new Date(0)} onRefresh={() => {}} /></MemoryRouter>);
    expect(screen.queryByText(/Priority Care/)).not.toBeInTheDocument();
    healthy.unmount();
    render(<MemoryRouter><VerdictView ready={false} verdict={{ level: "critical", label: "Action required" }} findings={[f("disk-high", "critical")]} packages={[]} checkedAt={new Date(0)} onRefresh={() => {}} /></MemoryRouter>);
    expect(screen.queryByText(/Priority Care/)).not.toBeInTheDocument();
  });

  it('"Not now" puts it away', () => {
    view([f("disk-high", "critical")], []);
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByText(/Priority Care/)).not.toBeInTheDocument();
    expect(Number(localStorage.getItem("avado.carePromptHiddenUntil"))).toBeGreaterThan(Date.now());
  });

  it("reads the installed packages from the health context", () => {
    health.current = {
      dismiss: vi.fn(),
      verdict: { level: "critical", label: "Action required" },
      findings: [f("disk-high", "critical")],
      checkedAt: new Date(0),
      refresh: () => {},
      checksPassed: 3,
      ready: true,
      packages: [{ name: "care.avado.dnp.dappnode.eth" }],
    };
    const withCare = render(<MemoryRouter><VerdictPanel /></MemoryRouter>);
    expect(screen.queryByText(/Priority Care/)).not.toBeInTheDocument();
    withCare.unmount();
    health.current = { ...health.current, packages: [] };
    render(<MemoryRouter><VerdictPanel /></MemoryRouter>);
    expect(screen.getByText(/Priority Care watches your AVADO for you/)).toBeInTheDocument();
  });
});

describe("Hiding tips", () => {
  const tip = { id: "remote-access-missing", severity: "info", topic: "access", title: "Remote access", dismissable: true, dismissKey: "remote-access-missing" };
  const twoApps = { id: "two-validator-clients:mainnet", severity: "warning", topic: "setup", title: "Nimbus and Teku are both installed", dismissable: true, dismissKey: "two-validator-clients:mainnet" };

  it("Home offers Hide on what can be hidden, and on nothing else", () => {
    view([twoApps, f("disk-high", "warning"), tip]);
    fireEvent.click(title("title disk-high"));
    fireEvent.click(title("Remote access"));
    const hide = screen.getAllByRole("button", { name: "Hide this" });
    expect(hide).toHaveLength(2);
    hide.forEach(b => fireEvent.click(b));
    expect(health.current.dismiss.mock.calls).toEqual([[twoApps.id], [tip.id]]);
  });

  it("adds no 'Show hidden' link, even with a hidden tip or warning still firing", () => {
    health.current = {
      verdict: { level: "ok", label: "All good" },
      findings: [],
      allFindings: [tip, twoApps],
      checkedAt: new Date(0),
      refresh: () => {},
      checksPassed: 12,
      ready: true,
      undismissAll: vi.fn(),
    };
    render(<MemoryRouter><VerdictPanel /></MemoryRouter>);
    expect(screen.getByText(/12 checks passed/)).toBeInTheDocument();
    expect(screen.queryByText(/hidden/i)).not.toBeInTheDocument();
    expect(health.current.undismissAll).not.toHaveBeenCalled();
  });
});
