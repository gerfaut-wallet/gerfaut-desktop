import { clsx } from "clsx";
import { FileUp, ScanLine } from "lucide-react";
import { useId } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { Button } from "./Button";

/** Where a long string enters the app: pasted in the middle, or brought
    by one of the two ways on the strip at its foot. One frame, so the
    three read as the same question. */
export function PasteField({
  id,
  label,
  value,
  onChange,
  onKeyDown,
  rows,
  placeholder,
  invalid,
  describedBy,
  fileHint,
  onImport,
  onScan,
  action,
  children,
  resizable = false,
  className,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  rows: number;
  placeholder: string;
  invalid?: boolean;
  describedBy?: string;
  /** Which files the picker opens: said before it does, in sight, since
      a tooltip would wait for a hover a keyboard never makes. */
  fileHint: string;
  onImport: () => void;
  onScan: () => void;
  /** What reads the field, at the end of its strip. Without it, the
      dialog around the field holds the action. */
  action?: ReactNode;
  /** Under the text, inside the frame. */
  children?: ReactNode;
  /** Can be pulled taller, to read a long text whole. */
  resizable?: boolean;
  className?: string;
}) {
  const fileHintId = useId();
  return (
    <div className={clsx("field-frame rounded-lg border border-border bg-surface", className)}>
      <label
        htmlFor={id}
        className="block rounded-t-[inherit] border-b border-border/60 bg-strip px-4 py-2 font-ui text-xs font-medium uppercase tracking-[0.04em] text-muted"
      >
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        spellCheck={false}
        autoComplete="off"
        rows={rows}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        placeholder={placeholder}
        className={clsx(
          "selectable block w-full bg-transparent px-4 py-3 font-data text-[13px] leading-relaxed text-text outline-none",
          resizable ? "resize-y" : "resize-none",
        )}
      />
      {children && <div className="px-4 pb-3">{children}</div>}
      <div className="rounded-b-[inherit] border-t border-border/60 bg-strip px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Two equal choices, so neither takes the blue of the action. */}
          <Button
            variant="secondary"
            size="sm"
            onTint="strip"
            onClick={onImport}
            icon={FileUp}
            aria-describedby={fileHintId}
          >
            Import a file
          </Button>
          <Button variant="secondary" size="sm" onTint="strip" onClick={onScan} icon={ScanLine}>
            Scan a QR code
          </Button>
          {action && <div className="ml-auto">{action}</div>}
        </div>
        <p id={fileHintId} className="mt-2 text-pretty font-ui text-xs text-muted">
          {fileHint}
        </p>
      </div>
    </div>
  );
}
