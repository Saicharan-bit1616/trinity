"""Command-line entry point for the TRINITY Incident Investigation Engine."""

from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Sequence
from pathlib import Path

from trinity.connectors import ConnectorError
from trinity.domain.analysis import DetectionStatus, InvestigationBudget
from trinity.domain.models import DiagnosisStatus
from trinity.engine.replay import ForensicReplayer
from trinity.engine.reporting import ReportFormatter
from trinity.engine.runner import InvestigationEngine
from trinity.infrastructure import FilesystemIncidentBundleConnector

EXIT_OK = 0
EXIT_ERROR = 1
EXIT_INCONCLUSIVE = 2


def _ensure_outside_bundle(target: Path, bundle_root: Path) -> None:
    canonical_bundle = bundle_root.resolve(strict=True)
    canonical_target = target.resolve(strict=False)
    if canonical_target.is_relative_to(canonical_bundle):
        raise ValueError(f"Refusing to write output inside read-only bundle directory: {target}")


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="trinity",
        description="TRINITY - Evidence-First Autonomous Incident Investigation Framework",
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    investigate = subparsers.add_parser(
        "investigate",
        help="Run a read-only evidence-first investigation on an incident bundle.",
    )
    investigate.add_argument(
        "bundle_path",
        type=Path,
        help="Path to a portable incident bundle directory (read-only).",
    )
    investigate.add_argument(
        "--format",
        choices=("markdown", "json"),
        default="markdown",
        help="Report format printed to stdout (default: markdown).",
    )
    investigate.add_argument(
        "--output-dir",
        type=Path,
        default=None,
        help="Directory to write JSON report, Markdown report, and redacted forensic trace.",
    )
    investigate.add_argument(
        "--trace-dir",
        type=Path,
        default=Path("traces"),
        help=(
            "Directory for redacted trace output when --output-dir is omitted (default: ./traces)."
        ),
    )
    investigate.add_argument(
        "--no-trace-file",
        action="store_true",
        help="Skip writing the redacted forensic trace JSON file to disk.",
    )
    investigate.add_argument(
        "--max-steps",
        type=int,
        default=16,
        help="Maximum investigation steps (default: 16).",
    )
    investigate.add_argument(
        "--max-tool-calls",
        type=int,
        default=20,
        help="Maximum read-only tool calls (default: 20).",
    )
    investigate.add_argument(
        "--max-seconds",
        type=float,
        default=15.0,
        help="Maximum wall-clock investigation seconds (default: 15.0).",
    )
    return parser


def _cmd_investigate(args: argparse.Namespace) -> int:
    bundle_path: Path = args.bundle_path
    try:
        budget = InvestigationBudget(
            max_steps=args.max_steps,
            max_tool_calls=args.max_tool_calls,
            max_seconds=args.max_seconds,
        )
        connector = FilesystemIncidentBundleConnector(bundle_path)
        engine = InvestigationEngine(budget=budget)
        outcome = engine.investigate(connector)

        # Verify forensic replay immediately after building trace.
        replay = ForensicReplayer().replay(outcome.trace, report=outcome.report)
        if not replay.valid:
            print(
                f"ERROR: Forensic replay verification failed: {list(replay.discrepancies)}",
                file=sys.stderr,
            )
            return EXIT_ERROR

        json_report = ReportFormatter.render_json(outcome)
        md_report = ReportFormatter.render_markdown(outcome)
        trace_json = json.dumps(outcome.trace.model_dump(mode="json"), indent=2)

        digest_short = (outcome.report.reproducibility_digest or "nodigest")[:8]
        base_name = f"{outcome.bundle_id}-{digest_short}"

        if args.output_dir is not None:
            out_dir: Path = args.output_dir
            _ensure_outside_bundle(out_dir, bundle_path)
            out_dir.mkdir(parents=True, exist_ok=True)
            (out_dir / f"{base_name}.report.json").write_text(json_report, encoding="utf-8")
            (out_dir / f"{base_name}.report.md").write_text(md_report, encoding="utf-8")
            if not args.no_trace_file:
                (out_dir / f"{base_name}.trace.json").write_text(trace_json, encoding="utf-8")
        elif not args.no_trace_file:
            trace_dir: Path = args.trace_dir
            _ensure_outside_bundle(trace_dir, bundle_path)
            trace_dir.mkdir(parents=True, exist_ok=True)
            trace_path = trace_dir / f"{base_name}.trace.json"
            trace_path.write_text(trace_json, encoding="utf-8")
            print(f"[trinity] Saved redacted forensic trace to {trace_path}", file=sys.stderr)

        print(json_report if args.format == "json" else md_report)

        if outcome.detection.status == DetectionStatus.NO_INCIDENT_DETECTED:
            return EXIT_OK
        if outcome.report.diagnosis.status in {
            DiagnosisStatus.CONFIRMED_LIKELY,
            DiagnosisStatus.PROBABLE,
        }:
            return EXIT_OK
        return EXIT_INCONCLUSIVE
    except (ConnectorError, ValueError, OSError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return EXIT_ERROR


def main(argv: Sequence[str] | None = None) -> int:
    """CLI entry point returning a structured exit code."""
    parser = _build_parser()
    args = parser.parse_args(argv)
    if args.command == "investigate":
        return _cmd_investigate(args)
    parser.error(f"Unsupported command: {args.command}")
    return EXIT_ERROR


if __name__ == "__main__":
    raise SystemExit(main())
