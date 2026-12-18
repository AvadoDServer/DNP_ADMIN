import { describe, it, expect } from "vitest";
import reducer from "../reducer";
import { updateDnpInstalled } from "../actions";

const app = (name, more = {}) => ({
  id: `id-${name}`,
  packageName: `DAppNodePackage-${name}`,
  version: "0.0.1",
  isDnp: true,
  isCore: false,
  created: "2026-12-18T18:06:11.000Z",
  image: `${name}:0.0.1`,
  name,
  shortName: name.split(".")[0],
  ports: [],
  volumes: [],
  state: "running",
  running: true,
  ...more
});

describe("the list of installed apps", () => {
  // DAPPMANAGER 10.0.60 to 10.0.69 sent `startFailed` for an app whose
  // container was never started (a restored validator, a failed start). The
  // whole list was refused for it: no apps at all in the Admin.
  it("keeps all apps when the DAPPMANAGER sends a field this Admin does not know", () => {
    const dnps = [
      app("teku.avado.dnp.dappnode.eth"),
      app("eth2validator.avado.dnp.dappnode.eth", { state: "created", running: false, startFailed: false })
    ];
    expect(reducer([], updateDnpInstalled(dnps))).toEqual(dnps);
  });

  it("still refuses a list that is not one of apps", () => {
    expect(() => reducer([], updateDnpInstalled([{ foo: 1 }]))).toThrow();
    expect(() => reducer([], updateDnpInstalled("Error"))).toThrow();
  });
});
