import { create } from "zustand";
import type { Network, RecentBroadcast } from "../lib/ipc";
import { FIRST_FLOW, stepBroadcast } from "./broadcast";
import type { BroadcastEvent, BroadcastFlow } from "./broadcast";
import { useLock } from "./lock";

/* A send outlives the page it was pressed on: through Tor a server can
   take a minute to answer, and leaving Broadcast meanwhile used to drop
   the answer, a refusal included, without a word. Held here, out of the
   page, a send goes on wherever the user is. The page found again shows
   it still under way, or what came of it, and a failure that lands on
   no page is said over the one in view (`BroadcastFailureNotice`).

   Only a send is held. Leaving the page drops anything else, as closing
   a form does. */

/** A transaction, on the network it was handed to. */
interface Handed {
  network: Network;
  txid: string;
}

/** A send that failed out of sight. */
export interface LostFailure extends Handed {
  error: unknown;
}

const same = (a: Handed, b: Handed) => a.network === b.network && a.txid === b.txid;

interface BroadcastPage {
  /** The network the flow is about. */
  network: Network | null;
  flow: BroadcastFlow;
  /** The page is on screen. */
  viewing: boolean;
  /** Oldest first, one for each transaction. */
  lost: LostFailure[];
  /** The transactions a server took since the start. */
  landed: Handed[];
}

export const useBroadcastPage = create<BroadcastPage>(() => ({
  network: null,
  flow: FIRST_FLOW,
  viewing: false,
  lost: [],
  landed: [],
}));

/** The last ticket handed out: every step that starts a request or
    drops one takes the next, so an answer can tell it is stale. */
let tickets = 0;

export const takeTicket = () => (tickets += 1);

export const lastTicket = () => tickets;

export function stepPage(event: BroadcastEvent) {
  useBroadcastPage.setState((page) => ({ flow: stepBroadcast(page.flow, event) }));
}

/** The page of `network` is on screen. A send held for it is found as
    it stands; another network means another chain, and starts over: a
    send still in flight goes on, but its answer no longer lands here.
    Returns what to call when the page leaves. */
export function viewBroadcast(network: Network) {
  const page = useBroadcastPage.getState();
  if (page.network !== network) stepPage({ type: "reset", ticket: takeTicket() });
  useBroadcastPage.setState({ network, viewing: true });
  const { flow, lost } = useBroadcastPage.getState();
  const said = flow.phase === "ready" && lost.find(({ error }) => error === flow.refusal);
  if (said) dismissLostFailure(said);
  return () => {
    useBroadcastPage.setState({ viewing: false });
    const { flow } = useBroadcastPage.getState();
    if (flow.phase === "sending") return;
    // The lock is not the person leaving: nobody may have been there to
    // read the failure it takes away.
    if (flow.phase === "ready" && flow.refusal && useLock.getState().locked) {
      const { txid } = flow.preview;
      lose({ network, txid, error: flow.refusal });
      return;
    }
    stepPage({ type: "reset", ticket: takeTicket() });
  };
}

/** The send started under `ticket` went through. Whatever failed for the
    same transaction before it is no longer true. */
export function sendLanded(ticket: number, entry: RecentBroadcast) {
  stepPage({ type: "sent", ticket, entry });
  useBroadcastPage.setState(({ lost, landed }) => ({
    lost: lost.filter((failed) => !same(failed, entry)),
    landed: [...landed, entry],
  }));
}

/** The send of `handed`, started under `ticket`, failed: said on the page
    when it is there to say it, over the page in view otherwise. */
export function sendFailed(ticket: number, handed: Handed, error: unknown) {
  const { flow, viewing, landed } = useBroadcastPage.getState();
  const waitedFor = flow.phase === "sending" && flow.ticket === ticket;
  stepPage({ type: "sendFailed", ticket, error });
  // Sent a second time meanwhile, it went through.
  if (!waitedFor && landed.some((sent) => same(sent, handed))) return;
  if (!viewing || !waitedFor) lose({ ...handed, error });
}

/** Every one is said until answered: what became of a payment is not
    for the next failure to hide. */
function lose(failure: LostFailure) {
  useBroadcastPage.setState(({ lost }) => ({
    lost: [...lost.filter((failed) => !same(failed, failure)), failure],
  }));
}

export function dismissLostFailure(failure: LostFailure) {
  useBroadcastPage.setState(({ lost }) => ({
    lost: lost.filter((failed) => failed !== failure),
  }));
}
