import jsQR from "jsqr";
import { useEffect, useRef, useState } from "react";
import type { InputWarning, QrProgress } from "../lib/ipc";
import { beginExcursion } from "../lib/excursion";
import { ipc, isKind, materialRefusal } from "../lib/ipc";
import { Modal } from "./Modal";
import { sentence } from "../lib/sentence";

type ScanState =
  | { phase: "starting" }
  | { phase: "scanning" }
  | { phase: "denied" }
  | { phase: "unavailable" }
  /** The camera is off for good on this opening, and why. */
  | { phase: "stopped"; reason: string };

/** A code with more parts than Gerfaut reads, the same words as on
    Android. */
const TOO_MANY_PARTS =
  "This code has more parts than Gerfaut can read. If the wallet offers a denser QR code, show that one instead.";

/** A code whose parts all came and add up to nothing. */
const EMPTY_CODE = "This code came through empty. Export it again from the wallet.";


/** Camera QR scanner: frames are decoded locally with jsQR, nothing
    leaves the machine. Animated codes (UR, BBQr) are assembled by the
    core frame after frame, in a scan it holds while the modal is open:
    each new frame goes to it once. The modal reports the progress and
    closes itself with the final text. The stream stops the moment it
    closes, and the scan is let go with it. */
export function ScanQrModal({
  open,
  onClose,
  onScan,
  caption,
  privateKey,
}: {
  open: boolean;
  onClose: () => void;
  /** Called once with the assembled text, and what the core assumed
      reading the code; the modal closes itself. */
  onScan: (text: string, warnings: InputWarning[]) => void;
  /** What this scan expects to see. The wallet import and the backend
      settings both open this modal, and telling someone to point at a
      descriptor when they are holding their node's server QR is worse
      than saying nothing. */
  caption?: string;
  /** What a code holding a private key is told on this screen; the
      wallet import's words by default, as for the caption. */
  privateKey?: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<ScanState>({ phase: "starting" });
  const [progress, setProgress] = useState<QrProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Callback identity must not restart the camera.
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const privateKeyRef = useRef(privateKey);
  privateKeyRef.current = privateKey;

  useEffect(() => {
    if (!open) return;
    setState({ phase: "starting" });
    setProgress(null);
    setError(null);
    let stream: MediaStream | null = null;
    /** Set when this opening is over. The camera may answer after it,
        the first time the system asks the user for it. */
    let cancelled = false;
    let raf = 0;
    let lastDecode = 0;
    let done = false;
    let assembling = false;
    /** New frames waiting for the push before them, in the order seen,
        and the same as a set. */
    const waiting: string[] = [];
    const queued = new Set<string>();
    // The core holds the frames of the scan; the modal only counts
    // them, and keeps the first in case it is the one at fault.
    const openScan = () => {
      const opened = ipc.openQrScan();
      // A scan that would not open is said by the first frame sent to it.
      opened.catch(() => undefined);
      return opened;
    };
    let scan = openScan();
    let taken = 0;
    let lone: string | null = null;
    const seen = new Set<string>();
    /** Frames the core has already turned down. */
    const refused = new Set<string>();
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });

    // Lets the core drop the scan; one already closed stays closed.
    const release = () => {
      void scan.then((id) => ipc.closeQrScan(id)).catch(() => undefined);
    };

    // A fresh scan in the core, the old one let go. After any failure:
    // the core starts its own scan over when it refuses, but a scan it
    // dropped (more scans open than it keeps), one that never opened, or
    // a call that failed on the way holds nothing the modal can count
    // on, and a fresh one is the same state on both sides.
    const reopen = () => {
      release();
      scan = openScan();
    };

    // The scan goes back to nothing and says why; the core has started
    // its own again on the same answer. The bar goes with it: left
    // standing it would show progress towards an assembly that no
    // longer exists. A lone frame at fault is barred from the next try,
    // since the camera sees the same code eight times a second and the
    // answer will not change; further along any of the frames could be
    // the bad one, so none of them is.
    const giveUp = (reason: string) => {
      setError(reason);
      setProgress(null);
      if (taken === 1 && lone !== null) refused.add(lone);
      taken = 0;
      lone = null;
      seen.clear();
      waiting.length = 0;
      queued.clear();
    };

    // A code larger than Gerfaut reads, by what it announces or by the
    // frames it took without coming together (the core keeps count): the
    // scan stops there, camera off, and the reason stays on screen. A
    // fountain code never runs out of new frames, and scanning on would
    // only start a collection the core refuses again, a moment later,
    // the reason gone meanwhile.
    const stop = (reason: string) => {
      done = true;
      setState({ phase: "stopped", reason });
      setProgress(null);
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((track) => track.stop());
      release();
      // The camera is off: the screen it leaves is a page like any other.
      endExcursion();
    };

    // One push at a time. The frames seen meanwhile wait their turn, in
    // the order seen, rather than being lost until the animation loops
    // back to them. They come no faster than the camera decodes them,
    // and the core ends a scan that runs past what a code needs.
    const feed = (frame: string) => {
      if (seen.has(frame) || refused.has(frame) || queued.has(frame)) return;
      queued.add(frame);
      waiting.push(frame);
      if (!assembling) void drain();
    };

    const nextWaiting = () => {
      const next = waiting.shift();
      if (next !== undefined) queued.delete(next);
      return next;
    };

    // Sends the waiting frames to the scan, one after the other, until
    // none is left or the scan ends. A lone frame that fails is sent once
    // more, to a fresh scan, before it is taken to be at fault.
    const drain = async () => {
      assembling = true;
      try {
        let frame = nextWaiting();
        let again = false;
        while (frame !== undefined && !done) {
          seen.add(frame);
          taken += 1;
          if (taken === 1) lone = frame;
          try {
            const result = await ipc.pushQrFrame(await scan, frame);
            if (done) return;
            setError(null);
            setProgress(result);
            if (result.complete) {
              if (result.text) {
                done = true;
                release();
                onScanRef.current(result.text, result.warnings);
                onCloseRef.current();
                return;
              }
              // Every part arrived and they add up to nothing. Closing on
              // that would hand the caller an empty string; saying it
              // keeps the camera on a code that may be readable elsewhere.
              giveUp(EMPTY_CODE);
            }
          } catch (err) {
            // A frame the core refuses (a type it does not read, a damaged
            // code) is
            // said once and dropped: the camera keeps looking for the
            // right code. A refusal landing after the modal closed belongs
            // to a scan the user walked away from, and must not surface in
            // the next one.
            if (done) return;
            if (isKind(err, "too_many_parts")) {
              stop(TOO_MANY_PARTS);
              return;
            }
            reopen();
            if (taken === 1 && !again) {
              // Not yet proven at fault: it may have met a scan the core
              // no longer held. Once more, on the fresh scan.
              taken = 0;
              lone = null;
              again = true;
              continue;
            }
            // The core's sentence, which says what it saw and what to show
            // instead, or the screen's for a private key.
            giveUp(sentence(materialRefusal(err, privateKeyRef.current)));
          }
          again = false;
          frame = nextWaiting();
        }
      } finally {
        assembling = false;
      }
    };

    const tick = (now: number) => {
      const video = videoRef.current;
      if (video && context && video.readyState >= 2 && now - lastDecode > 120) {
        lastDecode = now;
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        context.drawImage(video, 0, 0);
        const image = context.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(image.data, image.width, image.height, {
          inversionAttempts: "dontInvert",
        });
        if (code && code.data.trim().length > 0 && !done) {
          feed(code.data.trim());
        }
      }
      if (!done) raf = requestAnimationFrame(tick);
    };

    // The system may first ask whether Gerfaut can use the camera, in a
    // window of its own, and the camera on is Gerfaut in use: an
    // excursion from the question until the camera goes off, refused,
    // stopped or with the scanner closing, whether the answer ever comes
    // or not.
    const devices = navigator.mediaDevices;
    const endExcursion = devices ? beginExcursion() : () => {};
    if (devices) {
      void devices
        .getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } } })
        .then((media) => {
          const video = videoRef.current;
          // A stream for an opening already over is turned off at once,
          // or the camera and its light stay on with no scanner to show.
          if (cancelled || !video) {
            media.getTracks().forEach((track) => track.stop());
            return;
          }
          stream = media;
          video.srcObject = media;
          void video.play();
          setState({ phase: "scanning" });
          raf = requestAnimationFrame(tick);
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          // No camera to scan with: the rest is a page like any other.
          endExcursion();
          const name = error instanceof DOMException ? error.name : "";
          setState({ phase: name === "NotAllowedError" ? "denied" : "unavailable" });
        });
    }

    return () => {
      cancelled = true;
      done = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((track) => track.stop());
      release();
      endExcursion();
    };
  }, [open]);

  const multiPart = progress !== null && progress.total > 1 && !progress.complete;
  const alert = state.phase === "stopped" ? state.reason : error;

  return (
    <Modal open={open} onClose={onClose} title="Scan a QR code" width={480} z={60} centered>
      <div className="flex flex-col gap-3">
        <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-black">
          {/* The mirror is intentional: people aim faster with a mirrored
              preview, and decoding uses the unmirrored frames. */}
          <video
            ref={videoRef}
            muted
            playsInline
            className="h-full w-full -scale-x-100 object-cover"
          />
          {state.phase === "scanning" && (
            <div
              aria-hidden
              data-testid="viewfinder"
              className="pointer-events-none absolute inset-0 m-auto aspect-square w-3/5 rounded-lg border-2 border-white/70"
            />
          )}
          {state.phase !== "scanning" && state.phase !== "stopped" && (
            <p className="absolute inset-0 flex items-center justify-center px-8 text-center font-ui text-sm text-white/80">
              {state.phase === "starting" && "Starting the camera…"}
              {state.phase === "denied" &&
                "Camera access was refused. Allow it for Gerfaut in the system settings, then try again."}
              {state.phase === "unavailable" && "No usable camera was found on this machine."}
            </p>
          )}
          {multiPart && (
            <div
              role="progressbar"
              aria-label="Animated QR code"
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.received}
              // Without it a progress bar is announced as a percentage,
              // and the count of frames is the whole point here.
              aria-valuetext={`${progress.received} of ${progress.total} frames received`}
              className="absolute inset-x-3 bottom-3 rounded-md bg-black/60 px-3 py-2 backdrop-blur-sm"
            >
              <div className="mb-1.5 flex items-baseline justify-between font-ui text-xs text-white">
                <span>Keep the camera on the animated code</span>
                <span className="tabular">
                  {progress.received} / {progress.total}
                </span>
              </div>
              <div className="h-1 overflow-hidden rounded-full bg-white/20">
                <div
                  className="h-full origin-left bg-white motion-safe:transition-transform duration-fast"
                  style={{ transform: `scaleX(${progress.received / progress.total})` }}
                />
              </div>
            </div>
          )}
        </div>
        {alert ? (
          <p role="alert" className="font-ui text-xs text-muted">
            {alert}
          </p>
        ) : (
          <p className="font-ui text-xs text-muted">
            {caption ??
              "Point the camera at a descriptor, extended public key, or address QR code: plain text, UR, or BBQr, animated or not."}{" "}
            Frames are decoded on this machine and never leave it.
          </p>
        )}
      </div>
    </Modal>
  );
}
