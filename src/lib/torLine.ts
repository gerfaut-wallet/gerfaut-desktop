import type { TorActivity } from "./ipc";
import { sentence } from "./sentence";

/** What the app says of the transport: a short label, and the sentence
    behind it. The sidebar row shows the label and the Tor card the
    sentence, from the same answer of the core, so the two never tell
    different stories. */
export function torLine(activity: TorActivity): {
  label: string;
  detail: string;
} {
  switch (activity.state) {
    case "off":
      return {
        label: "Tor off",
        detail: "Your server is reached directly, without Tor.",
      };
    case "standby":
      return {
        label: "Tor not started",
        detail: "Tor starts with the next sync.",
      };
    case "connecting":
      return {
        label:
          activity.percent === null
            ? "Connecting to Tor…"
            : `Connecting to Tor… ${activity.percent}%`,
        detail: "Connections to your server wait for Tor.",
      };
    case "on":
      return {
        label: "Tor on",
        detail:
          activity.via === "embedded"
            ? "Connections go through the built-in Tor."
            : "Connections go through the Tor running on this computer.",
      };
    case "failed":
      return { label: "Tor failed", detail: sentence(activity.error) };
  }
}
