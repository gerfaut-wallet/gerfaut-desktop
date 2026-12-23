import { calendarOf } from "../lib/ledger";
import type { DayMark, HistorySpread } from "../lib/ledger";

/** From one day to the next, and the size of the scale: every month has
    the room of the longest one, so the same day falls at the same place
    from one month to the next. */
const DAY = 6;
const DAYS_WIDTH = 30 * DAY + 2;
const DAYS_HEIGHT = 16;
/** Where the line of days runs: a mark rises from it or drops from it. */
const LINE = 8;
/** The days whose notch is longer: the eye counts from them. */
const isLandmark = (day: number) => day === 1 || day % 10 === 0;

/** The days of a month as the graduations of a ruler, a notch a day.
    A day that received rises over the line, a day that spent drops under
    it, a day that did both does both: where in the month to look, before
    a single row is read. The rows under it say the same in words, so it
    is hidden from a screen reader. */
export function DayScale({ days, marks }: { days: number; marks: DayMark[] }) {
  return (
    <svg
      aria-hidden
      data-day-scale
      width={DAYS_WIDTH}
      height={DAYS_HEIGHT}
      shapeRendering="crispEdges"
      className="shrink-0"
    >
      {Array.from({ length: days }, (_, i) => (
        <rect
          key={i}
          x={i * DAY}
          y={LINE - (isLandmark(i + 1) ? 4 : 2)}
          width={1}
          height={isLandmark(i + 1) ? 8 : 4}
          fill="var(--color-muted)"
          opacity={isLandmark(i + 1) ? 0.6 : 0.4}
        />
      ))}
      {marks.map(({ day, received, sent }) => (
        <g key={day}>
          {received && (
            <rect
              x={(day - 1) * DAY - 0.5}
              y={0}
              width={2}
              height={LINE}
              fill="var(--color-confirmed)"
              data-mark="received"
            />
          )}
          {sent && (
            <rect
              x={(day - 1) * DAY - 0.5}
              y={LINE}
              width={2}
              height={LINE}
              fill="var(--color-text)"
              data-mark="sent"
            />
          )}
        </g>
      ))}
    </svg>
  );
}

const NOTCHES = 60;
const RULE_HEIGHT = 14;

/** A wait on a graduated ruler: what is behind in ink, what is left in
    grey, and a needle where it stands. Neutrals only; the colour of the
    state is the pill's to give. The caller says the figure. */
export function WaitRuler({ progress }: { progress: number }) {
  const at = Math.max(0, Math.min(1, progress));
  return (
    <svg
      aria-hidden
      width="100%"
      height={RULE_HEIGHT}
      shapeRendering="crispEdges"
      className="block overflow-visible"
    >
      {Array.from({ length: NOTCHES + 1 }, (_, i) => {
        const done = i / NOTCHES <= at;
        const height = i % 10 === 0 ? 8 : 5;
        return (
          <rect
            key={i}
            x={`${(i / NOTCHES) * 100}%`}
            y={RULE_HEIGHT - height}
            width={1}
            height={height}
            transform={i === NOTCHES ? "translate(-1)" : undefined}
            fill={done ? "var(--color-text)" : "var(--color-muted)"}
            opacity={done ? 0.8 : 0.5}
          />
        );
      })}
      <rect
        x={`${at * 100}%`}
        y={0}
        width={2}
        height={RULE_HEIGHT}
        transform={`translate(${at === 1 ? -2 : at === 0 ? 0 : -0.5})`}
        fill="var(--color-text)"
        data-needle
      />
    </svg>
  );
}

/** The names a ruler has the room for, and how far from its ends one
    stays, where the first and the last day are written. */
const NAMES = 5;
const NAME_MARGIN = 0.15;

/** The history on a ruler, end to end, its notches the days, the months
    or the years of the calendar: what is chosen in full colour, what is
    left out faded, and a needle at each bound that is set. The count
    beside it says the same, so it is hidden from a screen reader. */
export function RangeScale({
  spread,
  from,
  to,
}: {
  spread: HistorySpread;
  /** The bounds, in seconds; null when the range is open on that side. */
  from: number | null;
  to: number | null;
}) {
  const { start, end, marks } = spread;
  const at = (seconds: number) =>
    Math.max(0, Math.min(1, (seconds - start) / (end - start)));
  const low = from === null ? 0 : at(from);
  const high = to === null ? 1 : at(to);
  const notches = calendarOf(start, end);
  const named = notches.filter(
    (notch) => notch.name && notch.at >= NAME_MARGIN && notch.at <= 1 - NAME_MARGIN,
  );
  const every = Math.ceil(named.length / NAMES);
  return (
    <svg
      aria-hidden
      data-range-scale
      width="100%"
      height={DAYS_HEIGHT + 20}
      shapeRendering="crispEdges"
      className="block overflow-visible"
    >
      {notches.map((notch) => {
        const inside = notch.at >= low && notch.at <= high;
        const height = notch.name ? 8 : 4;
        return (
          <rect
            key={notch.at}
            x={`${notch.at * 100}%`}
            y={LINE - height / 2}
            width={1}
            height={height}
            transform={notch.at === 1 ? "translate(-1)" : undefined}
            fill="var(--color-muted)"
            opacity={inside ? 0.6 : 0.25}
          />
        );
      })}
      {named.map(
        (notch, i) =>
          i % every === 0 && (
            <text
              key={notch.at}
              x={`${notch.at * 100}%`}
              y={DAYS_HEIGHT + 16}
              textAnchor="middle"
              className="tabular fill-muted font-ui text-xs"
            >
              {notch.name}
            </text>
          ),
      )}
      {marks.map((mark) => (
        <g key={mark.at} transform={mark.at === 1 ? "translate(-2)" : undefined}>
          {mark.received && (
            <rect
              x={`${mark.at * 100}%`}
              y={0}
              width={2}
              height={LINE}
              fill="var(--color-confirmed)"
              opacity={mark.received === "kept" ? 1 : 0.25}
              data-mark="received"
              data-kept={mark.received === "kept"}
            />
          )}
          {mark.sent && (
            <rect
              x={`${mark.at * 100}%`}
              y={LINE}
              width={2}
              height={LINE}
              fill="var(--color-text)"
              opacity={mark.sent === "kept" ? 1 : 0.25}
              data-mark="sent"
              data-kept={mark.sent === "kept"}
            />
          )}
        </g>
      ))}
      {[from === null ? null : low, to === null ? null : high].map(
        (bound, i) =>
          bound !== null && (
            <rect
              key={i}
              x={`${bound * 100}%`}
              y={-3}
              width={1}
              height={DAYS_HEIGHT + 6}
              transform={bound === 1 ? "translate(-1)" : undefined}
              fill="var(--color-primary)"
              data-bound={i === 0 ? "from" : "to"}
            />
          ),
      )}
    </svg>
  );
}
