import { clsx } from "clsx";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "../../components/Button";
import { Notice } from "../../components/Notice";
import { OnionIcon } from "../../components/icons/OnionIcon";
import { CardFoot } from "../../components/Strip";
import type { TorMode, TorRoute, TorSettings, TorStatus } from "../../lib/ipc";
import { ipc, isKind, plainMessage } from "../../lib/ipc";
import { torLine } from "../../lib/torLine";
import { keys, useTorActivity } from "../../state/queries";
import { FieldLabel, SectionCard, Segmented } from "./primitives";
import { sentence } from "../../lib/sentence";

/** The Tor modes as the settings name them. */
const TOR_MODES: { value: TorMode; label: string }[] = [
  { value: "auto", label: "Automatic" },
  { value: "system", label: "System Tor" },
  { value: "embedded", label: "Built-in" },
];

const HINT: Record<TorMode, string> = {
  auto: "The Tor on this machine if it answers and is yours, the built-in one otherwise.",
  system: "Only the Tor on this machine, at the address below.",
  embedded: "Only the built-in Tor. The first connection takes a little longer while it starts.",
};

/** The price takes the route of the syncs, as the update check does:
    the core sends it through Tor as soon as a backend, on any network,
    goes through Tor (an onion address, or Automatic through Tor), and
    not at all while Tor cannot be had. */
export const PRICE_ROUTE =
  "When a backend goes through Tor, the price does too, or is not fetched while Tor is out of reach.";

/** What the card says of a proxy on this machine that another account
    runs, or that Gerfaut cannot tell the owner of, or null when there
    is nothing to say. In Automatic the app has already passed it over
    for its own Tor, and nothing is at risk: amber. By name, in System
    Tor, the traffic does go through it, and whoever runs it can see
    where the syncs go: red, as the privacy of the person is at stake. */
export function proxyOwnerNote(
  status: Pick<TorStatus, "mode" | "socks_proxy" | "system_socks_owner">,
): { tone: "alert" | "info"; text: string } | null {
  const { mode, socks_proxy: proxy, system_socks_owner: owner } = status;
  if (mode === "auto" && owner === "other_account") {
    return {
      tone: "info",
      text: `Another account on this computer runs the proxy at ${proxy}, so Gerfaut uses its built-in Tor. If that proxy is yours, choose System Tor.`,
    };
  }
  if (mode === "auto" && owner === "unknown") {
    return {
      tone: "info",
      text: `Gerfaut can't tell which account runs the proxy at ${proxy}, so it uses its built-in Tor. If that proxy is yours, choose System Tor.`,
    };
  }
  if (mode === "system" && owner === "other_account") {
    return {
      tone: "alert",
      text: "Another account on this computer runs this proxy. It can see which servers Gerfaut reaches.",
    };
  }
  return null;
}

/** The settings card for how backends reach Tor: a `.onion` address,
    or Automatic through Tor. */
export function TorSection({ tor }: { tor: TorSettings }) {
  const client = useQueryClient();
  const [proxy, setProxy] = useState(tor.socks_proxy ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  // Why the address was not saved, said under its field: at the foot of
  // the card, someone who pasted one and moved on took it for stored.
  const [proxyProblem, setProxyProblem] = useState<string | null>(null);
  const [route, setRoute] = useState<TorRoute | null>(null);
  // The mode chosen shows at once. The vault answers once the live
  // watch has taken the new route, a second or more when it talks to a
  // remote server, and a group left on the old choice that long reads
  // as a click that was lost. A refusal puts the vault's back.
  const [mode, setMode] = useState(tor.mode);
  useEffect(() => setMode(tor.mode), [tor.mode]);

  const save = useMutation({
    mutationFn: (next: TorSettings) => ipc.setTorSettings(next),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.settings });
      void client.invalidateQueries({ queryKey: keys.torStatus });
    },
  });

  const connect = useMutation({
    mutationFn: () => ipc.torConnect(),
    onSuccess: (found) => {
      setRoute(found);
      setProblem(null);
    },
    onError: (error) => {
      setRoute(null);
      setProblem(sentence(plainMessage(error)));
    },
    // Either way the transport may have moved: read it again now.
    onSettled: () => void client.invalidateQueries({ queryKey: keys.torStatus }),
  });

  // Read on demand: nothing is probed or started until asked. While a
  // connection is being tried, the status is polled every second so a
  // first start of the built-in client reads as progress, not as a hang.
  const status = useQuery({
    queryKey: keys.torStatus,
    queryFn: ipc.torStatus,
    refetchInterval: connect.isPending ? 1000 : false,
  });
  const embedded = status.data?.embedded_available ?? false;
  // The status is of the mode the vault holds: not shown for a mode
  // chosen a moment ago and not yet taken.
  const note =
    status.data && status.data.mode === mode ? proxyOwnerNote(status.data) : null;
  const starting =
    connect.isPending && status.data?.running === true && !status.data.bootstrapped;
  // Read out in steps of ten: the line is a live region, and one fed
  // every second would have a screen reader say every step of the way.
  const progress = Math.floor((status.data?.bootstrap_percent ?? 0) / 10) * 10;
  // What the connections do now, as the sidebar row says it: from the
  // transport, never from a client that runs or a test that went
  // through. A built-in Tor still up after the backend left it says
  // nothing of where the syncs go. Left out only where a line below
  // already says it: the start being counted, or the failure of the
  // test just run, which the core words a little differently.
  const activity = useTorActivity().data;
  const said =
    (starting && activity?.state === "connecting") ||
    (connect.isError && activity?.state === "failed");
  const now = activity && !said ? torLine(activity).detail : null;

  const apply = (next: Partial<TorSettings>) => {
    setRoute(null);
    setProblem(null);
    setProxyProblem(null);
    // The test's outcome goes with its lines: a refused save says its
    // own failure, and the transport's is said again above it.
    connect.reset();
    if (next.mode) setMode(next.mode);
    // The proxy is the one the field shows: a mode picked right after
    // typing one goes with it, even before the vault has answered the
    // save that leaving the field made.
    const typed = proxy.trim();
    save.mutate(
      { mode, socks_proxy: typed === "" ? null : typed, ...next },
      {
        onError: (error) => {
          setMode(tor.mode);
          // The address is all the core refuses in these settings, and a
          // mode carries it along. The built-in Tor shows no field to
          // say it under.
          const ofTheField =
            tor.mode !== "embedded" &&
            (next.mode === undefined || isKind(error, "invalid_input"));
          (ofTheField ? setProxyProblem : setProblem)(sentence(plainMessage(error)));
        },
      },
    );
  };

  return (
    <div>
      <SectionCard icon={<OnionIcon size={20} />} title="Tor">
        <p className="max-w-[65ch] text-pretty font-ui text-sm text-muted">
          {embedded
            ? "A .onion address goes through Tor, and so do the public servers with Through Tor on."
            : "A .onion address goes through Tor, and so do the public servers with Through Tor on. This build has no Tor of its own: start Tor or the Tor Browser first."}{" "}
          {PRICE_ROUTE}
        </p>

        <div className="mt-4 flex flex-col gap-4">
          <div>
            <Segmented
              label="Tor"
              value={mode}
              onChange={(value) => apply({ mode: value as TorMode })}
              options={TOR_MODES.map((mode) => ({
                ...mode,
                // Nothing built in means nothing to choose.
                disabled: !embedded && mode.value === "embedded",
              }))}
            />
            <p className="mt-1.5 font-ui text-xs text-muted">{HINT[mode]}</p>
          </div>

          {mode !== "embedded" && (
            <div>
              <FieldLabel htmlFor="tor-proxy">SOCKS address</FieldLabel>
              <input
                id="tor-proxy"
                type="text"
                spellCheck={false}
                autoComplete="off"
                value={proxy}
                placeholder={status.data?.socks_proxy ?? "127.0.0.1:9050"}
                aria-invalid={proxyProblem !== null || undefined}
                aria-describedby={
                  proxyProblem ? "tor-proxy-problem tor-proxy-hint" : "tor-proxy-hint"
                }
                onChange={(event) => {
                  setProxy(event.target.value);
                  setProxyProblem(null);
                }}
                onBlur={() => {
                  const next = proxy.trim();
                  if (next === (tor.socks_proxy ?? "")) return;
                  apply({ socks_proxy: next === "" ? null : next });
                }}
                className="field-focus h-11 w-full max-w-xs rounded-sm border border-transparent bg-sunken px-3 font-data text-[13px] text-text"
              />
              {/* Red, where a refused field is not: the person takes Tor
                  for set up the way they typed it, and it is not. */}
              {proxyProblem && (
                <p
                  id="tor-proxy-problem"
                  role="alert"
                  className="mt-1.5 max-w-[65ch] animate-swap font-ui text-xs text-alert"
                >
                  {proxyProblem}
                </p>
              )}
              <p id="tor-proxy-hint" className="mt-1.5 font-ui text-xs text-muted">
                The Tor Browser listens on 9150.
              </p>
            </div>
          )}

          {now && (
            <p data-tor-now={activity?.state} className="font-ui text-xs text-muted">
              {now}
            </p>
          )}
          {route && (
            <p className="font-ui text-xs text-muted">
              Reached through the {route.via === "system" ? "system Tor" : "built-in Tor"}.
            </p>
          )}
          {/* Always in the tree, out of sight while it has nothing to say:
              a live region born together with its text is often missed. */}
          <p role="status" className={clsx("font-ui text-xs text-muted", !starting && "sr-only")}>
            {starting && (
              <>
                Starting the built-in Tor… <span className="tabular">{progress}%</span>
              </>
            )}
          </p>
          {problem && (
            <p role="alert" className="font-ui text-xs text-muted">
              {problem}
            </p>
          )}

        </div>
        <CardFoot>
          <Button
            variant="primary"
            busy={connect.isPending}
            busyLabel="Connecting…"
            onClick={() => connect.mutate()}
          >
            Test the connection
          </Button>
        </CardFoot>
      </SectionCard>
      {note && (
        // Under the card it is about, not inside it.
        <Notice tone={note.tone} className="mt-3">
          {note.text}
        </Notice>
      )}
    </div>
  );
}
