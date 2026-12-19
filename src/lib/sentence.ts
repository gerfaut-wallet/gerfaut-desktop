/** The core writes its reasons in lower case, without a full stop, to
    sit inside a longer sentence. Shown on their own, they start with a
    capital and end with a full stop. A first word that names something,
    a host, a path or an address (`mempool.space did not answer`), keeps
    its case: capitalized, it would no longer be that name. */
export function sentence(words: string): string {
  const trimmed = words.trim();
  if (trimmed.length === 0) return "No reason was given.";
  const first = trimmed.split(/\s/, 1)[0].replace(/[.,:;!?]+$/, "");
  const opened = /[./:@\d]/.test(first)
    ? trimmed
    : trimmed[0].toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(opened) ? opened : `${opened}.`;
}
