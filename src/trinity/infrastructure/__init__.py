"""Infrastructure layer reserved for concrete read-only adapters.

No fake live integrations or write-capable tools are implemented in the
foundation release. Future concrete adapters (such as a local filesystem
incident-bundle reader or read-only Git/logs/metrics readers) should live in
this package and implement the contracts in `trinity.connectors`.
"""

__all__: list[str] = []
