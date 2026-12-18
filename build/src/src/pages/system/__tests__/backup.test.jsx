import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { passphraseProblem, errorText, jobText, humanSize, notBackedUp, warningTexts, OLD_CORE_TEXT, LOST_TEXT, FAILED_TEXT } from "pages/system/backupApi";
import { BackupPanel, BackupPage, RestoreCard } from "pages/system/components/Backup";
import { canBackup, backupNeedsUpdate } from "health/clients";

const { state, api } = vi.hoisted(() => ({
  state: { packages: [], versionData: null },
  api: {
    backupStatus: vi.fn(),
    backupTargets: vi.fn(),
    backupSetup: vi.fn(),
    backupOptions: vi.fn(),
    backupNow: vi.fn(),
    backupFind: vi.fn(),
    backupRestore: vi.fn()
  }
}));
vi.mock("react-redux", () => ({ useSelector: selector => selector() }));
vi.mock("services/dnpInstalled/selectors", () => ({ getDnpInstalled: () => state.packages }));
vi.mock("services/dappnodeStatus/selectors", () => ({ getDappmanagerVersionData: () => state.versionData }));
vi.mock("API/rpcMethods", () => ({ default: api }));

const core = version => [{ name: "dappmanager.dnp.dappnode.eth", version, isCore: true }];
const disk = { id: "64B2-1A2F", name: "SanDisk Ultra Fit", size: 64e9, fsName: "exFAT", usable: true };
const vw = {
  name: "vaultwarden.avado.dnp.dappnode.eth",
  title: "Vaultwarden",
  included: true,
  includeLarge: false,
  validator: false,
  hasLarge: false,
  items: [{ name: "data", label: "Passwords, accounts and settings", included: true, found: true }]
};
const teku = { ...vw, name: "teku.avado.dnp.dappnode.eth", title: "Teku", validator: true, items: [{ name: "validator", validator: true, included: true }] };
const notSetUp = { setUp: false, target: null, weekly: false, apps: [vw], last: null, job: null };
const setUp = {
  ...notSetUp,
  setUp: true,
  weekly: true,
  target: { type: "usb", ...disk },
  last: { ok: true, at: "2026-11-05T09:00:00Z", endedAt: "2026-11-05T09:01:00Z", apps: [{ name: vw.name, title: "Vaultwarden", ok: true, bytes: 3e6 }] }
};

beforeEach(() => {
  localStorage.clear();
  state.packages = [...core("10.0.58"), { name: vw.name }, { name: teku.name }];
  Object.values(api).forEach(f => f.mockReset());
  api.backupTargets.mockResolvedValue({ disks: [disk] });
});

const wrap = ui => render(<MemoryRouter>{ui}</MemoryRouter>);
const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("backup rules", () => {
  it("matches the DAPPMANAGER's passphrase rules", () => {
    expect(passphraseProblem("")).toBe("Type a passphrase.");
    expect(passphraseProblem("short")).toMatch(/at least 10/);
    expect(passphraseProblem("two\nlines here")).toMatch(/line breaks/);
    expect(passphraseProblem("correct horse battery")).toBe(null);
  });
  it("plain errors", () => {
    expect(errorText(Error("The passphrase is wrong."))).toBe("The passphrase is wrong.");
    expect(errorText(Error("wamp.error.no_such_procedure"))).toBe(OLD_CORE_TEXT);
    expect(errorText(Error("Connection is not open"))).toBe(LOST_TEXT);
    expect(errorText(Error("TypeError: x"))).toBe(FAILED_TEXT);
  });
  it("needs DAPPMANAGER 10.0.58", () => {
    expect(canBackup(core("10.0.57"))).toBe(false);
    expect(canBackup(core("10.0.58"))).toBe(true);
    expect(backupNeedsUpdate(core("10.0.54"))).toBe(true);
    expect(backupNeedsUpdate([])).toBe(false);
  });
  it("job and size texts", () => {
    expect(jobText({ kind: "backup", step: "app", current: vw.name, n: 1, total: 2 }, [vw])).toBe("Backing up Vaultwarden (1 of 2)…");
    expect(jobText({ kind: "restore", step: "stopping" })).toBe("Stopping the apps…");
    expect(humanSize(3e9)).toBe("3.0 GB");
  });
});

describe("Backup page", () => {
  it("an old core says to update first and makes no call", () => {
    state.packages = core("10.0.57");
    wrap(<BackupPage />);
    expect(screen.getByText(/needs an update before it can make backups/)).toBeInTheDocument();
    expect(api.backupStatus).not.toHaveBeenCalled();
  });

  it("first time: disk, passphrase twice, written down, Back up now", async () => {
    api.backupStatus.mockResolvedValue(notSetUp);
    api.backupSetup.mockResolvedValue(setUp);
    api.backupNow.mockResolvedValue({ started: true });
    wrap(<BackupPanel pollMs={50} />);
    expect(await screen.findByText("SanDisk Ultra Fit")).toBeInTheDocument();
    expect(screen.getByText(/only key to your backups/)).toBeInTheDocument();
    fill("Passphrase", "correct horse battery");
    fill("Passphrase again", "correct horse battery");
    fireEvent.click(screen.getByRole("button", { name: "Back up now" }));
    expect(await screen.findByText("Write the passphrase down first.")).toBeInTheDocument();
    expect(api.backupSetup).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("I wrote the passphrase down and keep it safe."));
    fireEvent.click(screen.getByRole("button", { name: "Back up now" }));
    await waitFor(() => expect(api.backupNow).toHaveBeenCalled());
    expect(api.backupSetup).toHaveBeenCalledWith({ target: { type: "usb", id: disk.id }, passphrase: "correct horse battery", weekly: true });
  });

  it("no disk: says to plug one in", async () => {
    api.backupStatus.mockResolvedValue(notSetUp);
    api.backupTargets.mockResolvedValue({ disks: [] });
    wrap(<BackupPanel pollMs={50} />);
    expect(await screen.findByText(/No USB disk found/)).toBeInTheDocument();
  });

  it("set up: last backup, Back up now, Every week, Restore; main view stays short", async () => {
    api.backupStatus.mockResolvedValue(setUp);
    const { container } = wrap(<BackupPanel pollMs={50} />);
    expect(await screen.findByText(/Last backup/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Restore" })).toBeInTheDocument();
    const words = container.textContent.split(/\s+/).filter(Boolean).length;
    expect(words).toBeLessThan(120);
  });

  it("shows the progress while a job runs", async () => {
    api.backupStatus.mockResolvedValue({ ...setUp, job: { kind: "backup", step: "app", current: vw.name, n: 1, total: 1, percent: 0.4, done: false } });
    wrap(<BackupPanel pollMs={50} />);
    expect(await screen.findByText("Backing up Vaultwarden…")).toBeInTheDocument();
  });
});

describe("Restore", () => {
  const found = {
    backups: [
      {
        repo: "avado-1234abcd",
        boxName: "AVADO",
        thisBox: false,
        runs: [
          {
            id: "20261105t090000",
            at: "2026-11-05T09:00:00Z",
            apps: [
              { name: vw.name, title: "Vaultwarden", items: ["settings", "data"], bytes: 3e6 },
              { name: teku.name, title: "Teku", items: ["settings", "validator"], bytes: 1e5 },
              { name: "immich.avado.dnp.dappnode.eth", title: "Immich", items: ["settings", "database"] }
            ]
          }
        ]
      }
    ]
  };

  it("pick, passphrase, choose; validator keys need the confirmation; missing apps link to the store", async () => {
    api.backupFind.mockResolvedValue(found);
    api.backupRestore.mockResolvedValue({ started: true });
    const onStarted = vi.fn();
    wrap(<RestoreCard status={{ ...setUp, apps: [vw, teku] }} installedNames={new Set([vw.name, teku.name])} onClose={() => {}} onStarted={onStarted} />);
    fireEvent.click(await screen.findByRole("button", { name: "Show backups" }));
    fireEvent.click(await screen.findByText(/Another AVADO|AVADO ·/));
    expect(screen.getByText("install it first")).toBeInTheDocument();
    fill("Passphrase", "correct horse battery");
    // Teku is not ticked by default; tick it
    fireEvent.click(screen.getByLabelText(/^Teku/));
    expect(screen.getByText(/never run them in two places/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(await screen.findByText(/Confirm the sentence about validator keys/)).toBeInTheDocument();
    expect(api.backupRestore).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText(/The old AVADO is switched off/));
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(onStarted).toHaveBeenCalled());
    expect(api.backupRestore).toHaveBeenCalledWith({
      target: { type: "usb", id: disk.id },
      repo: "avado-1234abcd",
      run: "20261105t090000",
      passphrase: "correct horse battery",
      apps: [
        { name: vw.name, items: ["settings", "data"] },
        { name: teku.name, items: ["settings", "validator"] }
      ],
      confirmValidators: true
    });
  });

  it("a wrong passphrase is shown as the DAPPMANAGER says it", async () => {
    api.backupFind.mockResolvedValue(found);
    api.backupRestore.mockRejectedValue(Error("The passphrase is wrong."));
    wrap(<RestoreCard status={setUp} installedNames={new Set([vw.name])} onClose={() => {}} onStarted={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Show backups" }));
    fireEvent.click(await screen.findByText(/AVADO ·/));
    fill("Passphrase", "not it at all");
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(await screen.findByText("The passphrase is wrong.")).toBeInTheDocument();
  });
});

describe("What the last backup left out", () => {
  const app = (name, title) => ({ name, manifest: { title } });
  const RP = app("rocketpool.avado.dnp.dappnode.eth", "Rocket Pool");
  const QTUM = app("qtum.avado.dnp.dappnode.eth", "Qtum");
  const GETH = app("ethchain-geth.public.dappnode.eth", "Geth");
  const MEV = app("mevboost.avado.dnp.dappnode.eth", "MEV-Boost");

  it("lists the installed apps a backup does not cover; core packages never", () => {
    const r = notBackedUp([...core("10.0.69"), RP, { name: vw.name }, QTUM, GETH, MEV], [vw]);
    expect(r.missing).toEqual(["Rocket Pool", "Qtum"]);
    // nothing of the owner's to lose: these download their data again
    expect(r.refills).toEqual(["Geth", "MEV-Boost"]);
  });

  it("does not warn about a wallet in Priority Care's app or Tailscale: they have none", () => {
    const r = notBackedUp([app("care.avado.dnp.dappnode.eth", "Avado Care"), app("tailscale.avado.dnp.dappnode.eth", "Tailscale"), QTUM], [teku]);
    expect(r.missing).toEqual(["Qtum"]);
    expect(r.refills).toEqual(["Avado Care", "Tailscale"]);
  });

  it("an app the owner switched off, and large items left out", () => {
    const immich = { ...vw, name: "immich.avado.dnp.dappnode.eth", title: "Immich", hasLarge: true, items: [{ name: "database", included: true }, { name: "library", label: "Photos and videos", large: true, included: false }] };
    const r = notBackedUp([app(teku.name, "Teku"), app(immich.name, "Immich")], [{ ...teku, included: false }, immich]);
    expect(r.off).toEqual(["Teku"]);
    expect(r.missing).toEqual([]);
    expect(r.large).toEqual(["Photos and videos (Immich)"]);
  });

  it("says nothing when the core could not list its apps", () => {
    // status.apps is [] when Docker did not answer; Teku is always in it otherwise
    expect(notBackedUp([app(teku.name, "Teku"), RP], [])).toEqual({ missing: [], refills: [], off: [], large: [] });
    expect(notBackedUp([RP], []).missing).toEqual(["Rocket Pool"]);
    expect(notBackedUp(undefined, undefined).missing).toEqual([]);
  });

  it("turns the core's warnings into sentences", () => {
    const apps = [{ ...teku, items: [{ name: "validator", label: "Validator keys, slashing protection and settings" }] }];
    const of = warnings => warningTexts([{ name: teku.name, title: "Teku", ok: true, warnings }], apps);
    expect(of(["validator: nothing to back up yet"])).toEqual([{ tone: "info", text: "Teku had nothing to save yet for: Validator keys, slashing protection and settings." }]);
    expect(of(["some files could not be read"])).toEqual([{ tone: "warning", text: "Some files of Teku could not be read, so its backup is not complete. Back up again. If this stays, ask AVADO support for help." }]);
    expect(of(["settings: not in this backup"])[0].text).toBe("Teku: this backup has no copy of: Settings.");
    expect(of(["validator: no place to restore to"])[0].text).toBe("Teku: this version of the app has no place for: Validator keys, slashing protection and settings. That part was not restored.");
    expect(of(["something new"])).toEqual([{ tone: "warning", text: "Teku: something new" }]);
    expect(of(undefined)).toEqual([]);
    expect(of("not a list")).toEqual([]);
  });

  it("the page shows both, next to the last backup", async () => {
    state.packages = [...core("10.0.69"), { name: vw.name }, RP, QTUM, GETH];
    api.backupStatus.mockResolvedValue({ ...setUp, last: { ...setUp.last, apps: [{ ...setUp.last.apps[0], warnings: ["some files could not be read"] }] } });
    const { container } = wrap(<BackupPanel pollMs={50} />);
    expect(await screen.findByText(/Last backup/)).toBeInTheDocument();
    expect(screen.getByText(/Some files of Vaultwarden could not be read/)).toBeInTheDocument();
    expect(screen.getByText("Not in the backup: Rocket Pool and Qtum. If they hold a wallet or keys, keep your own copy of those.")).toBeInTheDocument();
    expect(container).not.toHaveTextContent("Geth");
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    expect(screen.getByText("Geth is not in the backup either. It downloads its data again, or is quick to set up again.")).toBeInTheDocument();
  });

  it("an app that failed and one with a warning in the same backup: both are said", async () => {
    api.backupStatus.mockResolvedValue({
      ...setUp,
      last: { ok: false, at: "2026-12-18T09:00:00Z", apps: [{ name: teku.name, title: "Teku", ok: false, error: "The backup was stopped." }, { name: vw.name, title: "Vaultwarden", ok: true, warnings: ["some files could not be read"] }] }
    });
    wrap(<BackupPanel pollMs={50} />);
    expect(await screen.findByText(/did not work: Teku: The backup was stopped/)).toBeInTheDocument();
    expect(screen.getByText(/Some files of Vaultwarden/)).toBeInTheDocument();
  });

  it("before backups are set up it says what they will not cover", async () => {
    state.packages = [...core("10.0.69"), { name: vw.name }, RP];
    api.backupStatus.mockResolvedValue(notSetUp);
    wrap(<BackupPanel pollMs={50} />);
    expect(await screen.findByText(/Not in the backup: Rocket Pool\. If it holds a wallet or keys, keep your own copy of those\./)).toBeInTheDocument();
  });

  it("points at More options for a large item only once the list is there", async () => {
    const immich = { ...vw, name: "immich.avado.dnp.dappnode.eth", title: "Immich", hasLarge: true, items: [{ name: "library", label: "Photos and videos", large: true, included: false }] };
    state.packages = [...core("10.0.69"), { name: immich.name }];
    api.backupStatus.mockResolvedValue({ ...notSetUp, apps: [immich] });
    const { unmount } = wrap(<BackupPanel pollMs={50} />);
    expect(await screen.findByText("Left out because of the size: Photos and videos (Immich). You can add it once backups are set up.")).toBeInTheDocument();
    unmount();
    api.backupStatus.mockResolvedValue({ ...setUp, apps: [immich] });
    wrap(<BackupPanel pollMs={50} />);
    expect(await screen.findByText("Left out because of the size: Photos and videos (Immich). You can add it under More options.")).toBeInTheDocument();
  });

  it("everything covered: no extra line", async () => {
    state.packages = [...core("10.0.69"), { name: vw.name }];
    api.backupStatus.mockResolvedValue(setUp);
    const { container } = wrap(<BackupPanel pollMs={50} />);
    await screen.findByText(/Last backup/);
    expect(container).not.toHaveTextContent(/Not in the backup/);
  });
});

describe("The result of a restore", () => {
  const now = () => new Date().toISOString();
  const REFUSED = "AVADO could not read which validator keys are in this backup. Nothing was restored, because the same key must never run twice. Ask AVADO support for help.";

  it("a refusal without an app list (DAPPMANAGER 10.0.69) is shown, also after a reload", async () => {
    api.backupStatus.mockResolvedValue({ ...setUp, lastRestore: { at: now(), ok: false, error: REFUSED } });
    const { unmount } = wrap(<BackupPanel pollMs={50} />);
    expect(await screen.findByText("The restore did not work")).toBeInTheDocument();
    expect(screen.getByText(REFUSED)).toBeInTheDocument();
    // Done: back to the page, and it stays gone
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(await screen.findByText(/Last backup/)).toBeInTheDocument();
    unmount();
    wrap(<BackupPanel pollMs={50} />);
    expect(await screen.findByText(/Last backup/)).toBeInTheDocument();
    expect(screen.queryByText(REFUSED)).not.toBeInTheDocument();
  });

  it("one app refused: its reason, with the app's name", async () => {
    const error = "1 of these validator keys is also in Prysm validator on this AVADO. Remove it there first: the same key must never run twice.";
    api.backupStatus.mockResolvedValue({ ...setUp, lastRestore: { at: now(), ok: false, apps: [{ name: teku.name, title: "Teku", ok: false, error }], keptStopped: [] } });
    wrap(<BackupPanel pollMs={50} />);
    expect(await screen.findByText(`Teku: ${error}`)).toBeInTheDocument();
    expect(screen.getByText("The restore did not work")).toBeInTheDocument();
  });

  it("some apps restored, some not, with a warning and a validator kept stopped", async () => {
    api.backupStatus.mockResolvedValue({
      ...setUp,
      lastRestore: {
        at: now(), ok: false, keptStopped: [{ name: teku.name, title: "Teku" }],
        apps: [{ name: teku.name, title: "Teku", ok: true, warnings: ["settings: not in this backup"] }, { name: vw.name, title: "Vaultwarden", ok: false, error: "This backup has no copy of this app." }]
      }
    });
    wrap(<BackupPanel pollMs={50} />);
    expect(await screen.findByText("Restore finished with problems")).toBeInTheDocument();
    expect(screen.getByText("Teku: this backup has no copy of: Settings.")).toBeInTheDocument();
    expect(screen.getByText(/Teku is stopped/)).toBeInTheDocument();
  });

  it("an old result is not brought up again", async () => {
    api.backupStatus.mockResolvedValue({ ...setUp, lastRestore: { at: "2026-10-01T09:00:00Z", ok: false, error: REFUSED } });
    wrap(<BackupPanel pollMs={50} />);
    expect(await screen.findByText(/Last backup/)).toBeInTheDocument();
    expect(screen.queryByText(REFUSED)).not.toBeInTheDocument();
  });

  it("a status with nothing but nulls does not crash the page", async () => {
    api.backupStatus.mockResolvedValue({ setUp: true, target: null, weekly: false, apps: null, last: { ok: false, at: null, error: null, apps: null }, lastRestore: { ok: false }, weeklyNote: null, job: null });
    wrap(<BackupPanel pollMs={50} />);
    expect(await screen.findByText("Backups")).toBeInTheDocument();
  });
});
