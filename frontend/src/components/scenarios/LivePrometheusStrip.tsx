import { Activity, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { getLiveStatus, toApiErrorInfo, type LiveStatusResponse } from "../../api";
import { useInvestigation } from "../../state";
import { Badge, Button, Card } from "../ui";

export function LivePrometheusStrip() {
  const navigate = useNavigate();
  const { runLiveInvestigation } = useInvestigation();
  const [status, setStatus] = useState<LiveStatusResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void getLiveStatus({ signal: controller.signal })
      .then((res) => {
        setStatus(res.data);
      })
      .catch(() => {
        setStatus(null);
      })
      .finally(() => {
        setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, []);

  if (loading && status === null) {
    return null;
  }
  if (status === null) {
    return null;
  }

  const handleRunLive = async () => {
    setRunning(true);
    setRunError(null);
    try {
      const id = await runLiveInvestigation({
        service: status.target_service_hint || "orders-api",
        lookback_minutes: 5,
        baseline_minutes: 20,
      });
      if (id) {
        navigate(`/investigate/${encodeURIComponent(id)}/diagnosis`);
      }
    } catch (error) {
      setRunError(toApiErrorInfo(error).message);
    } finally {
      setRunning(false);
    }
  };

  return (
    <Card className="flex flex-col gap-3 border-l-2 border-l-brand">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="h-4 w-4 text-brand" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-text-primary">
              Live Observability (Prometheus)
            </h2>
            <Badge tone={status.reachable ? "verified" : "neutral"} mono>
              {status.reachable ? "connected" : status.configured ? "unreachable" : "offline"}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-text-secondary">
            {status.message}{" "}
            {status.reachable ? (
              <span className="font-technical text-text-primary">
                target: {status.target_service_hint}
              </span>
            ) : null}
          </p>
        </div>
        {status.reachable ? (
          <Button
            variant="primary"
            size="sm"
            disabled={running}
            onClick={() => {
              void handleRunLive();
            }}
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
            Run Live Investigation
          </Button>
        ) : null}
      </div>
      {runError ? <p className="text-xs text-danger">{runError}</p> : null}
    </Card>
  );
}
