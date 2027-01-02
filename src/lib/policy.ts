// Words for a wallet's policy. Pure functions from the core's snapshot
// to sentences, states and figures: the page lays them out, the tests
// read them straight, and the two never disagree on a phrase. The order
// of the branches and the tone of their state are the core's: nothing
// here sorts or colours.

import {
  durationWords,
  formatBlocks,
  formatDate,
  formatDuration,
  groupThousands,
} from "./format";
import type {
  BranchRole,
  BranchTone,
  CoinState,
  Condition,
  LockState,
  PolicyBranch,
  PolicyKey,
  PolicySnapshot,
  Remaining,
  Timelock,
} from "./ipc";

/** Ten minutes a block: the basis of every block-to-time estimate. */
export const BLOCK_SECONDS = 600;

/** The locks along the "and"s of a branch's condition: those no other
    way of meeting it goes around. `required` says less, that a lock
    holds the branch back: two locks either of which is enough both
    carry it. The core lists the locks of a branch in the order its
    condition names them, and that place tells them apart. */
function lockedTogether(branch: PolicyBranch): Timelock[] {
  const together: boolean[] = [];
  const walk = (condition: Condition, bound: boolean) => {
    if (condition.kind === "after" || condition.kind === "older") together.push(bound);
    if (condition.kind !== "thresh") return;
    for (const item of condition.items) walk(item, bound && condition.k === condition.n);
  };
  walk(branch.condition, true);
  return branch.timelocks.filter((_, position) => together[position]);
}

/** The longest relative lock every coin of a branch has to wait, in
    seconds: the wait that decides when one of them opens. Zero without
    one, and when another lock can open the branch in its place: which
    of the two a coin waits for is not known here. */
function relativeWait(branch: PolicyBranch): number {
  const together = lockedTogether(branch);
  if (branch.timelocks.some((lock) => lock.required && !together.includes(lock))) return 0;
  let total = 0;
  for (const timelock of together) {
    if (timelock.lock.kind !== "relative") continue;
    const inner = timelock.lock.lock;
    total = Math.max(total, inner.kind === "blocks" ? inner.blocks * BLOCK_SECONDS : inner.seconds);
  }
  return total;
}

// --- keys -----------------------------------------------------------------

function visit(condition: Condition, see: (node: Condition) => void): void {
  see(condition);
  if (condition.kind === "thresh") {
    for (const item of condition.items) visit(item, see);
  }
}

/** The keys a condition names, in order of first appearance, one entry
    per key however many times it appears. */
export function conditionKeys(condition: Condition, keys: PolicyKey[]): PolicyKey[] {
  const ids: string[] = [];
  visit(condition, (node) => {
    if (node.kind === "key" && !ids.includes(node.key_id)) ids.push(node.key_id);
  });
  return ids.flatMap((id) => keys.filter((key) => key.id === id));
}

function labelOf(id: string, keys: PolicyKey[]): string {
  return keys.find((key) => key.id === id)?.label ?? id;
}

/** "Key A" -> "A": the letters alone read in a list. */
function letterOf(label: string): string {
  return label.startsWith("Key ") ? label.slice(4) : label;
}

/** The keys a threshold of the condition names more than once, each
    with the most times one threshold names it. The same extended key at
    two places is two keys to miniscript and one person to the user. */
function repeatedKeys(condition: Condition): Map<string, number> {
  const repeated = new Map<string, number>();
  visit(condition, (node) => {
    if (node.kind !== "thresh") return;
    const counts = new Map<string, number>();
    for (const item of node.items) {
      if (item.kind === "key") counts.set(item.key_id, (counts.get(item.key_id) ?? 0) + 1);
    }
    for (const [id, count] of counts) {
      if (count > Math.max(1, repeated.get(id) ?? 0)) repeated.set(id, count);
    }
  });
  return repeated;
}

/** What a sentence adds after a threshold that repeats a key, in
    gerfaut-core's words: ", Key A counted twice", or ", counted twice"
    when the subject is that key's own name. Empty when none repeats. */
function repeatWords(condition: Condition, keys: PolicyKey[], subject: string): string {
  const phrases = [...repeatedKeys(condition)].map(([id, count]) => {
    const label = labelOf(id, keys);
    const times = count === 2 ? "twice" : `${count} times`;
    return label === subject ? `counted ${times}` : `${label} counted ${times}`;
  });
  return phrases.length === 0 ? "" : `, ${joinWords(phrases, "and")}`;
}

/** Keys that must all sign, each counted once: one named twice is still
    one key to hold. */
function allOf(items: Condition[]): { k: number; n: number } {
  const count = new Set(items.map((item) => (item.kind === "key" ? item.key_id : item))).size;
  return { k: count, n: count };
}

/** The threshold of keys a condition comes down to, once its locks and
    secrets are set aside: `and(pk(A), older(N))` is one key of one,
    `and(thresh(2, A, B, C), older(N))` is two of three. Null when the
    keys and the rest are mixed in one threshold, which no short phrase
    says right. */
function keyThreshold(condition: Condition): { k: number; n: number } | null {
  if (condition.kind === "key") return { k: 1, n: 1 };
  if (condition.kind !== "thresh") return null;
  if (condition.items.every((item) => item.kind === "key")) {
    if (condition.k === condition.n) return allOf(condition.items);
    return { k: condition.k, n: condition.n };
  }
  if (condition.k !== condition.n) return null;
  const members = condition.items.filter(
    (item) => item.kind === "key" || item.kind === "thresh",
  );
  if (members.length === 1) return keyThreshold(members[0]);
  if (members.length > 0 && members.every((item) => item.kind === "key")) {
    return allOf(members);
  }
  return null;
}

/** The keys of a branch as a subject: "Key A", "Keys A and B", "2 of 3
    keys", "Any of 2 keys". Null when no short phrase says it right. */
function keySubject(condition: Condition, keys: PolicyKey[]): string | null {
  const threshold = keyThreshold(condition);
  if (threshold === null) return null;
  const named = conditionKeys(condition, keys);
  if (threshold.n === 1) return named[0]?.label ?? null;
  if (threshold.k === 1) return `Any of ${threshold.n} keys`;
  if (threshold.k < threshold.n) return `${threshold.k} of ${threshold.n} keys`;
  return `Keys ${joinWords(named.map((key) => letterOf(key.label)), "and")}`;
}

/** "signs" when one key does, "sign" when several must. */
function keyVerb(condition: Condition): string {
  const threshold = keyThreshold(condition);
  return threshold === null || threshold.k === 1 ? "signs" : "sign";
}

/** The one threshold a multisig comes down to. The core splits a 1-of-n
    into one branch per key, as it does every "or": here the branches
    are one threshold again, so the sentence and the digest count them
    all rather than reading the first alone. */
function multisigCondition(snapshot: PolicySnapshot): Condition | null {
  const [first, ...rest] = snapshot.branches;
  if (!first) return null;
  if (rest.length === 0) return first.condition;
  return {
    kind: "thresh",
    k: 1,
    n: snapshot.branches.length,
    items: snapshot.branches.map((branch) => branch.condition),
  };
}

// --- conditions -----------------------------------------------------------

/** A condition in words. Flat when every member is a key or a lock:
    "Any 2 of Key A, Key B, Key C", "Key B and a wait of 52 560 blocks".
    A threshold over thresholds gets a lead and one line per member,
    and anything deeper stays inline in parentheses: one level of
    indentation is all a card can carry. */
export interface ConditionOutline {
  text: string;
  items: string[];
}

export function conditionOutline(condition: Condition, keys: PolicyKey[]): ConditionOutline {
  if (condition.kind === "thresh" && condition.items.some((item) => item.kind === "thresh")) {
    return {
      text: `${lead(condition.k, condition.n)}:`,
      items: condition.items.map((item) => capitalize(phrase(item, keys))),
    };
  }
  return { text: capitalize(phrase(condition, keys)), items: [] };
}

function lead(k: number, n: number): string {
  if (k === n) return "All of";
  if (k === 1) return "One of";
  return `Any ${k} of`;
}

function phrase(condition: Condition, keys: PolicyKey[]): string {
  switch (condition.kind) {
    case "key":
      return labelOf(condition.key_id, keys);
    case "after":
      return condition.lock.kind === "height"
        ? `block ${groupThousands(String(condition.lock.height))} or later`
        : `${formatDate(condition.lock.unix)} or later`;
    case "older":
      return condition.lock.kind === "blocks"
        ? `a wait of ${formatBlocks(condition.lock.blocks)}`
        : `a wait of ${formatDuration(condition.lock.seconds)}`;
    case "preimage":
      return `the secret behind a ${condition.hash} hash`;
    case "thresh": {
      const parts = condition.items.map((item) =>
        item.kind === "thresh" ? `(${phrase(item, keys)})` : phrase(item, keys),
      );
      if (condition.k === condition.n) return joinWords(parts, "and");
      if (condition.k === 1) return joinWords(parts, "or");
      return `any ${condition.k} of ${parts.join(", ")}`;
    }
  }
}

/** "a", "a and b", "a, b and c". */
function joinWords(parts: string[], word: string): string {
  if (parts.length < 2) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} ${word} ${parts[parts.length - 1]}`;
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// --- timelocks ------------------------------------------------------------

/** Whether a lock is set in time, a date or a wait in seconds: the time
    of a block opens it, not a height. */
export function isTimeBased(timelock: Timelock): boolean {
  const kind = timelock.lock.lock.kind;
  return kind === "time" || kind === "seconds";
}

export function hasTimeBasedLocks(snapshot: PolicySnapshot): boolean {
  return snapshot.branches.some((branch) => branch.timelocks.some(isTimeBased));
}

/** What an absolute lock still ahead has left; null for any other state. */
export function lockedUntil(state: LockState): Remaining | null {
  return state.kind === "locked" ? state.until : null;
}

/** Whether any figure is known. A wallet that never synced has no tip
    to measure an absolute lock from, and every figure is null. */
export function known(remaining: Remaining): boolean {
  return (
    remaining.remaining_blocks !== null ||
    remaining.remaining_seconds !== null ||
    remaining.unlocks_at_unix !== null
  );
}

/** One lock as a line: what it counts, and what that comes to. An
    optional lock says so: the policy names it, but the branch can be
    spent without it. */
export function timelockText(timelock: Timelock): string {
  const inner = timelock.lock.lock;
  const { state } = timelock;
  let text: string;
  switch (inner.kind) {
    case "blocks":
      text = `${formatBlocks(inner.blocks)} after the coin arrives ≈ ${durationWords(
        inner.blocks * BLOCK_SECONDS,
      )}`;
      break;
    case "seconds":
      text = `${groupThousands(String(inner.seconds))} seconds after the coin arrives ≈ ${durationWords(
        inner.seconds,
      )}`;
      break;
    case "height":
    case "time": {
      text =
        inner.kind === "height"
          ? `Block ${groupThousands(String(inner.height))}`
          : `After ${formatDate(inner.unix)}`;
      const left = lockedUntil(state)?.remaining_seconds ?? null;
      if (left !== null) {
        text += ` ≈ in ${durationWords(left)}`;
      } else if (state.kind === "unlocked") {
        text += " · reached";
      }
      break;
    }
  }
  return timelock.required ? text : `${text} (optional)`;
}

// --- state ----------------------------------------------------------------

export type StatusGlyph = "check" | "clock" | "coins" | "lock";

export interface BranchStatus {
  /** The core's tone, as the pill takes it. */
  tone: BranchTone;
  glyph: StatusGlyph;
  text: string;
  /** The coins whose relative lock has run out and that the next block
      opens, on a line of their own under the pill: "2 waiting for a
      block". Null when there is none. */
  waiting: string | null;
}

/** "1 432 blocks ≈ 10 days" when the figure is in blocks, "10 days"
    when it is in time alone. */
export function remainingWords(remaining: Remaining): string {
  const time =
    remaining.remaining_seconds === null ? null : durationWords(remaining.remaining_seconds);
  if (remaining.remaining_blocks !== null) {
    const blocks = formatBlocks(remaining.remaining_blocks);
    return time === null ? blocks : `${blocks} ≈ ${time}`;
  }
  return time ?? "an unknown time";
}

/** The time alone, for a clause: "10 days". */
function remainingTime(remaining: Remaining): string {
  if (remaining.remaining_seconds !== null) return durationWords(remaining.remaining_seconds);
  if (remaining.remaining_blocks !== null) return formatBlocks(remaining.remaining_blocks);
  return "an unknown time";
}

function coinsPhrase(unlocked: number, total: number): string {
  return `${groupThousands(String(unlocked))} of ${groupThousands(String(total))} coin${
    total === 1 ? "" : "s"
  } unlocked`;
}

/** The state pill of a branch: tone, glyph and words. The tone is the
    core's — Lichen when open, orange in the last stretch, Ambre under
    the threshold of the timelock alerts, neutral before — and the glyph
    and the words say it without the colour. */
export function branchStatus(branch: PolicyBranch): BranchStatus {
  const { state, tone } = branch;
  switch (state.kind) {
    case "spendable_now":
      return { tone, glyph: "check", text: "Spendable now", waiting: null };
    case "locked":
      // No tip to measure from: locked, for an unknown time.
      if (!known(state.until)) return { tone, glyph: "clock", text: "Locked", waiting: null };
      return { tone, glyph: "clock", text: `In ${remainingWords(state.until)}`, waiting: null };
    case "per_coin": {
      // The pill keeps to the count: how long the next coin waits is the
      // countdown's to say, and the coins a block away have a line of
      // their own.
      const total = state.unlocked + state.waiting + state.locked;
      return {
        tone,
        // Every coin open: the check the core's tone calls for.
        glyph: tone === "confirmed" ? "check" : "clock",
        text: coinsPhrase(state.unlocked, total),
        waiting:
          state.waiting > 0 ? `${groupThousands(String(state.waiting))} waiting for a block` : null,
      };
    }
    case "no_coins":
      return { tone, glyph: "coins", text: "No coins yet", waiting: null };
    case "needs_preimage":
      return { tone, glyph: "lock", text: "Needs a secret", waiting: null };
  }
}

/** What stands under a branch, on the way to its opening. */
export type Countdown =
  /** The coin that opens first, and how long it still waits. */
  | {
      kind: "next_coin";
      remaining: Remaining;
      tone: BranchTone;
      /** The share of the wait behind it, 0 to 1. Null when a fixed
          height or date decides: that wait has no start to measure from. */
      progress: number | null;
      /** Whether to say how to start the wait over: once it is near, and
          only where moving the coin does it. */
      refresh: boolean;
    }
  /** A fixed height or date, the same for every coin. */
  | { kind: "fixed"; remaining: Remaining; tone: BranchTone }
  /** A coin waits, for a time nobody knows before the first sync. */
  | { kind: "unknown" }
  /** Every coin has done its wait. */
  | { kind: "open" };

export function countdown(branch: PolicyBranch): Countdown | null {
  const { state, tone, wait } = branch;
  if (state.kind === "locked") {
    return known(state.until) ? { kind: "fixed", remaining: state.until, tone } : null;
  }
  if (state.kind !== "per_coin") return null;
  if (state.next === null) return tone === "confirmed" ? { kind: "open" } : null;
  // Before the first sync there is no tip to count the coin from: that
  // it waits is known, for how long is not yet. No figure, no date, no
  // bar.
  if (!known(state.next)) return { kind: "unknown" };
  const left = state.next.remaining_seconds;
  return {
    kind: "next_coin",
    remaining: state.next,
    tone,
    progress:
      wait === null || left === null
        ? null
        : Math.min(1, Math.max(0, (wait.total_seconds - left) / wait.total_seconds)),
    refresh: wait !== null && wait.restartable && (tone === "pending" || tone === "imminent"),
  };
}

/** The share of a wait that is not over, as a whole percentage. It stops
    at 99: the hundredth is the opening itself. */
export function waitPercent(progress: number): number {
  return Math.min(99, Math.round(progress * 100));
}

/** The same as it is written: "67%", "<1%" once a block has counted. */
export function waitShare(progress: number): string {
  return progress > 0 && progress < 0.01 ? "<1%" : `${waitPercent(progress)}%`;
}

/** What is left, on its own: "≈ 70 days left", "Under a minute left".
    In blocks when the time is not known. */
export function leftWords(remaining: Remaining): string {
  const { remaining_seconds: seconds, remaining_blocks: blocks } = remaining;
  if (seconds === null) return blocks === null ? "Unknown time left" : `${formatBlocks(blocks)} left`;
  const words = durationWords(seconds);
  return words.startsWith("under") ? `${capitalize(words)} left` : `≈ ${words} left`;
}

/** The step of a wait that is near, in a word: a branch further off, or
    open, has none. */
export function stepWord(tone: BranchTone): "Soon" | "Very soon" | null {
  if (tone === "pending") return "Soon";
  return tone === "imminent" ? "Very soon" : null;
}

// --- sentences ------------------------------------------------------------

/** The policy in a sentence or two, for the head of the page. */
export function describePolicy(snapshot: PolicySnapshot): string {
  switch (snapshot.kind) {
    case "address":
      return "An address has no policy Gerfaut can read.";
    case "single_key":
      return "One key signs. Any coin is spendable now.";
    case "multisig": {
      const condition = multisigCondition(snapshot);
      const subject = condition ? keySubject(condition, snapshot.keys) : null;
      return condition && subject
        ? `${subject} ${keyVerb(condition)}${repeatWords(condition, snapshot.keys, subject)}.`
        : "";
    }
    case "miniscript":
      return snapshot.branches.map((branch) => branchSentence(branch, snapshot)).join(" ");
  }
}

/** The roles a sentence names. The primary path is the default and
    needs no word; an "other" path — one behind a secret, a fourth
    timelocked one — has no word that says it right. Both are named
    by their keys instead. */
type NamedRole = Extract<BranchRole, "recovery" | "emergency">;

function isNamedRole(role: BranchRole): role is NamedRole {
  return role === "recovery" || role === "emergency";
}

/** One branch as a sentence: who can spend, then under what lock. */
function branchSentence(branch: PolicyBranch, snapshot: PolicySnapshot): string {
  const clauses = lockedTogether(branch).map(lockClause);
  const secret = branch.state.kind === "needs_preimage";
  if (secret) clauses.push(...preimageClauses(branch.condition));
  const tail = clauses.length > 0 ? ` ${joinWords(clauses, "and")}` : "";
  const end = (subject: string) =>
    `${tail}${repeatWords(branch.condition, snapshot.keys, subject)}.`;
  if (isNamedRole(branch.role)) {
    const role = roleSubject(branch.condition, branch.role, snapshot.keys);
    return `${role} can spend${end(role)}`;
  }
  const subject = keySubject(branch.condition, snapshot.keys);
  if (subject === null) {
    const spelled = plainSubject(branch.condition, snapshot.keys);
    return `${spelled} can spend${end(spelled)}`;
  }
  return `${subject} ${secret ? "can spend" : keyVerb(branch.condition)}${end(subject)}`;
}

/** "A recovery key", "An emergency key", "Any of 2 recovery keys",
    "Any 2 of 3 recovery keys", "Both emergency keys"; the keys spelled
    out when no count says them right. */
function roleSubject(condition: Condition, role: NamedRole, keys: PolicyKey[]): string {
  const threshold = keyThreshold(condition);
  if (threshold === null) return plainSubject(condition, keys);
  if (threshold.n === 1) return `${role === "emergency" ? "An" : "A"} ${role} key`;
  if (threshold.k === 1) return `Any of ${threshold.n} ${role} keys`;
  if (threshold.k < threshold.n) return `Any ${threshold.k} of ${threshold.n} ${role} keys`;
  return threshold.n === 2 ? `Both ${role} keys` : `All ${threshold.n} ${role} keys`;
}

/** The condition spelled out, less the locks and secrets the tail of
    the sentence states: "Key A and any 2 of Key B, Key C, Key D".
    "Anyone" when nothing is left, for a path with no key at all. */
function plainSubject(condition: Condition, keys: PolicyKey[]): string {
  const rest = withoutRequired(condition);
  return rest === null ? "Anyone" : capitalize(phrase(rest, keys));
}

/** The condition without what the branch cannot be spent without: the
    locks and secrets along its "and"s, which the sentence states after
    the subject. A lock under a threshold that can be met without it
    stays, as the outline keeps it. Null when nothing is left. */
function withoutRequired(condition: Condition): Condition | null {
  switch (condition.kind) {
    case "key":
      return condition;
    case "after":
    case "older":
    case "preimage":
      return null;
    case "thresh": {
      if (condition.k !== condition.n) return condition;
      const items = condition.items.map(withoutRequired).filter((item) => item !== null);
      if (items.length === 0) return null;
      if (items.length === 1) return items[0];
      return { kind: "thresh", k: items.length, n: items.length, items };
    }
  }
}

function lockClause(timelock: Timelock): string {
  const inner = timelock.lock.lock;
  const { state } = timelock;
  switch (inner.kind) {
    case "blocks":
      return `once a coin has waited ${formatDuration(inner.blocks * BLOCK_SECONDS)}`;
    case "seconds":
      return `once a coin has waited ${formatDuration(inner.seconds)}`;
    case "height":
    case "time": {
      const at =
        inner.kind === "height"
          ? `block ${groupThousands(String(inner.height))}`
          : formatDate(inner.unix);
      if (state.kind === "unlocked") return `now that ${at} has passed`;
      const left = lockedUntil(state)?.remaining_seconds ?? null;
      return left === null ? `after ${at}` : `after ${at}, ${formatDuration(left)} from now`;
    }
  }
}

/** The secrets a branch cannot be spent without: those along its
    "and"s, like the locks the tail states. */
function preimageClauses(condition: Condition): string[] {
  if (condition.kind === "preimage") return [`with the secret behind a ${condition.hash} hash`];
  if (condition.kind !== "thresh" || condition.k !== condition.n) return [];
  return condition.items.flatMap(preimageClauses);
}

// --- digest ---------------------------------------------------------------

/** The policy in as few words as a balance-card row can hold, in the
    grammar of the count rows above it: a lead figure and its tail.
    "1 key", "2 of 3 keys", "Recovery in 142 days", "1 address". */
export interface PolicyDigest {
  figure: string;
  label: string;
}

export function policyDigest(snapshot: PolicySnapshot): PolicyDigest {
  switch (snapshot.kind) {
    case "address":
      return { figure: "1", label: "address" };
    case "single_key":
      return { figure: "1", label: "key" };
    case "multisig":
      return keysDigest(snapshot);
    case "miniscript": {
      const named = digestBranch(snapshot);
      if (!named) return keysDigest(snapshot);
      const { branch } = named;
      // The first path waits: its coins are counted.
      if (branch === snapshot.branches[0] && branch.state.kind === "per_coin") {
        const { unlocked, waiting, locked } = branch.state;
        const total = unlocked + waiting + locked;
        return {
          figure: `${groupThousands(String(unlocked))} of ${groupThousands(String(total))}`,
          label: `coin${total === 1 ? "" : "s"} unlocked`,
        };
      }
      return { figure: named.name, label: stateWords(branch) };
    }
  }
}

/** The branch the digest speaks of, under the name it gives it. */
export interface NamedBranch {
  name: string;
  branch: PolicyBranch;
}

/** Which branch the digest of a Miniscript policy speaks of. A primary
    path that waits is the wallet's only way to spend: where it stands
    comes before any later path's, under "Spendable". Otherwise the
    first later path with a key, under its own label. Null when the
    keys are all the digest can say: no such path, a policy of another
    kind, or a primary lock nothing is known of before the first sync. */
export function digestBranch(snapshot: PolicySnapshot): NamedBranch | null {
  if (snapshot.kind !== "miniscript") return null;
  const { branches } = snapshot;
  const [primary] = branches;
  if (!primary) return null;
  if (primary.state.kind === "locked" && !known(primary.state.until)) return null;
  if (!primary.spendable_now) return { name: "Spendable", branch: primary };
  const timed = branches.find(
    (branch) =>
      branch.role !== "primary" && conditionKeys(branch.condition, snapshot.keys).length > 0,
  );
  return timed ? { name: timed.label, branch: timed } : null;
}

/** The branch whose coins the UTXOs table reads: the one the digest
    names, when the core reads it coin by coin. A branch with no lock,
    or one a secret decides, lists no coin, and gets no column. */
export function coinBranch(snapshot: PolicySnapshot): NamedBranch | null {
  const named = digestBranch(snapshot);
  return named && named.branch.coins.length > 0 ? named : null;
}

/** Whether a required absolute lock of the branch is still ahead. */
function absoluteAhead(branch: PolicyBranch): boolean {
  return branch.timelocks.some(
    (timelock) =>
      timelock.required && timelock.lock.kind === "absolute" && timelock.state.kind !== "unlocked",
  );
}

/** What is left to a coin whose count has not started, in seconds: the
    whole relative wait, but only when no absolute lock the branch needs
    still stands. One further off keeps the coin longer, and the core
    does not say by how much: zero then. */
function wholeWait(branch: PolicyBranch): number {
  return absoluteAhead(branch) ? 0 : relativeWait(branch);
}

/** Where one coin stands on a branch, in the digest's words. */
export interface CoinWords {
  /** The tail after the branch's name: "in 142 days", "unlocked". */
  text: string;
  tone: BranchTone;
  glyph: "check" | "clock";
}

/** One coin of the wallet on the branch the digest names, in the words
    the digest gives the nearest coin: "in 142 days", "unlocked", or
    "locked" before the first sync. A coin whose count has not started,
    one not in a block yet, waits the whole lock: "after 1 year", as the
    digest says of a wallet with no coin. Null for a coin the branch
    does not list. */
export function coinWords(branch: PolicyBranch, outpoint: string): CoinWords | null {
  const coin = branch.coins.find((entry) => entry.outpoint === outpoint);
  if (!coin) return null;
  const { state, tone } = coin;
  switch (state.kind) {
    case "unlocked":
      return { text: "unlocked", tone, glyph: "check" };
    case "locked":
      return {
        text: known(state.until) ? `in ${remainingTime(state.until)}` : "locked",
        tone,
        glyph: "clock",
      };
    case "waiting": {
      const wait = wholeWait(branch);
      return {
        text: wait > 0 ? `after ${durationWords(wait)}` : "waiting for a block",
        tone,
        glyph: "clock",
      };
    }
  }
}

/** How far a coin is from opening: seconds, then blocks past the tip. */
export type CoinDelay = readonly [seconds: number, blocks: number];

/** How far each coin the branch lists is from opening, by outpoint: the
    delay `coinWords` puts in words, as figures to sort by. An open coin
    comes before any that waits, and a wait nobody can tell, "locked" or
    "waiting for a block", after every one that is known. */
export function coinDelays(branch: PolicyBranch): Map<string, CoinDelay> {
  const delay = (state: CoinState): CoinDelay => {
    switch (state.kind) {
      case "unlocked":
        return [-1, 0];
      case "locked": {
        const { remaining_seconds: seconds, remaining_blocks: blocks } = state.until;
        return [seconds ?? (blocks === null ? Infinity : blocks * BLOCK_SECONDS), blocks ?? 0];
      }
      case "waiting":
        return [wholeWait(branch) || Infinity, 0];
    }
  };
  return new Map(branch.coins.map((coin) => [coin.outpoint, delay(coin.state)]));
}

/** The nearest first, as the core ranks them: long after the last sync,
    several coins can be down to the one block that is always left, and
    the blocks past the tip tell them apart. */
export function compareDelays(a: CoinDelay, b: CoinDelay): number {
  const part = a[0] === b[0] ? 1 : 0;
  return a[part] === b[part] ? 0 : a[part] < b[part] ? -1 : 1;
}

/** "1 key", "2 of 3 keys", "Any of 3 keys": the keys alone. A choice
    among places where one key stands twice is no choice among that many
    keys: the row then only counts them. */
function keysDigest(snapshot: PolicySnapshot): PolicyDigest {
  const condition = multisigCondition(snapshot);
  const threshold = condition ? keyThreshold(condition) : null;
  const repeats =
    condition !== null && threshold !== null && threshold.k < threshold.n
      ? repeatedKeys(condition).size > 0
      : false;
  if (threshold && threshold.n > 1 && !repeats) {
    const figure = threshold.k === 1 ? `Any of ${threshold.n}` : `${threshold.k} of ${threshold.n}`;
    return { figure, label: "keys" };
  }
  const count = snapshot.keys.length;
  return { figure: groupThousands(String(count)), label: count === 1 ? "key" : "keys" };
}

/** The tail after a branch's name: "in 142 days", "after 1 year",
    "unlocked", "waiting for a block", "needs a secret". */
function stateWords(branch: PolicyBranch): string {
  const { state } = branch;
  switch (state.kind) {
    case "spendable_now":
      return "unlocked";
    case "locked":
      return known(state.until) ? `in ${remainingTime(state.until)}` : "locked";
    case "per_coin":
      if (state.next) return known(state.next) ? `in ${remainingTime(state.next)}` : "locked";
      return state.locked === 0 && state.waiting === 0 ? "unlocked" : "waiting for a block";
    case "no_coins": {
      const wait = relativeWait(branch);
      return wait > 0 ? `after ${durationWords(wait)}` : "locked";
    }
    case "needs_preimage":
      return "needs a secret";
  }
}
