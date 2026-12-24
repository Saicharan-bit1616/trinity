import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  extractRawReplaySlices,
  getHealth,
  getScenarioManifest,
  investigate,
  listScenarios,
  replay,
  replayRaw,
} from "../api";
import { isRawJsonObject } from "../api/rawJson";
import { deriveConfidenceBand } from "../lib";

function jsonResponse(body: unknown, init: { status?: number; requestId?: string } = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (init.requestId) {
    headers["X-Request-ID"] = init.requestId;
  }
  return new Response(JSON.stringify(body), { status: init.status ?? 200, headers });
}

describe("Typed API client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches health and captures X-Request-ID", async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        jsonResponse(
          { status: "ok", engine_version: "0.3.0", api_version: "0.1.0" },
          { requestId: "req-health-1" },
        ),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await getHealth();
    expect(result.data).toEqual({ status: "ok", engine_version: "0.3.0", api_version: "0.1.0" });
    expect(result.requestId).toBe("req-health-1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/health",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("lists scenarios and encodes manifest bundle IDs", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            scenarios: [
              {
                scenario_id: "auth_permission_failure",
                bundle_id: "syn-auth",
                name: "Auth & Permission Failure",
                description: "Synthetic IAM test bundle.",
                created_at: null,
                evidence_categories: ["logs", "configuration"],
                artifact_count: 4,
                synthetic: true,
              },
            ],
          },
          { requestId: "req-scen-1" },
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            scenario_id: "auth_permission_failure",
            bundle_id: "syn-auth",
            schema_version: "1.0.0",
            created_at: null,
            description: "Synthetic IAM test bundle.",
            artifact_count: 1,
            total_size_bytes: 2048,
            evidence_categories: ["logs"],
            artifacts: [
              {
                artifact_id: "art-1",
                name: "app.log",
                relative_path: "logs/app.log",
                kind: "logs",
                media_type: "text/plain",
                size_bytes: 2048,
                sha256: "a".repeat(64),
                trust_level: "untrusted",
              },
            ],
            synthetic: true,
          },
          { requestId: "req-man-1" },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const scenarios = await listScenarios();
    expect(scenarios.data.scenarios).toHaveLength(1);
    expect(scenarios.requestId).toBe("req-scen-1");

    const manifest = await getScenarioManifest("auth/weird id");
    expect(manifest.requestId).toBe("req-man-1");
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/scenarios/auth%2Fweird%20id/manifest",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("parses structured backend error envelopes without retrying", async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        jsonResponse(
          { error: { code: "scenario_not_found", message: "Requested scenario was not found." } },
          { status: 404, requestId: "req-404" },
        ),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(investigate({ scenario_id: "unknown" })).rejects.toMatchObject({
      name: "ApiError",
      kind: "http",
      status: 404,
      code: "scenario_not_found",
      message: "Requested scenario was not found.",
      requestId: "req-404",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("handles network failures safely without retrying", async () => {
    const fetchMock = vi.fn(() => Promise.reject(new TypeError("Failed to fetch")));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getHealth()).rejects.toMatchObject({
      kind: "network",
      status: null,
      code: "network_error",
      requestId: null,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("propagates AbortError thrown while reading response.text()", async () => {
    const abortErr = new DOMException("The operation was aborted.", "AbortError");
    const fakeResponse = {
      ok: true,
      status: 200,
      headers: new Headers({ "Content-Type": "application/json", "X-Request-ID": "req-abort" }),
      text: () => Promise.reject(abortErr),
    } as unknown as Response;
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(fakeResponse)));

    await expect(getHealth()).rejects.toBe(abortErr);
  });

  it("handles non-JSON and malformed nested responses with ApiError", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("<html>502 Bad Gateway</html>", {
          status: 502,
          headers: { "Content-Type": "text/html", "X-Request-ID": "req-502" },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ unexpected: true }, { status: 200, requestId: "req-bad" }),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            scenarios: [
              {
                scenario_id: "s1",
                bundle_id: "b1",
                name: "Bad Categories",
                description: "desc",
                created_at: null,
                evidence_categories: [123],
                artifact_count: 1,
                synthetic: true,
              },
            ],
          },
          { status: 200, requestId: "req-nested" },
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            scenario_id: "s1",
            bundle_id: "b1",
            schema_version: "1.0.0",
            created_at: null,
            description: "desc",
            artifact_count: 1,
            total_size_bytes: 10,
            evidence_categories: ["logs"],
            artifacts: [{ artifact_id: "a1" }],
            synthetic: true,
          },
          { status: 200, requestId: "req-art" },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(listScenarios()).rejects.toMatchObject({
      kind: "parse",
      status: 502,
      requestId: "req-502",
    });

    try {
      await getHealth();
      expect.unreachable("Should have thrown ApiError");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).kind).toBe("malformed");
      expect((error as ApiError).requestId).toBe("req-bad");
    }

    await expect(listScenarios()).rejects.toMatchObject({
      kind: "malformed",
      requestId: "req-nested",
    });
    await expect(getScenarioManifest("s1")).rejects.toMatchObject({
      kind: "malformed",
      requestId: "req-art",
    });
  });

  it("rejects replay response with report_fully_authenticated=true or invalid checks_passed items", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          verification: {
            valid: true,
            trace_id: "tr-1",
            computed_digest: "a".repeat(64),
            checks_passed: [],
            discrepancies: [],
            reconstructed_actions: [],
            hypothesis_transitions: [],
            termination_reason: "no_more_actions",
            resource_usage: {},
          },
          verification_scope: "test",
          report_fully_authenticated: true,
          limitations: [],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          verification: {
            valid: true,
            trace_id: "tr-1",
            computed_digest: "a".repeat(64),
            checks_passed: [42],
            discrepancies: [],
            reconstructed_actions: [],
            hypothesis_transitions: [],
            termination_reason: "no_more_actions",
            resource_usage: {},
          },
          verification_scope: "test",
          report_fully_authenticated: false,
          limitations: [],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const trace = {
      trace_id: "tr-1",
      signal_id: "sig-1",
      started_at: "2026-01-01T00:00:00Z",
      completed_at: null,
      reproducibility: {
        schema_version: "1.0.0",
        framework_version: "0.3.0",
        strategy_name: "generic",
        strategy_version: "0.3.0",
        random_seed: 0,
        config_snapshot: {},
        config_sha256: "b".repeat(64),
        environment_fingerprint: {},
      },
      steps: [],
      tool_invocations: [],
      events: [],
      evidence_ids: [],
    };

    await expect(replay({ trace })).rejects.toMatchObject({ kind: "malformed" });
    await expect(replay({ trace })).rejects.toMatchObject({ kind: "malformed" });
  });

  it("derives heuristic confidence bands matching UncertaintyAssessment thresholds", () => {
    expect(deriveConfidenceBand(0.92)).toBe("high");
    expect(deriveConfidenceBand(0.8)).toBe("high");
    expect(deriveConfidenceBand(0.79)).toBe("medium");
    expect(deriveConfidenceBand(0.5)).toBe("medium");
    expect(deriveConfidenceBand(0.49)).toBe("low");
    expect(deriveConfidenceBand(0.31)).toBe("low");
  });
});

describe("rawJson hardening and replayRaw validation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("preserves exact numeric tokens, escapes, Unicode, nested structures, and whitespace", () => {
    const raw =
      '{\n  "scenario_id": "s1",\n  "outcome": {\n    "note": "has } and \\"quotes\\" and \\\\ and 🔥 and \\u00e9",\n    "trace": {"nested":[{"max_seconds":15.0},{"zero":0.0,"neg":-0.0,"exp":1e+5,"small":1.23e-4}]},"report": {"confidence":1.0,"unicode_key":"\\u0061"}\n  }\n}';
    const slices = extractRawReplaySlices(raw);
    expect(slices).toEqual({
      traceJson:
        '{"nested":[{"max_seconds":15.0},{"zero":0.0,"neg":-0.0,"exp":1e+5,"small":1.23e-4}]}',
      reportJson: '{"confidence":1.0,"unicode_key":"\\u0061"}',
    });

    // Unicode-escaped target keys also resolve cleanly.
    const escapedKeys =
      '{"\\u006futcome":{"\\u0074race":{"max_seconds":15.0},"\\u0072eport":{"c":0.0}}}';
    expect(extractRawReplaySlices(escapedKeys)).toEqual({
      traceJson: '{"max_seconds":15.0}',
      reportJson: '{"c":0.0}',
    });
  });

  it("rejects mismatched brackets, duplicate keys, invalid primitives, trailing garbage, and non-object slices", () => {
    const badInputs = [
      '{"outcome":{"trace":[1,2},"report":{}}}',
      '{"outcome":{"trace":{"fake":1},"trace":{"real":2.0},"report":{}}}',
      '{"outcome":{"trace":{"a":1.0},"report":{"a":1},"report":{"b":2}}}',
      '{"outcome":{"trace":{"a":1.0},"report":{}},"outcome":{"trace":{},"report":{}}}',
      '{"outcome":{"trace":123abc,"report":{}}}',
      '{"outcome":{"trace":{"n":01},"report":{}}}',
      '{"outcome":{"trace":{"n":NaN},"report":{}}}',
      '{"outcome":{"trace":{"a":1.0},"report":{"b":2.0}}} trailing',
      '{"outcome":{"trace":123,"report":{}}}',
      '{"outcome":{"trace":{},"report":"not-an-object"}}',
      '{"outcome":{"trace":{"a":"\\',
      '{"outcome":{"trace":{"a":"unterminated',
      '{"outcome":{"trace":{"a":"raw\nnewline"},"report":{}}}',
    ];

    for (const input of badInputs) {
      expect(extractRawReplaySlices(input), `expected null for: ${input}`).toBeNull();
    }
    expect(isRawJsonObject("")).toBe(false);
    expect(isRawJsonObject("[1,2,3]")).toBe(false);
    expect(isRawJsonObject('{"a":1.0} extra')).toBe(false);
    expect(isRawJsonObject('{"a":1.0}')).toBe(true);
  });

  it("replayRaw preserves valid slices byte-for-byte and rejects malformed slices", async () => {
    let sentBody = "";
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      sentBody = String(init?.body ?? "");
      return Promise.resolve(
        jsonResponse({
          verification: {
            valid: true,
            trace_id: "tr-1",
            computed_digest: "a".repeat(64),
            checks_passed: ["config_sha256_verified"],
            discrepancies: [],
            reconstructed_actions: [],
            hypothesis_transitions: [],
            termination_reason: "no_more_actions",
            resource_usage: {},
          },
          verification_scope: "scope",
          report_fully_authenticated: false,
          limitations: [],
        }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(replayRaw("[1,2,3]")).rejects.toMatchObject({
      kind: "malformed",
      code: "invalid_raw_trace",
    });
    await expect(replayRaw('{"a":1.0}', "123")).rejects.toMatchObject({
      kind: "malformed",
      code: "invalid_raw_report",
    });
    await expect(replayRaw('{"a":1.0} junk')).rejects.toMatchObject({
      kind: "malformed",
      code: "invalid_raw_trace",
    });
    expect(fetchMock).not.toHaveBeenCalled();

    const traceSlice = '{"max_seconds":15.0,"zero":-0.0,"exp":1e+5}';
    const reportSlice = '{"confidence":1.0}';
    await replayRaw(traceSlice, reportSlice);
    expect(sentBody).toBe(`{"trace":${traceSlice},"report":${reportSlice}}`);
  });
});
