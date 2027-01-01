export const EMPTY_TURN_LINE = "The moment hangs there, waiting on the party's next move.";
export const RESOLVED_TURN_LINE =
  "Your action went through, and its dice and changes are on the table, but the GM gave no narration for it. Go on with your next move.";
export const TABLE_CHANGED_LINE =
  "The GM's dice and changes are on the table, but it gave no narration for them. Go on with your next move.";

// Older transcripts stored these in English after the dice markers. Never
// look up free-form narration or a tool's refusal as a catalog key.
export function translateEmptyTurn(line: string, t: (key: string) => string): string {
  return line === EMPTY_TURN_LINE || line === RESOLVED_TURN_LINE || line === TABLE_CHANGED_LINE ? t(line) : line;
}
