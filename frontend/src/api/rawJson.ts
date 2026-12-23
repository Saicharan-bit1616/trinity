/**
 * Strict, lossless JSON slice extractor for preserving exact server-emitted numeric tokens.
 *
 * Python distinguishes `int` (`15`) from `float` (`15.0`) when computing canonical SHA-256
 * hashes in `src/trinity/domain/_utils.py`. JavaScript `JSON.parse` + `JSON.stringify`
 * collapses `15.0` to `15`, which breaks `config_sha256` and `reproducibility_digest`
 * checks on `POST /api/replay`. Preserving the exact raw JSON slices for `outcome.trace`
 * and `outcome.report` keeps replay payloads byte-faithful without modifying the backend.
 */

const JSON_NUMBER_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

function skipWhitespace(source: string, start: number): number {
  let i = start;
  while (i < source.length) {
    const ch = source.charCodeAt(i);
    if (ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d) {
      i += 1;
    } else {
      break;
    }
  }
  return i;
}

function skipString(source: string, start: number): number {
  if (source.charCodeAt(start) !== 0x22) {
    return -1;
  }
  let i = start + 1;
  while (i < source.length) {
    const ch = source.charCodeAt(i);
    if (ch < 0x20) {
      // Unescaped control characters are invalid in JSON strings.
      return -1;
    }
    if (ch === 0x5c) {
      if (i + 1 >= source.length) {
        return -1;
      }
      i += 2;
      continue;
    }
    if (ch === 0x22) {
      // Confirm full JSON string escape syntax (including \uXXXX).
      try {
        JSON.parse(source.slice(start, i + 1));
      } catch {
        return -1;
      }
      return i + 1;
    }
    i += 1;
  }
  return -1;
}

function skipValue(source: string, start: number): number {
  const i = skipWhitespace(source, start);
  if (i >= source.length) {
    return -1;
  }
  const ch = source.charCodeAt(i);
  if (ch === 0x22) {
    return skipString(source, i);
  }
  if (ch === 0x7b || ch === 0x5b) {
    // Iterative balanced container scan validating exact bracket/brace pairs.
    const stack: number[] = [ch === 0x7b ? 0x7d : 0x5d];
    let j = i + 1;
    while (j < source.length) {
      const c = source.charCodeAt(j);
      if (c === 0x22) {
        const next = skipString(source, j);
        if (next === -1) {
          return -1;
        }
        j = next;
        continue;
      }
      if (c === 0x7b) {
        stack.push(0x7d);
      } else if (c === 0x5b) {
        stack.push(0x5d);
      } else if (c === 0x7d || c === 0x5d) {
        const expected = stack.pop();
        if (expected !== c) {
          return -1;
        }
        if (stack.length === 0) {
          return j + 1;
        }
      }
      j += 1;
    }
    return -1;
  }
  // Primitive literal (strict JSON number, true, false, or null).
  let j = i;
  while (j < source.length) {
    const c = source.charCodeAt(j);
    if (
      c === 0x2c || // ','
      c === 0x7d || // '}'
      c === 0x5d || // ']'
      c === 0x20 ||
      c === 0x09 ||
      c === 0x0a ||
      c === 0x0d
    ) {
      break;
    }
    j += 1;
  }
  if (j <= i) {
    return -1;
  }
  const token = source.slice(i, j);
  if (
    token === "true" ||
    token === "false" ||
    token === "null" ||
    JSON_NUMBER_RE.test(token)
  ) {
    return j;
  }
  return -1;
}

interface ObjectScanResult {
  readonly endIndex: number;
  readonly properties: ReadonlyMap<string, string>;
}

/**
 * Scan a JSON object strictly: validates delimiters, rejects duplicate keys,
 * and returns raw member slices keyed by decoded property name.
 */
function scanObject(source: string, start: number): ObjectScanResult | null {
  let i = skipWhitespace(source, start);
  if (i >= source.length || source.charCodeAt(i) !== 0x7b) {
    return null;
  }
  i = skipWhitespace(source, i + 1);

  const properties = new Map<string, string>();
  if (i < source.length && source.charCodeAt(i) === 0x7d) {
    return { endIndex: i + 1, properties };
  }

  while (i < source.length) {
    if (source.charCodeAt(i) !== 0x22) {
      return null;
    }
    const keyEnd = skipString(source, i);
    if (keyEnd === -1) {
      return null;
    }
    let decodedKey: string;
    try {
      decodedKey = JSON.parse(source.slice(i, keyEnd)) as string;
    } catch {
      return null;
    }
    if (properties.has(decodedKey)) {
      // Reject duplicate keys rather than silently choosing an ambiguous occurrence.
      return null;
    }

    const colonPos = skipWhitespace(source, keyEnd);
    if (colonPos >= source.length || source.charCodeAt(colonPos) !== 0x3a) {
      return null;
    }
    const valueStart = skipWhitespace(source, colonPos + 1);
    const valueEnd = skipValue(source, valueStart);
    if (valueEnd === -1) {
      return null;
    }
    properties.set(decodedKey, source.slice(valueStart, valueEnd));

    const after = skipWhitespace(source, valueEnd);
    if (after >= source.length) {
      return null;
    }
    const delimiter = source.charCodeAt(after);
    if (delimiter === 0x7d) {
      return { endIndex: after + 1, properties };
    }
    if (delimiter === 0x2c) {
      i = skipWhitespace(source, after + 1);
      continue;
    }
    return null;
  }
  return null;
}

/**
 * Verify that `rawJson` contains a single syntactically valid JSON object
 * with optional surrounding whitespace and no trailing content.
 */
export function isRawJsonObject(rawJson: string): boolean {
  if (rawJson.length === 0) {
    return false;
  }
  const scanned = scanObject(rawJson, 0);
  if (scanned === null) {
    return false;
  }
  if (skipWhitespace(rawJson, scanned.endIndex) !== rawJson.length) {
    return false;
  }
  try {
    const parsed: unknown = JSON.parse(rawJson);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

export interface RawReplaySlices {
  readonly traceJson: string;
  readonly reportJson: string;
}

/**
 * Extract the exact raw JSON object slices for `outcome.trace` and `outcome.report`
 * from a serialized `InvestigateResponse` body. Returns `null` if invalid, ambiguous,
 * non-object, or containing trailing non-whitespace content.
 */
export function extractRawReplaySlices(rawInvestigateJson: string): RawReplaySlices | null {
  const root = scanObject(rawInvestigateJson, 0);
  if (root === null) {
    return null;
  }
  if (skipWhitespace(rawInvestigateJson, root.endIndex) !== rawInvestigateJson.length) {
    return null;
  }

  const outcomeJson = root.properties.get("outcome");
  if (outcomeJson === undefined) {
    return null;
  }
  const outcome = scanObject(outcomeJson, 0);
  if (outcome === null || skipWhitespace(outcomeJson, outcome.endIndex) !== outcomeJson.length) {
    return null;
  }

  const traceJson = outcome.properties.get("trace");
  const reportJson = outcome.properties.get("report");
  if (traceJson === undefined || reportJson === undefined) {
    return null;
  }
  if (!isRawJsonObject(traceJson) || !isRawJsonObject(reportJson)) {
    return null;
  }

  return { traceJson, reportJson };
}
