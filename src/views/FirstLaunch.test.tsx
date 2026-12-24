import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { FirstLaunch } from "./FirstLaunch";

it("says what can be watched before asking for it", () => {
  render(<FirstLaunch action={<button type="button">Add a wallet</button>} />);
  expect(screen.getByRole("button", { name: "Add a wallet" })).toBeInTheDocument();
  const formats = within(screen.getByRole("list", { name: "What Gerfaut can watch" }));
  for (const name of ["Descriptor", "Extended public key", "Address"]) {
    expect(formats.getByText(name)).toBeInTheDocument();
  }
});
