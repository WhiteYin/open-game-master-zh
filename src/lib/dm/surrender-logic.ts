// A voluntary surrender lasts until explicitly withdrawn. A frightened,
// disarmed or fleeing enemy may still be fighting.
export const SURRENDERED = "surrendered";

export function namesSurrender(condition: string): boolean {
  return /^(?:surrendered|surrender|投降|已投降)$/i.test(condition.trim());
}

export function hasSurrendered(enemy: { conditions: readonly string[] }): boolean {
  return enemy.conditions.some(namesSurrender);
}
