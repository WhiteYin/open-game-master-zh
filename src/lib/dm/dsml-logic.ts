import { cutSpans } from "./written-calls.ts";

// A backend may leave its native tool syntax in content. Recognize the
// prefix before the attributes arrive, even on a parameter with no wrapper.
export const DSML_START = /<\/?[｜|]{1,2}\s*DSML/i;
const MARK = "[｜|]{1,2}\\s*DSML\\s*[｜|]{1,2}\\s*";
const WRAPPER = "(?:function_|tool_)?calls";
// Old messages can lack the invoke line that named a tool. Cut the whole
// wrapper first, then standalone calls, parameters and stray closing tags.
// A block cut short owns the rest of the reply, but cannot run.
const BLOCK = new RegExp(
  `<${MARK}(${WRAPPER}|invoke|parameter)\\b[^>]*>[\\s\\S]*?(</${MARK}\\1\\s*>|$)|` +
  `</?${MARK}[^>]*(?:>|$)|</?[｜|]{1,2}\\s*D(?:S(?:ML?)?)?\\s*[｜|]?$`,
  "gi",
);
const INVOKE = new RegExp(
  `\\s*<${MARK}invoke\\s+name\\s*=\\s*(["'])([\\w.-]+)\\1\\s*>([\\s\\S]*?)</${MARK}invoke\\s*>`,
  "iy",
);
const PARAMETER = new RegExp(
  `\\s*<${MARK}parameter\\s+name\\s*=\\s*(["'])([\\w.-]+)\\1\\s+string\\s*=\\s*(["'])(true|false)\\3\\s*>([\\s\\S]*?)</${MARK}parameter\\s*>`,
  "iy",
);

export type DsmlCall = { name: string; args: Record<string, unknown> };

// Consume every parameter. Skipping a malformed one could change the
// recipient or amount when a tool falls back to its defaults.
function readParameters(body: string): Record<string, unknown> | null {
  const args = new Map<string, unknown>();
  PARAMETER.lastIndex = 0;
  while (PARAMETER.lastIndex < body.length) {
    const field = PARAMETER.exec(body);
    if (!field || args.has(field[2]) || DSML_START.test(field[5])) {
      return null;
    }
    try {
      args.set(field[2], field[4].toLowerCase() === "true" ? field[5] : JSON.parse(field[5]));
    } catch {
      return null;
    }
  }
  return Object.fromEntries(args);
}

function readCalls(body: string): DsmlCall[] {
  const calls: DsmlCall[] = [];
  INVOKE.lastIndex = 0;
  while (INVOKE.lastIndex < body.length) {
    const invoke = INVOKE.exec(body);
    if (!invoke) {
      return [];
    }
    const args = readParameters(invoke[3].trim());
    if (args) {
      calls.push({ name: invoke[2], args });
    }
  }
  return calls;
}

// History and speech only cut spans. Only a fresh reply goes through the
// turn's tool catalogue and normal argument checks.
export function withoutDsml(text: string, calls?: DsmlCall[]): string {
  const spans = [];
  for (const match of text.matchAll(BLOCK)) {
    const block = match[0];
    spans.push({ start: match.index, end: match.index + block.length });
    if (calls && match[2] && match[1].toLowerCase() !== "parameter") {
      const body = match[1].toLowerCase() === "invoke" ? block : block.slice(block.indexOf(">") + 1, -match[2].length);
      calls.push(...readCalls(body.trim()));
    }
  }
  return cutSpans(text, spans);
}
