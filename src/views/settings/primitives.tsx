// The building blocks every settings section shares. Sections live in
// their own files; this keeps their frame, rows and controls identical.

import { clsx } from "clsx";
import type { ReactNode, Ref } from "react";
import { Notice } from "../../components/Notice";
import { Switch } from "@/components/ui/switch";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { errorMessage } from "../../lib/ipc";

/** What a setting that was not saved leaves under it: the amber note,
    in the core's words, until the next try. Never a toast, which would
    be gone before it is read, and never a control left showing a value
    the vault does not hold. */
export function SaveFailure({ error, className }: { error: unknown; className?: string }) {
  if (error === null || error === undefined) return null;
  // `className` replaces the margin above, for a parent that spaces
  // its children itself.
  return (
    <Notice tone="info" role="alert" className={className ?? "mt-2"}>
      Not saved: {errorMessage(error)}
    </Notice>
  );
}

export function SectionCard({
  icon,
  title,
  children,
  className,
  headingRef,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  className?: string;
  /** The heading, for a section that moves the focus there once what
      held it is gone — a question answered, a row removed. Given a
      ref, the heading takes the focus from a script and never from
      Tab. */
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <section
      className={clsx(
        "rounded-lg border border-border bg-surface p-6",
        className,
      )}
    >
      <h2
        ref={headingRef}
        tabIndex={headingRef ? -1 : undefined}
        // The display face never goes under 18px.
        className="mb-4 flex items-center gap-2 font-display text-lg font-semibold leading-[1.35] text-text"
      >
        <span className="text-muted">{icon}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Full-width setting line: title and hint on the left, control on the
    right, so stacked cards stay balanced at any window width. Every
    line is at least as tall as the tallest control, with or without a
    hint, so the lines of a card keep one pitch: the space between two
    controls used to depend on the words beside them. */
export function SettingRow({
  title,
  hint,
  hintId,
  children,
}: {
  title: string;
  hint?: string;
  /** The id of the hint, for a control that is described by it. */
  hintId?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-2">
      {/* The words give way before the control does: a hint at its full
          measure pushed a 96px field onto a line of its own. They keep
          to a reading measure, about 65 characters of the hint. */}
      <div className="min-w-0 max-w-md flex-[1_1_20rem]">
        <p className="font-ui text-sm font-medium text-text">{title}</p>
        {hint && (
          <p id={hintId} className="mt-0.5 text-pretty font-ui text-xs text-muted">
            {hint}
          </p>
        )}
      </div>
      {/* On a line of its own in a narrow window, the control keeps the
          right edge the others hold. */}
      <div className="ml-auto shrink-0">{children}</div>
    </div>
  );
}

export function FieldLabel({ htmlFor, children }: { htmlFor?: string; children: ReactNode }) {
  return (
    <label
      htmlFor={htmlFor}
      className="mb-1.5 block font-ui text-xs font-medium uppercase tracking-[0.04em] text-muted"
    >
      {children}
    </label>
  );
}

/** Row of mutually exclusive choices, styled instead of a native select.
    The chosen one in a Glacier fill: the white chip with a hairline it
    used to be was the faintest mark on the page for the one thing the
    control says. An option that cannot apply stays, in Ardoise, and
    takes no click. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; icon?: ReactNode; disabled?: boolean }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      onValueChange={(next) => onChange(next as T)}
    >
      {options.map((option) => (
        <RadioGroupItem key={option.value} value={option.value} disabled={option.disabled}>
          {option.icon && (
            <span aria-hidden className="shrink-0">
              {option.icon}
            </span>
          )}
          {option.label}
        </RadioGroupItem>
      ))}
    </RadioGroup>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled = false,
  busy = false,
  describedBy,
  ref,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  /** The id of the line that says what the switch does, read out after
      its name. */
  describedBy?: string;
  /** Greyed and inert, but still there: a switch that cannot be used
      says more than a switch that is gone. */
  disabled?: boolean;
  /** Waiting on an answer: inert meanwhile, and said so. */
  busy?: boolean;
  /** The switch itself, for a caller that hands the focus back to it. */
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <Switch
      ref={ref}
      checked={checked}
      onCheckedChange={onChange}
      aria-label={label}
      aria-describedby={describedBy}
      aria-busy={busy || undefined}
      disabled={disabled || busy}
      // Busy is not off: full strength, only the cursor says to wait.
      className={busy && !disabled ? "disabled:cursor-wait disabled:opacity-100" : undefined}
    />
  );
}
