import React from "react";
import { render as renderBare, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ResourcesStrip, { freeSpace } from "pages/dashboard/components/ResourcesStrip";

const render = ui => renderBare(ui, { wrapper: MemoryRouter });

describe("ResourcesStrip (box readings / gauges)", () => {
  it("shows processor, memory and disk percentages", () => {
    render(<ResourcesStrip stats={{ cpu: "6%", memory: "12%", disk: "2%" }} />);
    expect(screen.getByText("Processor")).toBeInTheDocument();
    expect(screen.getByText("6%")).toBeInTheDocument();
    expect(screen.getByText("Memory")).toBeInTheDocument();
    expect(screen.getByText("12%")).toBeInTheDocument();
    expect(screen.getByText("Disk")).toBeInTheDocument();
    expect(screen.getByText("2%")).toBeInTheDocument();
  });

  it('shows "—", never 0%, when a reading is missing', () => {
    render(<ResourcesStrip stats={{}} />);
    expect(screen.getAllByText("—")).toHaveLength(3);
    expect(screen.queryByText("0%")).not.toBeInTheDocument();
  });

  // Spec §6.0 ranges: processor <80/80-95/>=95, memory <85/85-95/>=95, disk <80/80-90/>=90.
  it.each([
    ["cpu", "79%", "bg-success"],
    ["cpu", "80%", "bg-warning"],
    ["cpu", "95%", "bg-danger"],
  ])("processor %s uses the right tone", async (key, value, expectedClass) => {
    const { container } = render(<ResourcesStrip stats={{ [key]: value }} />);
    const bar = container.querySelector(`.${expectedClass}`);
    expect(bar).toBeInTheDocument();
  });

  it("memory uses its own (85/95) thresholds, distinct from processor's (80/95)", () => {
    const { container } = render(<ResourcesStrip stats={{ memory: "82%" }} />);
    // 82% is below memory's 85% warn threshold, so it must still be ok/success.
    expect(container.querySelector(".bg-success")).toBeInTheDocument();
    expect(container.querySelector(".bg-warning")).not.toBeInTheDocument();
  });

  it("disk uses its own (80/90) thresholds", () => {
    const { container } = render(<ResourcesStrip stats={{ disk: "91%" }} />);
    expect(container.querySelector(".bg-danger")).toBeInTheDocument();
  });

  it("free disk space links to what uses it, also when the sizes are not known", () => {
    const { unmount } = render(<ResourcesStrip stats={{ disk: "57%", diskTotal: "1.50 TB", diskUsed: "0.86 TB" }} />);
    expect(screen.getByRole("link", { name: "0.64 TB free of 1.50 TB" })).toHaveAttribute("href", "/system/storage");
    unmount();
    render(<ResourcesStrip stats={{ disk: "57%" }} />);
    expect(screen.getByRole("link", { name: "See what uses it" })).toHaveAttribute("href", "/system/storage");
  });

  it("freeSpace never guesses", () => {
    expect(freeSpace({ diskTotal: "2 TB", diskUsed: "2.10 TB" })).toBe("0.00 TB free of 2 TB");
    for (const stats of [undefined, {}, { diskTotal: "1.50 TB" }, { diskTotal: "NaN TB", diskUsed: "1 TB" }, { diskTotal: "0.00 TB", diskUsed: "0.00 TB" }, { diskTotal: "900 GB", diskUsed: "1 TB" }])
      expect(freeSpace(stats)).toBeNull();
  });
});
