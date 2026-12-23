import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GroupedAddress } from "./GroupedAddress";

const ADDRESS = "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx";

describe("GroupedAddress", () => {
  it("reads as one address, and never as its groups", () => {
    render(<GroupedAddress address={ADDRESS} />);
    expect(screen.getByText(ADDRESS)).toBeInTheDocument();
    expect(screen.getByText("tb1q").closest("[aria-hidden]")).not.toBeNull();
  });

  it("shows groups of four that put no character of their own in a copy", () => {
    render(
      <p>
        <GroupedAddress address={ADDRESS} />
      </p>,
    );
    const shown = screen.getByText("tb1q").parentElement!;
    expect([...shown.children].map((group) => group.textContent)).toEqual([
      "tb1q", "w508", "d6qe", "jxtd", "g4y5", "r3za", "rvar", "y0c5", "xw7k", "xpjz", "sx",
    ]);
    expect(shown.textContent).toBe(ADDRESS);
  });

  it("is taken whole by a click, and once, on WebKit too", () => {
    render(<GroupedAddress address={ADDRESS} />);
    const shown = screen.getByText("tb1q").parentElement!;
    // The engine of Linux and macOS knows the property by this name only.
    expect(shown.style.getPropertyValue("-webkit-user-select")).toBe("all");
    expect(screen.getByText(ADDRESS).style.getPropertyValue("-webkit-user-select")).toBe("none");
  });
});
