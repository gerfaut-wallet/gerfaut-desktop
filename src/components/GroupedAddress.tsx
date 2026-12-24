import type { CSSProperties } from "react";

const GROUP = 4;

// WebKit, the engine of the app on Linux and macOS, reads the prefixed
// property only, and the build strips a prefix from a stylesheet: both
// names go on the element.
const TAKEN_WHOLE: CSSProperties = { userSelect: "all", WebkitUserSelect: "all" };
const NEVER_TAKEN: CSSProperties = { userSelect: "none", WebkitUserSelect: "none" };

/** An address set in groups of four, to be compared with a signing
    device a group at a time. The gaps are margins, not characters, and
    a click takes every group: what is copied is the address, whole. */
export function GroupedAddress({ address }: { address: string }) {
  const groups = address.match(new RegExp(`.{1,${GROUP}}`, "g")) ?? [];
  return (
    <>
      <span className="sr-only" style={NEVER_TAKEN}>
        {address}
      </span>
      <span aria-hidden data-grouped style={TAKEN_WHOLE}>
        {groups.map((group, i) => (
          // The place is what tells two equal groups apart.
          <span key={i} className="mr-[0.6ch] inline-block last:mr-0">
            {group}
          </span>
        ))}
      </span>
    </>
  );
}
