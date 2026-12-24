import { clsx } from "clsx";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

/** The foot of a panel: a ruled strip on the recessed tone, its facts
    side by side in cells of equal weight. What the panel is about
    stands above it; the strip holds what goes with it. */
export function Strip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <ul
      className={clsx(
        "flex shrink-0 divide-x divide-border/60 border-t border-border/60 bg-strip",
        className,
      )}
    >
      {children}
    </ul>
  );
}

/** A cell that leads to a page: a lead figure, a muted tail, a chevron.
    Counts and the policy digest are structure, not amounts, and stay
    visible in masked mode. */
export function StripLink({
  icon,
  figure,
  label,
  hint,
  onClick,
}: {
  icon: ReactNode;
  figure: string;
  label?: string;
  /** Where the cell leads, for a reader who cannot see the icon. */
  hint?: string;
  onClick: () => void;
}) {
  return (
    <li className="min-w-0 flex-1">
      <button
        type="button"
        onClick={onClick}
        className="group flex h-11 w-full cursor-pointer items-center gap-2 px-5 text-left transition-colors hover:bg-sunken focus-visible:outline-offset-[-2px]"
      >
        <span className="shrink-0 text-muted">{icon}</span>
        <span className="min-w-0 truncate font-ui text-[13px] text-text">
          <span className="tabular font-medium">{figure}</span>
          {label && (
            <>
              {" "}
              <span className="text-muted">{label}</span>
            </>
          )}
          {hint && <span className="sr-only">, {hint}</span>}
        </span>
        <ChevronRight
          size={14}
          strokeWidth={1.5}
          aria-hidden
          className="ml-auto shrink-0 text-muted opacity-60 transition-opacity group-hover:opacity-100"
        />
      </button>
    </li>
  );
}

/** The foot of a card padded by 24px, on the same strip: the action that
    applies what stands above, and what came of it. Last in its card,
    over the card's own padding. */
export function CardFoot({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={clsx(
        "-mx-6 -mb-6 mt-6 rounded-b-[inherit] border-t border-border/60 bg-strip px-6 py-3",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Rows under the band that names them, parted by hairlines: one frame
    for the list, never a card per row. */
export function Register({
  label,
  title,
  children,
  className,
}: {
  /** The name of the list for a screen reader, without its figures. */
  label: string;
  title: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={label}
      className={clsx(
        "min-w-0 overflow-hidden rounded-lg border border-border bg-surface",
        className,
      )}
    >
      <h2 className="border-b border-border/60 bg-strip px-4 py-2 font-ui text-xs font-medium uppercase tracking-[0.04em] text-muted">
        {title}
      </h2>
      <ul className="divide-y divide-border/60">{children}</ul>
    </section>
  );
}
