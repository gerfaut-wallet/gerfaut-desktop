import { isKind } from "./ipc";

/** How a send that failed is named: refused, maybe gone, or not sent.
    Only a failure known to come before any server had the transaction
    says it was not sent; one nobody can place counts as maybe gone, the
    reading that never leads to paying twice. */
export function sendFailureWords(error: unknown): { headline: string; advice?: string } {
  if (isKind(error, "broadcast")) return { headline: "The network refused this transaction." };
  const unsent = (
    [
      "broadcast_unsent",
      "backend_unavailable",
      "tor",
      "invalid_input",
      "private_material",
      "network_mismatch",
      "locked",
    ] as const
  ).some((kind) => isKind(error, kind));
  if (unsent) return { headline: "This transaction was not sent." };
  return {
    headline: "This transaction may have been sent.",
    advice:
      "No server confirmed that it took it. Sync before you pay again. Broadcasting this same transaction again is safe.",
  };
}
