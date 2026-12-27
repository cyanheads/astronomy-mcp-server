/**
 * @fileoverview Translate catalog names to Horizons commands and CAD object selectors.
 * @module services/jpl/designation
 */

interface Designation {
  command: string;
  /** A supplied name must agree with the resolved record before returning data. */
  name?: string;
  selector: string;
}

const provisional = /^\d{4} (?:[A-Z]{1,2}\d*(?:-[A-Z]+)?|P-L|T-[123])$/i;
const comet = /^([CPDX]\/\d{4} [A-Z]{1,2}\d*(?:-[A-Z]+)?) \(([^()]+)\)$/i;
const numberedComet = /^(\d+[PDI](?:-[A-Z]+)?)(?:\/(.+))?$/i;
const asteroid = /^(?:\((\d+)\)|(\d+)) (.+)$/;

/** Explicit Horizons syntax takes precedence. CAD uses only its object identifier. */
export function parseDesignation(input: string): Designation {
  if (input.includes(';') || input.includes('=')) {
    const selector =
      input
        .split(';', 1)[0]
        ?.trim()
        .replace(/^DES\s*=\s*/i, '') ?? '';
    return { command: input, selector: selector.toUpperCase() };
  }
  const text = input.trim().replace(/ +/g, ' ');
  const match = numberedComet.exec(text) ?? comet.exec(text);
  if (match?.[1]) {
    let id = match[1].toUpperCase();
    let name = match[2];
    // CAD's full name appends a fragment to the discoverer, Horizons puts it on the ID.
    const dash = name?.lastIndexOf('-') ?? -1;
    if (name && dash > 0 && /^\d+[PD]$/.test(id) && /^[A-Z]{1,2}$/i.test(name.slice(dash + 1))) {
      id += name.slice(dash).toUpperCase();
      name = name.slice(0, dash);
    }
    const suffix = /^\d+I$/.test(id) ? '' : 'CAP;NOFRAG';
    return {
      command: `DES=${id};${suffix}`,
      selector: id,
      ...(name ? { name } : {}),
    };
  }
  if (!provisional.test(text)) {
    const numbered = asteroid.exec(text);
    const selector = numbered?.[1] ?? numbered?.[2];
    if (selector && numbered?.[3]) return { command: `${selector};`, selector, name: numbered[3] };
  }
  // CAD distinguishes comet designations from asteroid codes by their prefix.
  return { command: input, selector: text.toUpperCase() };
}

function folded(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[’‘ʼ]/g, "'")
    .trim()
    .replace(/ +/g, ' ')
    .toLowerCase();
}

/**
 * Horizons may use the current numbered comet name instead of its original designation,
 * or put a provisional designation in parentheses. Compare whole names, never substrings.
 */
export function matchesTarget(name: string, target: string): boolean {
  const wanted = folded(name);
  const label = folded(target);
  const body = label.replace(/^(?:\d+[pdi](?:-[a-z]+)?\/|\d+ )/, '');
  if (wanted === body || wanted === label) return true;
  const start = body.indexOf(' (');
  const plain = start < 0 ? body : body.slice(0, start);
  if (wanted === plain) return true;
  if (
    /^\d+[pd]\//.test(label) &&
    plain.startsWith(wanted) &&
    /^-[a-z]{1,2}$/.test(plain.slice(wanted.length))
  )
    return true;
  if (
    /^\d+[pd](?:-[a-z]+)?\//.test(label) &&
    plain.startsWith(wanted) &&
    /^ \d+$/.test(plain.slice(wanted.length))
  )
    return true;
  // CAD prints the discoverer after a provisional comet designation.
  return /^[cpdx]\//.test(label) && start >= 0 && body.slice(start + 2, -1) === wanted;
}
