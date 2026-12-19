import { ShieldCheck, Trash2 } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { clsx } from "clsx";
import { Button } from "../../components/Button";
import { Modal } from "../../components/Modal";
import { Notice } from "../../components/Notice";
import type { CertificateReport } from "../../lib/ipc";
import { formatDate } from "../../lib/format";
import { useForgetCertificate } from "../../state/queries";
import { useUi } from "../../state/store";
import { SaveFailure, SectionCard } from "./primitives";

/** A fingerprint laid out to be compared by eye: two rows of sixteen
    bytes, in the same uppercase hex pairs `openssl` prints. */
export function Fingerprint({ value, tone = "text" }: { value: string; tone?: "text" | "alert" }) {
  const bytes = value.split(":");
  const rows = [bytes.slice(0, 16).join(":"), bytes.slice(16).join(":")].filter(Boolean);
  return (
    <p
      className={clsx(
        "selectable rounded-sm bg-sunken px-3 py-2 font-data text-[13px] leading-6 tracking-[0.02em]",
        tone === "alert" ? "text-alert" : "text-text",
      )}
    >
      {rows.map((row) => (
        <span key={row} className="block">
          {row}
        </span>
      ))}
    </p>
  );
}

/** One labelled fact of a certificate. */
function CertFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="font-ui text-[11px] font-medium uppercase tracking-[0.04em] text-muted">
        {label}
      </dt>
      <dd className="mt-0.5 break-words font-ui text-sm text-text">{children}</dd>
    </div>
  );
}

/** Above every other modal (the scanner and the backup dialogs sit at
    60): the shell asks these over whatever is open, and a question that
    takes the keyboard must also be the one in view. */
export const SHELL_Z = 70;

/**
 * The decision Gerfaut cannot make for the user: whether this
 * certificate is the one their server presents.
 *
 * A certificate nothing vouches for is a question, not an error: it is
 * asked calmly, with the fingerprint as the subject of the dialog. One
 * that changed after being accepted is an alert, and trusting the new
 * one takes a second, deliberate confirmation.
 */
export function CertificateDialog({
  report,
  busy,
  failure = null,
  onAccept,
  onCancel,
}: {
  report: CertificateReport;
  busy: boolean;
  /** Why accepting did not store the certificate or the backend. */
  failure?: unknown;
  onAccept: (fingerprint: string) => void;
  onCancel: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const changed = report.status === "changed";
  const fingerprint =
    report.status === "changed"
      ? report.presented
      : report.status === "unknown"
        ? report.fingerprint
        : "";

  // Once accepted, the certificate and the backend are on their way to
  // the vault in one write, which cannot be called back: Cancel, Escape
  // and the close button wait with the user until it is through or
  // refused, rather than pretend to stop what still lands.
  return (
    <Modal
      open
      onClose={onCancel}
      closable={!busy}
      centered
      width={560}
      z={SHELL_Z}
      title={changed ? "This server's certificate changed" : "This server signs its own certificate"}
    >
      <div className="flex flex-col gap-4">
        {changed ? (
          <>
            <Notice tone="alert">
              {report.host} was accepted with another certificate. Either whoever runs it
              replaced it, or something is answering in its place.
            </Notice>
            <div>
              <p className="mb-1 font-ui text-[11px] font-medium uppercase tracking-[0.04em] text-muted">
                Accepted before
              </p>
              <Fingerprint value={report.stored} />
            </div>
            <div>
              <p className="mb-1 font-ui text-[11px] font-medium uppercase tracking-[0.04em] text-alert">
                Presented now
              </p>
              <Fingerprint value={report.presented} tone="alert" />
            </div>
            <p className="font-ui text-sm text-muted">
              Ask whoever runs the server before accepting this one.
            </p>
          </>
        ) : (
          report.status === "unknown" && (
            <>
              <p className="font-ui text-sm text-text">
                No public authority vouches for the certificate of {report.host}. Compare the
                fingerprint below with the one your server shows, then accept it once: Gerfaut
                remembers it and refuses anything else afterwards.
              </p>
              <Fingerprint value={report.fingerprint} />
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                {report.subject && (
                  <div className="col-span-2">
                    <CertFact label="Subject">{report.subject}</CertFact>
                  </div>
                )}
                {report.expires !== null && (
                  <CertFact label="Valid until">{formatDate(report.expires)}</CertFact>
                )}
                <CertFact label="Why it is asked">{report.reason}</CertFact>
              </dl>
              <p className="font-ui text-xs text-muted">
                On the server:{" "}
                <span className="selectable font-data text-[12px] text-text">
                  openssl x509 -noout -fingerprint -sha256 -in cert.pem
                </span>
              </p>
            </>
          )
        )}

        <SaveFailure error={failure} className="mt-0" />

        <div className="mt-1 flex flex-wrap items-center justify-end gap-3">
          {changed ? (
            <>
              <Button
                variant={confirming ? "danger" : "secondary"}
                busy={busy}
                busyLabel="Saving…"
                onClick={() => (confirming ? onAccept(fingerprint) : setConfirming(true))}
              >
                {confirming ? "Yes, trust the new certificate" : "Trust the new certificate"}
              </Button>
              {/* The focus starts on the safe way out: this question can
                  open over a page where the user is typing, and two
                  stray Enters must not trust a certificate that changed. */}
              <Button variant="primary" disabled={busy} onClick={onCancel} data-autofocus>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" disabled={busy} onClick={onCancel}>
                Cancel
              </Button>
              <Button
                variant="primary"
                busy={busy}
                busyLabel="Saving…"
                onClick={() => onAccept(fingerprint)}
              >
                Accept and save
              </Button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** The certificates the user accepted, and the way back out of one. */
export function CertificatesSection({ certs }: { certs: Record<string, string> }) {
  const forget = useForgetCertificate();
  const { showToast } = useUi();
  const [pending, setPending] = useState<string | null>(null);
  /** A forget the vault refused, said in the dialog that asked it. */
  const [failure, setFailure] = useState<unknown>(null);
  const hosts = Object.keys(certs).sort();
  if (hosts.length === 0) return null;

  return (
    <SectionCard icon={<ShieldCheck size={20} strokeWidth={1.5} />} title="Trusted certificates">
      <ul className="flex flex-col divide-y divide-border">
        {hosts.map((host) => (
          <li key={host} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
            <div className="min-w-0 flex-1">
              <p className="truncate font-data text-[13px] text-text">{host}</p>
              <p className="truncate font-data text-[11px] text-muted" title={certs[host]}>
                {certs[host]}
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="shrink-0"
              aria-label={`Forget the certificate accepted for ${host}`}
              onClick={() => setPending(host)}
              icon={Trash2}
            >
              Forget
            </Button>
          </li>
        ))}
      </ul>
      <p className="mt-3 font-ui text-xs text-muted">
        Once forgotten, a certificate makes syncs with its server fail until you press Save
        backend again and accept it.
      </p>
      {pending && (
        <Modal
          open
          onClose={() => {
            setPending(null);
            setFailure(null);
          }}
          centered
          width={440}
          title="Forget this certificate?"
        >
          <p className="font-ui text-sm text-text">
            Syncs with {pending} will fail until you press Save backend again and accept its
            certificate.
          </p>
          <SaveFailure error={failure} className="mt-3" />
          <div className="mt-4 flex items-center justify-end gap-3">
            <Button
              variant="secondary"
              onClick={() => {
                setPending(null);
                setFailure(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              busy={forget.isPending}
              busyLabel="Forgetting…"
              onClick={() => {
                setFailure(null);
                void forget.mutateAsync(pending).then(() => {
                  setPending(null);
                  showToast("Certificate forgotten");
                }, setFailure);
              }}
            >
              Forget it
            </Button>
          </div>
        </Modal>
      )}
    </SectionCard>
  );
}
