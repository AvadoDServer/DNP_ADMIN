import { render, screen, waitFor } from "@testing-library/react";
import SetupFrame from "../SetupFrame";
import { secureTwin } from "utils/boxUrls";

const realLocation = window.location;
const openedOn = href => {
  const { protocol, host, hostname, origin } = new URL(href);
  Object.defineProperty(window, "location", { configurable: true, value: { protocol, host, hostname, origin, hash: "" } });
};
const frame = () => document.querySelector("iframe");

afterEach(() => {
  Object.defineProperty(window, "location", { configurable: true, value: realLocation });
  vi.unstubAllGlobals();
});

describe("secureTwin: the https address of an app page", () => {
  it("only for pages of this box on their usual ports", () => {
    expect(secureTwin("http://teku.my.ava.do")).toBe("https://teku.my.ava.do/");
    expect(secureTwin("http://remoteconnect.my.ava.do/?theme=dark")).toBe("https://remoteconnect.my.ava.do/?theme=dark");
    expect(secureTwin("http://eth2validator.my.ava.do:81")).toBe("https://eth2validator.my.ava.do/");
    for (const url of ["http://grafana.my.ava.do:3000", "http://example.com", "http://my.ava.do", "https://teku.my.ava.do", "", null, "nonsense"]) expect(secureTwin(url)).toBeNull();
  });
});

describe("SetupFrame", () => {
  it("http Admin: shows the http page, asks nothing", () => {
    openedOn("http://my.ava.do/");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    render(<SetupFrame url="http://teku.my.ava.do" title="Teku" />);
    expect(frame().getAttribute("src")).toBe("http://teku.my.ava.do");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("https Admin, the app answers on https: shown inside the Admin", async () => {
    openedOn("https://admin.my.ava.do/");
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ type: "opaque" })));
    render(<SetupFrame url="http://teku.my.ava.do" title="Teku" />);
    await waitFor(() => expect(frame()).not.toBeNull());
    expect(frame().getAttribute("src")).toBe("https://teku.my.ava.do/");
  });

  it("https Admin, an older app on http only: opens in its own window, as before", async () => {
    openedOn("https://admin.my.ava.do/");
    const fetch = vi.fn(() => Promise.reject(new TypeError("Failed to fetch")));
    vi.stubGlobal("fetch", fetch);
    render(<SetupFrame url="http://teku.my.ava.do" title="Teku" />);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("https://teku.my.ava.do/", expect.objectContaining({ mode: "no-cors" })));
    expect(frame()).toBeNull();
    expect(screen.getByText("Open Teku").closest("a").getAttribute("href")).toBe("http://teku.my.ava.do");
  });

  it("https Admin, an app on another port: not asked, opens in its own window", () => {
    openedOn("https://admin.my.ava.do/");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    render(<SetupFrame url="http://grafana.my.ava.do:3000" title="Grafana" />);
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByText("Open Grafana")).toBeTruthy();
  });
});
