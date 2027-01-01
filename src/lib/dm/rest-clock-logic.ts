import {
  describeDuration,
  formatDate,
  MINUTES_PER_DAY,
  MINUTES_PER_HOUR,
  restMinutes,
  type CampaignClock,
  type Instant,
} from "@/lib/dm/calendar";

// Keep total hours even across midnight. Rounding a partial hour could
// recommend starting a minute too soon for the next rest to count.
function elapsed(minutes: number): string {
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  const remainder = minutes % MINUTES_PER_HOUR;
  if (!hours) return describeDuration(remainder);
  return `${hours} hour${hours === 1 ? "" : "s"}${remainder ? ` ${describeDuration(remainder)}` : ""}`;
}

// Both the narrator and Ask read this snapshot. restEnds also moves on a
// short rest. Only longRests is the clock that whoGainsLongRest checks.
export function restClockRecord(
  clock: CampaignClock,
  sheets: readonly { id: string; name: string }[],
  variant: Parameters<typeof restMinutes>[1],
): string {
  const { instant: now, calendar } = clock;
  const duration = restMinutes("long", variant);
  const date = (at: Instant) => formatDate(calendar, at);
  const groups = new Map<Instant | undefined, string[]>();
  for (const sheet of sheets) {
    const end = clock.longRests?.[sheet.id];
    const names = groups.get(end) ?? [];
    names.push(JSON.stringify(sheet.name));
    groups.set(end, names);
  }

  const lines = [
    `Long rest duration ${describeDuration(duration)}. Effective long rests must END at least 24 hours apart per character. Short rests and ineffective long rests do not reset this timer. Times below assume a new uninterrupted rest and cover timing only.`,
  ];
  const schedule = (start: Instant) =>
    `earliest start ${start === now ? "now" : `${date(start)} (wait ${elapsed(start - now)})`}, finish ${date(start + duration)}`;
  let partyStart = now;
  for (const [end, names] of groups) {
    const start = end === undefined ? now : Math.max(now, end + MINUTES_PER_DAY - duration);
    partyStart = Math.max(partyStart, start);
    const last = end === undefined
      ? "no effective long rest recorded, elapsed time unknown"
      : `last effective long rest ended ${date(end)} (${end <= now ? `${elapsed(now - end)} ago` : "record is ahead of the clock"})`;
    lines.push(`${names.join(", ")}: ${last}. ${schedule(start)}.`);
  }
  if (groups.size > 1) lines.push(`Whole party: ${schedule(partyStart)}.`);
  return lines.join("\n");
}
