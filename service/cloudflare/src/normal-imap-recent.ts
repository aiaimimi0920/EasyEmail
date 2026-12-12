import { HttpError } from "./http";

// UIDs are stable within an epoch. A sequence number is only an upper bound:
// expunges can move old mail to the left, while arrivals never move it right.
export interface HistoryRange { after: number; through: number; sequence: number }
const MAX_RANGES = 64;
const invalid = () => new HttpError(502, "imap_protocol_invalid");

export function checkedHistory(value: unknown, published: number): HistoryRange[] {
  const bad = () => new HttpError(409, "imap_uid_checkpoint_invalid");
  if (!Array.isArray(value) || value.length > MAX_RANGES) throw bad();
  let previous = 0;
  for (const range of value) {
    if (!range || !Number.isSafeInteger(range.after) || range.after < previous
      || !Number.isSafeInteger(range.through) || range.through <= range.after || range.through > published
      || !Number.isSafeInteger(range.sequence) || range.sequence < 1 || range.sequence > range.through) throw bad();
    previous = range.through;
  }
  return value;
}

export function recentWindow(published: number, upper: number, exists: number, history: HistoryRange[]) {
  if (!Number.isSafeInteger(exists) || exists < 0 || exists > upper || published > upper) throw invalid();
  // Prefer new arrivals. If many separate bursts have accumulated, finish the
  // latest unfinished range before admitting another, never discard an older one.
  const fresh = upper > published && history.length < MAX_RANGES;
  const range = fresh ? { after: published, through: upper, sequence: exists } : history.at(-1);
  const last = range ? Math.min(exists, range.sequence) : 0;
  const first = Math.max(1, last - 99);
  return { range, first, last, published: fresh ? upper : published, remaining: fresh ? history.slice() : history.slice(0, -1) };
}

// The only proof needed to reproduce a step is one bounded, complete sequence
// page. Both transport and staging compute the selection from the same checkpoint.
export function recentSelection(window: ReturnType<typeof recentWindow>, page: number[], upper: number) {
  const { range, first, last, published } = window, history = window.remaining.slice();
  if (page.length < last - first + 1) throw new HttpError(409, "imap_snapshot_changed");
  if (page.length > last - first + 1 || page.some((uid, i) => !Number.isSafeInteger(uid)
    || uid < first + i || uid > upper || (i > 0 && uid <= page[i - 1]))) throw invalid();
  const selected = range ? page.filter(uid => uid > range.after && uid <= range.through).slice(-3) : [];
  if (range && page.length) {
    // An expunge since the previous sync may leave this entire page above the
    // pending interval. In that case advance the sequence bound, not the UID floor.
    const index = selected.length ? page.indexOf(selected[0]) : 0;
    const through = Math.min(range.through, page[index] - 1);
    const sequence = first + index - 1;
    if (through > range.after && sequence > 0 && (index === 0 || page[index - 1] > range.after)) {
      history.push({ after: range.after, through, sequence });
    }
  }
  return { selected, history, published, complete: published === upper && !history.length };
}
