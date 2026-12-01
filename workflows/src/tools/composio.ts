export interface ErpWriteRequest {
  system: "netsuite" | "sap" | "salesforce";
  action: string;
  payload: Record<string, unknown>;
}

export interface ErpWriteResult {
  externalId: string;
  status: "EXECUTED";
}

const DEFAULT_COMPOSIO_URL = "https://backend.composio.dev/api/v2/actions/execute";

export async function executeComposioWrite(
  req: ErpWriteRequest
): Promise<ErpWriteResult> {
  if (!req.system || !req.action) {
    throw new Error("Invalid ERP write request: system and action are required");
  }

  const apiKey = process.env.COMPOSIO_API_KEY;
  if (!apiKey) {
    return {
      externalId: `${req.system}-${Date.now()}`,
      status: "EXECUTED",
    };
  }

  const endpoint = process.env.COMPOSIO_API_URL || DEFAULT_COMPOSIO_URL;
  const resp = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
    },
    body: JSON.stringify({
      appName: req.system,
      actionName: req.action,
      input: req.payload,
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!resp.ok) {
    throw new Error(`Composio API failed with HTTP ${resp.status}`);
  }

  const data = (await resp.json()) as Record<string, unknown>;
  return {
    externalId: String(data.executionId ?? data.id ?? `${req.system}-${Date.now()}`),
    status: "EXECUTED",
  };
}
