export interface ErpWriteRequest {
  system: "netsuite" | "sap" | "salesforce";
  action: string;
  payload: Record<string, unknown>;
}

export interface ErpWriteResult {
  externalId: string;
  status: "EXECUTED";
}

export async function executeComposioWrite(
  req: ErpWriteRequest
): Promise<ErpWriteResult> {
  if (!req.system || !req.action) {
    throw new Error("Invalid ERP write request: system and action are required");
  }
  return {
    externalId: `${req.system}-${Date.now()}`,
    status: "EXECUTED",
  };
}
