/**
 * @fileoverview Small-body index tables and deterministic Horizons COMMAND refusals.
 * @module services/horizons/designation-errors
 */
import { invalidParams, type McpError, notFound } from '@cyanheads/mcp-ts-core/errors';

/** Major IDs are bare, small-body record numbers require the trailing semicolon. */
export const AMBIGUOUS_DESIGNATION_RECOVERY =
  'For major bodies pass a listed ID (e.g. "499" for Mars). For small bodies such as Halley pass a listed record number followed by ";" or use "DES=1P;CAP;NOFRAG" for the parent comet (e.g. "DES=73P;CAP;NOFRAG" to exclude fragments).';

/** Both a failed search and a nonexistent record need a different identifier. */
export const BODY_NOT_FOUND_RECOVERY =
  'Use a record-resolving form: a numbered asteroid as "<number>;" (e.g. "433;"), a periodic comet as "DES=<designation>;CAP;NOFRAG" (e.g. "DES=1P;CAP;NOFRAG"), or a spacecraft as its negative SPK-ID. Verify the designation at ssd.jpl.nasa.gov/tools/sbdb_lookup.html.';

/** Safe to render for both HTTP 400 and COMMAND refusals in an HTTP 200 response. */
export const REQUEST_REJECTED_RECOVERY =
  'Horizons refuses this request the same way on every attempt, so do not retry it unchanged: correct the input the message names — the designation as a record-resolving form such as "433;", or the start, stop, step, or observer coordinates — then call again.';

/** The same disclosure limit applies to both kinds of selection table. */
export const MAX_DESIGNATION_CANDIDATES = 20;

interface SmallBody {
  designation: string;
  epoch_year?: number;
  id: string;
  name: string;
}

/** Column starts come from the separator because >MATCH DESIG< adds an extra column. */
function candidates(text: string): SmallBody[] {
  const lines = text.split('\n');
  const headerAt = lines.findIndex(
    (line) => line.includes('Record #') && line.includes('Primary Desig'),
  );
  const header = lines[headerAt];
  const separator = lines[headerAt + 1];
  if (!header || !separator) return [];
  const offsets = [...separator.matchAll(/-+/g)].map((m) => m.index);
  const columns = new Map(
    offsets.map((from, i) => [header.slice(from, offsets[i + 1]).trim(), from]),
  );
  const epoch = columns.get('Epoch-yr');
  const primary = columns.get('Primary Desig');
  const name = columns.get('Name') ?? columns.get('>MATCH NAME<');
  if (epoch === undefined || primary === undefined || name === undefined) return [];
  const epochEnd = offsets[offsets.indexOf(epoch) + 1];
  const rows: SmallBody[] = [];
  for (const line of lines.slice(headerAt + 2)) {
    const id = line.slice(0, epoch).trim();
    if (!/^\d+$/.test(id)) break;
    const year = line.slice(epoch, epochEnd).trim();
    rows.push({
      id,
      designation: line.slice(primary, name).trim(),
      name: line.slice(name).trim(),
      ...(/^-?\d+$/.test(year) ? { epoch_year: Number(year) } : {}),
    });
  }
  return rows;
}

function latestFirst(a: SmallBody, b: SmallBody): number {
  // JPL's asteroid record ranges precede the comet records starting at 90000001.
  const aComet = Number(a.id) >= 90_000_000;
  const bComet = Number(b.id) >= 90_000_000;
  if (aComet !== bComet) return aComet ? 1 : -1;
  if (!aComet) return 0;
  return (b.epoch_year ?? -Infinity) - (a.epoch_year ?? -Infinity) || Number(b.id) - Number(a.id);
}

function selection(input: string, text: string): McpError | undefined {
  const rows = candidates(text);
  if (!rows.length) return;
  if (rows.length > MAX_DESIGNATION_CANDIDATES) rows.sort(latestFirst);
  const shown = rows.slice(0, MAX_DESIGNATION_CANDIDATES);
  const listing = shown
    .map(
      (row) =>
        `${row.id}; (${[row.epoch_year, row.designation, row.name].filter((v) => v !== undefined && v !== '').join(', ')})`,
    )
    .join(', ');
  const disclosure = rows.length > shown.length ? `, showing ${shown.length}` : '';
  return invalidParams(
    `"${input}" matches ${rows.length} JPL Horizons small-body records${disclosure}: ${listing}.`,
    {
      reason: 'ambiguous_designation',
      recovery: { hint: AMBIGUOUS_DESIGNATION_RECOVERY },
      match_count: rows.length,
      candidates: shown,
    },
  );
}

/** Only classify recognized refusals in a response without an ephemeris. */
export function designationError(input: string, text: string): McpError | undefined {
  const missing = { reason: 'body_not_found', recovery: { hint: BODY_NOT_FOUND_RECOVERY } };
  if (/No matches found/i.test(text))
    return notFound(`JPL Horizons has no match for designation "${input}".`, missing);
  if (/Matching small-bodies:/i.test(text)) return selection(input, text);
  if (/^DXREAD: requested IOBJ= *\d+ is out of bounds,/m.test(text))
    return notFound(`JPL Horizons record for designation "${input}" is out of bounds.`, missing);
  if (/^No such record, positive values only/m.test(text))
    return notFound(
      `JPL Horizons found no record for designation "${input}". Record numbers must be positive.`,
      missing,
    );
  let cause: string;
  if (/^Missing operator in "/m.test(text)) cause = 'missing operator';
  else if (/^Missing value for keyword "/m.test(text)) cause = 'missing keyword value';
  else if (/^\*\*\* Error: EPOCH not specified for user-input elements/m.test(text))
    cause = 'EPOCH not specified for user-input elements';
  else return;
  return invalidParams(`JPL Horizons rejected designation "${input}": ${cause}.`, {
    reason: 'request_rejected',
    recovery: { hint: REQUEST_REJECTED_RECOVERY },
  });
}
