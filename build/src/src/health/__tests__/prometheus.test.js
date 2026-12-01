import { fetchMetrics, fetchDiskTrend, fetchBeforeStop, QUERIES, DISK_QUERIES, DISK_SERIES, BEFORE_STOP_QUERIES, BEFORE_STOP_STEP_S, BEFORE_STOP_WINDOW_S, LAST_SEEN_QUERY, PROMETHEUS_BASES, resetPrometheusBase } from "health/prometheus";

const ok = result => ({ ok: true, json: async () => ({ status: "success", data: { resultType: "vector", result } }) });
const httpError = () => ({ ok: false, json: async () => ({}) });
const sample = (client, network, value) => ({ metric: { client, network, job: client }, value: [1790103551, String(value)] });

const QUERY_COUNT = Object.keys(QUERIES).length;
const isProxyUrl = url => url.startsWith(PROMETHEUS_BASES[0]);
const isDirectUrl = url => url.startsWith(PROMETHEUS_BASES[1]);

beforeEach(() => {
  resetPrometheusBase();
});

describe("fetchMetrics", () => {
  it("queries every metric through the same-origin proxy by default and normalises samples", async () => {
    const fetchImpl = vi.fn(async url => {
      expect(isProxyUrl(url)).toBe(true);
      if (url.includes(encodeURIComponent(QUERIES.headSlot))) return ok([sample("nimbus", "mainnet", 15273292)]);
      if (url.includes(encodeURIComponent(QUERIES.peers))) return ok([sample("nimbus", "mainnet", 16)]);
      return ok([]);
    });
    const m = await fetchMetrics(fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(QUERY_COUNT);
    expect(m.headSlot).toEqual([{ client: "nimbus", network: "mainnet", value: 15273292 }]);
    expect(m.peers[0].value).toBe(16);
    expect(m.attesterMiss).toEqual([]);
  });

  it("falls back to querying Prometheus directly when the proxy is unreachable", async () => {
    const fetchImpl = vi.fn(async url => {
      if (isProxyUrl(url)) return httpError(); // e.g. nginx 502
      expect(isDirectUrl(url)).toBe(true);
      return ok([sample("nimbus", "mainnet", 42)]);
    });
    const m = await fetchMetrics(fetchImpl);
    // Every query attempts the proxy first, then falls back to direct.
    expect(fetchImpl).toHaveBeenCalledTimes(QUERY_COUNT * 2);
    expect(m.headSlot).toEqual([{ client: "nimbus", network: "mainnet", value: 42 }]);
  });

  it("falls back to direct when the proxy throws a network error, not just an HTTP error", async () => {
    const fetchImpl = vi.fn(async url => {
      if (isProxyUrl(url)) throw TypeError("Failed to fetch");
      return ok([sample("nimbus", "mainnet", 7)]);
    });
    const m = await fetchMetrics(fetchImpl);
    expect(m.peers[0].value).toBe(7);
  });

  it("remembers the working base and tries it first on the next call", async () => {
    let proxyCalls = 0;
    const fetchImpl = vi.fn(async url => {
      if (isProxyUrl(url)) {
        proxyCalls++;
        return httpError();
      }
      return ok([sample("nimbus", "mainnet", 1)]);
    });
    await fetchMetrics(fetchImpl); // proxy fails once per query, falls back and remembers direct
    proxyCalls = 0;
    fetchImpl.mockClear();
    await fetchMetrics(fetchImpl);
    expect(proxyCalls).toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(QUERY_COUNT);
    for (const [url] of fetchImpl.mock.calls) expect(isDirectUrl(url)).toBe(true);
  });

  it("resetPrometheusBase makes the proxy base be tried first again", async () => {
    const flaky = vi.fn(async url => (isProxyUrl(url) ? httpError() : ok([])));
    await fetchMetrics(flaky); // learns direct works
    resetPrometheusBase();
    const fetchImpl = vi.fn(async url => {
      expect(isProxyUrl(url)).toBe(true);
      return ok([]);
    });
    await fetchMetrics(fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(QUERY_COUNT);
  });

  it("one failing query does not take down the others: its key is null", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchImpl = vi.fn(async url => {
      if (url.includes(encodeURIComponent(QUERIES.peers))) return httpError(); // fails on both bases
      if (url.includes(encodeURIComponent(QUERIES.headSlot))) return ok([sample("nimbus", "mainnet", 15273292)]);
      return ok([]);
    });
    const m = await fetchMetrics(fetchImpl);
    expect(m).not.toBeNull();
    expect(m.peers).toBeNull();
    expect(m.headSlot).toEqual([{ client: "nimbus", network: "mainnet", value: 15273292 }]);
    expect(m.attesterMiss).toEqual([]);
    expect(m.attesterHit).toEqual([]);
    expect(Object.keys(m).sort()).toEqual(Object.keys(QUERIES).sort());
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("peers"));
    warn.mockRestore();
  });

  it("fetchMetrics returns null when every base fails", async () => {
    expect(await fetchMetrics(async () => { throw TypeError("Failed to fetch"); })).toBeNull();
    expect(await fetchMetrics(async () => httpError())).toBeNull();
    expect(await fetchMetrics(async () => ({ ok: true, json: async () => ({ status: "error", error: "bad" }) }))).toBeNull();
  });

  it("aborts a hung query after 10s per base (via AbortController) instead of hanging forever", async () => {
    vi.useFakeTimers();
    try {
      // Never resolves on its own; only settles (by rejecting) once the
      // AbortController's signal fires, exactly like a real fetch() would.
      // Both the proxy and direct attempts hang, so this exercises both
      // per-base timeouts before fetchMetrics gives up.
      const fetchImpl = vi.fn(
        (url, { signal } = {}) =>
          new Promise((resolve, reject) => {
            signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
          })
      );
      const pending = fetchMetrics(fetchImpl);
      await vi.advanceTimersByTimeAsync(20000);
      expect(await pending).toBeNull();
      expect(fetchImpl.mock.calls.length).toBe(QUERY_COUNT * 2);
      for (const call of fetchImpl.mock.calls) expect(call[1].signal.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("fetchDiskTrend", () => {
  // An aggregated answer: one sample with no labels.
  const scalar = value => ok([{ metric: {}, value: [1790432127.69, String(value)] }]);
  const DISK_COUNT = Object.keys(DISK_QUERIES).length;
  const isDiskQuery = url => url.includes("node_filesystem_avail_bytes");
  // Test box numbers, 2026-09-26 14:15 UTC (node-exporter 0.0.3, 3 days of data).
  const BOX = {
    free: 3670755098624,
    slope7d: -116708.24767425397,
    slope2d: -27224.815493410486,
    slopeHourly: -23428.052247141637,
    slopeRecent: -55.868391116237945,
    hoursOfData: 75,
  };
  const answerFor = url => {
    const key = Object.keys(DISK_QUERIES).find(k => url.includes(encodeURIComponent(DISK_QUERIES[k])));
    return key ? scalar(BOX[key]) : ok([]);
  };

  it("reads each disk query as one number", async () => {
    const fetchImpl = vi.fn(async url => answerFor(url));
    expect(await fetchDiskTrend(fetchImpl)).toEqual(BOX);
    expect(fetchImpl).toHaveBeenCalledTimes(DISK_COUNT);
    for (const [url] of fetchImpl.mock.calls) expect(isDiskQuery(url)).toBe(true);
  });

  it("the disk queries are separate from the chain metrics: fetchMetrics never asks for them", async () => {
    const fetchImpl = vi.fn(async () => ok([]));
    await fetchMetrics(fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(QUERY_COUNT);
    for (const [url] of fetchImpl.mock.calls) expect(isDiskQuery(url)).toBe(false);
    for (const q of Object.values(DISK_QUERIES)) expect(Object.values(QUERIES)).not.toContain(q);
  });

  it("reads the host root on new (mountpoint /) and old (/host) node-exporter, never tmpfs, overlay or the EFI partition", () => {
    expect(DISK_SERIES).toContain('mountpoint=~"/|/host"');
    expect(DISK_SERIES).toContain('fstype!~"tmpfs|overlay|vfat"');
    for (const q of Object.values(DISK_QUERIES)) expect(q).toContain(DISK_SERIES);
  });

  it("an empty answer (no node-exporter yet) or a non-number is null", async () => {
    const fetchImpl = vi.fn(async url =>
      url.includes(encodeURIComponent(DISK_QUERIES.free)) ? scalar("NaN") : url.includes(encodeURIComponent(DISK_QUERIES.slope2d)) ? scalar("+Inf") : ok([])
    );
    expect(await fetchDiskTrend(fetchImpl)).toEqual({
      free: null,
      slope7d: null,
      slope2d: null,
      slopeHourly: null,
      slopeRecent: null,
      hoursOfData: null,
    });
  });

  it("the recent pace is the median of the last 12 hourly slopes (one clean-up doesn't move it)", () => {
    expect(DISK_QUERIES.slopeRecent).toBe(`min(quantile_over_time(0.5, deriv(${DISK_SERIES}[1h])[12h:1h]))`);
  });

  it("one failing disk query makes the whole read fail, so the caller keeps its last complete one", async () => {
    // The forecast needs every number together: a lost slope would read as
    // "no forecast", a lost hour count as "still collecting".
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const key of Object.keys(DISK_QUERIES)) {
      const fetchImpl = vi.fn(async url => (url.includes(encodeURIComponent(DISK_QUERIES[key])) ? httpError() : answerFor(url)));
      expect(await fetchDiskTrend(fetchImpl)).toBeNull();
      expect(warn).toHaveBeenLastCalledWith(expect.stringContaining(`(${key})`));
    }
    warn.mockRestore();
  });

  it("is null when Prometheus can't be reached at all", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await fetchDiskTrend(async () => { throw TypeError("Failed to fetch"); })).toBeNull();
    expect(await fetchDiskTrend(async () => httpError())).toBeNull();
    warn.mockRestore();
  });
});

describe("fetchBeforeStop (the 2 hours before the boot before this one stopped)", () => {
  const BOOT = "2026-11-30T20:39:50.000Z";
  const BOOT_S = Date.parse(BOOT) / 1000;
  const JOURNAL_END = "2026-11-30T20:33:44.000Z";
  const LAST_SEEN_S = Date.parse("2026-11-30T20:34:30.000Z") / 1000;
  const parse = url => {
    const u = new URL(url, "http://my.ava.do");
    return { endpoint: u.pathname.split("/").pop(), params: Object.fromEntries(u.searchParams) };
  };
  const matrix = values => ({ ok: true, json: async () => ({ status: "success", data: { resultType: "matrix", result: values ? [{ metric: {}, values }] : [] } }) });
  const vector = v => ({ ok: true, json: async () => ({ status: "success", data: { resultType: "vector", result: v === null ? [] : [{ metric: {}, value: [BOOT_S, String(v)] }] } }) });
  // Every query answers value(key, i) at row i, or nothing where it is null
  const prometheus = (lastSeen, value) =>
    vi.fn(async url => {
      const { endpoint, params } = parse(url);
      if (endpoint === "query") {
        expect(params.query).toBe(LAST_SEEN_QUERY);
        expect(Number(params.time)).toBe(BOOT_S);
        return vector(lastSeen);
      }
      expect(endpoint).toBe("query_range");
      const key = Object.keys(BEFORE_STOP_QUERIES).find(k => BEFORE_STOP_QUERIES[k] === params.query);
      expect(key).toBeTruthy();
      expect(Number(params.step)).toBe(BEFORE_STOP_STEP_S);
      expect(Number(params.end) - Number(params.start)).toBe(BEFORE_STOP_WINDOW_S);
      const values = [];
      for (let t = Number(params.start), i = 0; t <= Number(params.end) + 0.001; t += BEFORE_STOP_STEP_S, i++) {
        const v = value(key, i);
        if (v !== null) values.push([t, String(v)]);
      }
      return matrix(values);
    });

  it("ends at the last scrape before this boot and gives one row every 5 minutes", async () => {
    const fetchImpl = prometheus(LAST_SEEN_S, (key, i) => (key === "load" ? i : key === "memFree" ? 50 : 1));
    const r = await fetchBeforeStop({ bootedAt: BOOT, endedAt: JOURNAL_END }, fetchImpl);
    expect(r.lastSeen).toBe("2026-11-30T20:34:30.000Z");
    expect(r.rows).toHaveLength(BEFORE_STOP_WINDOW_S / BEFORE_STOP_STEP_S + 1);
    expect(r.rows[0].t).toBe("2026-11-30T18:34:30.000Z");
    expect(r.rows[r.rows.length - 1]).toMatchObject({ t: "2026-11-30T20:34:30.000Z", load: 24, memFree: 50, netOut: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(1 + Object.keys(BEFORE_STOP_QUERIES).length);
  });

  it("a time with no data is null (the box was off, or Prometheus wasn't running)", async () => {
    const fetchImpl = prometheus(LAST_SEEN_S, (key, i) => (i >= 10 && i < 20 ? null : 3));
    const r = await fetchBeforeStop({ bootedAt: BOOT, endedAt: JOURNAL_END }, fetchImpl);
    expect(r.rows[9].load).toBe(3);
    expect(r.rows[10]).toMatchObject({ load: null, cpuBusy: null, hottest: null });
    expect(r.rows[20].load).toBe(3);
  });

  it("no record of the box before this boot: the rows end where the journal ends", async () => {
    const fetchImpl = prometheus(null, () => null);
    const r = await fetchBeforeStop({ bootedAt: BOOT, endedAt: JOURNAL_END }, fetchImpl);
    expect(r.lastSeen).toBeNull();
    expect(r.rows[r.rows.length - 1]).toMatchObject({ t: JOURNAL_END, load: null });
  });

  it("nothing to look at without this boot's start, or without any end", async () => {
    const fetchImpl = prometheus(null, () => null);
    expect(await fetchBeforeStop({ bootedAt: null, endedAt: JOURNAL_END }, fetchImpl)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await fetchBeforeStop({ bootedAt: BOOT, endedAt: null }, fetchImpl)).toBeNull();
  });

  it("throws when Prometheus doesn't answer either way", async () => {
    const fetchImpl = vi.fn(async () => httpError());
    await expect(fetchBeforeStop({ bootedAt: BOOT, endedAt: JOURNAL_END }, fetchImpl)).rejects.toThrow("Prometheus HTTP error");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
