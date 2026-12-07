// Reads a stack's top-level `.tf` files, with no OCI call, and names each managed resource or module that the report
// step's `depends_on` leaves out, and each entry there that names nothing: the report step must depend on every other
// resource of the stack, so a report is stored only from an apply that built the rest.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** The report step: the module block whose `depends_on` must name every other resource. */
export const REPORT_MODULE = 'report';

/** `text` with `#` and `//` comments removed, outside strings. */
function stripComments(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      let inString = false;
      for (let i = 0; i < line.length; i += 1) {
        const c = line[i];
        if (c === '"' && line[i - 1] !== '\\') inString = !inString;
        if (!inString && (c === '#' || (c === '/' && line[i + 1] === '/'))) return line.slice(0, i);
      }
      return line;
    })
    .join('\n');
}

/** The body of the block that opens at `open` (the index of its `{`). */
function blockBody(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  throw new Error('a block is not closed');
}

export interface OrderResult {
  /** Managed resources and modules the report step does not depend on. */
  missing: string[];
  /** `depends_on` entries naming no resource or module of the stack. */
  unknown: string[];
}

/** Checks the stack whose `.tf` sources are `sources`. */
export function checkOrder(sources: string[]): OrderResult {
  const text = sources.map(stripComments).join('\n');
  const managed = new Set<string>();
  for (const m of text.matchAll(/^resource\s+"([^"]+)"\s+"([^"]+)"/gm)) managed.add(`${m[1]}.${m[2]}`);
  let report: string | undefined;
  for (const m of text.matchAll(/^module\s+"([^"]+)"\s*\{/gm)) {
    if (m[1] === REPORT_MODULE) report = blockBody(text, (m.index ?? 0) + m[0].length - 1);
    else managed.add(`module.${m[1]}`);
  }
  if (report === undefined) throw new Error(`no module "${REPORT_MODULE}" block`);
  const list = /\bdepends_on\s*=\s*\[([^\]]*)\]/.exec(report);
  const deps = new Set(
    (list?.[1] ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s !== ''),
  );
  return {
    missing: [...managed].filter((r) => !deps.has(r)).sort(),
    unknown: [...deps].filter((d) => !managed.has(d)).sort(),
  };
}

/** The sources of the stack at `dir`: its top-level `.tf` files. */
export async function stackSources(dir: string): Promise<string[]> {
  const names = (await readdir(dir)).filter((n) => n.endsWith('.tf')).sort();
  return Promise.all(names.map((n) => readFile(join(dir, n), 'utf8')));
}
