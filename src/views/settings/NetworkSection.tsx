import { Check, Globe } from "lucide-react";
import { clsx } from "clsx";
import { useState } from "react";
import { CardFoot } from "../../components/Strip";
import type { Settings } from "../../lib/ipc";
import { useSetActiveNetwork, useSetBackend } from "../../state/queries";
import { useUi } from "../../state/store";
import { BackendSection, NETWORKS } from "./BackendSection";
import { CertificatesSection } from "./CertificatesSection";
import { SaveFailure, SectionCard } from "./primitives";
import { TorSection } from "./TorSection";

/** The chain the workspace watches, where its data comes from, how
    Tor is reached, and the certificates accepted along the way. */
export function NetworkSection({ settings }: { settings: Settings }) {
  const { showToast } = useUi();
  const setActiveNetwork = useSetActiveNetwork();
  const setBackend = useSetBackend();
  const network = settings.active_network;
  /** The switch the vault refused: the selection stays where it was. */
  const [failure, setFailure] = useState<unknown>(null);

  return (
    <>
      <SectionCard icon={<Globe size={20} strokeWidth={1.5} />} title="Network">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {NETWORKS.map((option) => {
            const selected = network === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  if (!selected) {
                    setFailure(null);
                    void setActiveNetwork.mutateAsync(option.value).then(
                      () => showToast("Setting saved"),
                      setFailure,
                    );
                  }
                }}
                className={clsx(
                  // A flex column: a button centres what it holds, and the
                  // name of a card with one line less would sit lower.
                  "flex cursor-pointer flex-col rounded-md border p-3 text-left transition-colors",
                  selected
                    ? "border-primary bg-sunken"
                    : "border-border hover:bg-sunken/60",
                )}
              >
                <span className="flex w-full items-center justify-between">
                  <span
                    className={clsx(
                      "font-ui text-sm font-medium",
                      selected ? "text-primary" : "text-text",
                    )}
                  >
                    {option.label}
                  </span>
                  {selected && (
                    <Check size={16} strokeWidth={2} aria-hidden className="text-primary" />
                  )}
                </span>
                <span className="mt-0.5 block font-ui text-xs text-muted">
                  {option.hint}
                </span>
              </button>
            );
          })}
        </div>
        <SaveFailure error={failure} />
        <CardFoot>
          <p className="font-ui text-xs text-muted">
            Only wallets on the selected network are shown.
          </p>
        </CardFoot>
      </SectionCard>

      <BackendSection
        network={network}
        settings={settings}
        onSave={(config) =>
          setBackend.mutateAsync({ network, config }).then(() => {
            showToast("Setting saved");
          })
        }
      />

      <TorSection tor={settings.tor} />

      <CertificatesSection certs={settings.electrum_certs ?? {}} />
    </>
  );
}
