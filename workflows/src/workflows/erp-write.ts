import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";
import { executeComposioWrite, type ErpWriteRequest, type ErpWriteResult } from "../tools/composio.ts";

export type WorkflowState =
  | "PARSED"
  | "VALIDATED"
  | "SUSPENDED_FOR_APPROVAL"
  | "EXECUTED"
  | "REJECTED";

export interface ErpWorkflowRun {
  workflowId: string;
  state: WorkflowState;
  request: ErpWriteRequest;
  result?: ErpWriteResult;
  rejectionReason?: string;
}

export interface WorkflowStore {
  save(run: ErpWorkflowRun): Promise<void> | void;
  get(workflowId: string): Promise<ErpWorkflowRun | undefined> | ErpWorkflowRun | undefined;
}

export class InMemoryWorkflowStore implements WorkflowStore {
  private runs = new Map<string, ErpWorkflowRun>();

  save(run: ErpWorkflowRun): void {
    this.runs.set(run.workflowId, run);
  }

  get(workflowId: string): ErpWorkflowRun | undefined {
    return this.runs.get(workflowId);
  }
}

export class PostgresWorkflowStore implements WorkflowStore {
  private poolPromise: Promise<import("pg").Pool>;

  constructor(connectionString: string) {
    this.poolPromise = import("pg").then((pg) => {
      const Pool = pg.Pool ?? (pg as unknown as { default: typeof import("pg") }).default.Pool;
      return new Pool({ connectionString });
    });
  }

  async save(run: ErpWorkflowRun): Promise<void> {
    const pool = await this.poolPromise;
    await pool.query(
      `
        INSERT INTO workflow_runs (workflow_id, state, request_json, result_json, rejection_reason, updated_at)
        VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, NOW())
        ON CONFLICT (workflow_id) DO UPDATE SET
          state = EXCLUDED.state,
          result_json = EXCLUDED.result_json,
          rejection_reason = EXCLUDED.rejection_reason,
          updated_at = NOW();
      `,
      [
        run.workflowId,
        run.state,
        JSON.stringify(run.request),
        run.result ? JSON.stringify(run.result) : null,
        run.rejectionReason ?? null,
      ]
    );
  }

  async get(workflowId: string): Promise<ErpWorkflowRun | undefined> {
    const pool = await this.poolPromise;
    const res = await pool.query(
      `SELECT workflow_id, state, request_json, result_json, rejection_reason FROM workflow_runs WHERE workflow_id = $1`,
      [workflowId]
    );
    if (res.rows.length === 0) {
      return undefined;
    }
    const row = res.rows[0] as Record<string, unknown>;
    return {
      workflowId: String(row.workflow_id),
      state: row.state as WorkflowState,
      request: row.request_json as ErpWriteRequest,
      result: (row.result_json as ErpWriteResult | null) ?? undefined,
      rejectionReason: (row.rejection_reason as string | null) ?? undefined,
    };
  }
}

export class WorkflowNotFoundError extends Error {}
export class WorkflowConflictError extends Error {}

export class ErpWriteWorkflowEngine {
  private store: WorkflowStore;

  constructor(store: WorkflowStore = new InMemoryWorkflowStore()) {
    this.store = store;
  }

  async start(workflowId: string, request: ErpWriteRequest): Promise<ErpWorkflowRun> {
    if (!workflowId || !request.system || !request.action) {
      throw new Error("Validation failed: workflowId, system, and action are required");
    }
    const run: ErpWorkflowRun = {
      workflowId,
      state: "SUSPENDED_FOR_APPROVAL",
      request,
    };
    await this.store.save(run);
    return run;
  }

  async getRun(workflowId: string): Promise<ErpWorkflowRun | undefined> {
    return await this.store.get(workflowId);
  }

  async signal(
    workflowId: string,
    decision: "approve" | "reject",
    reason = ""
  ): Promise<ErpWorkflowRun> {
    const run = await this.store.get(workflowId);
    if (!run) {
      throw new WorkflowNotFoundError(`Workflow ${workflowId} not found`);
    }
    if (run.state !== "SUSPENDED_FOR_APPROVAL") {
      throw new WorkflowConflictError(`Workflow ${workflowId} is in state ${run.state}, cannot signal`);
    }

    if (decision === "reject") {
      run.state = "REJECTED";
      run.rejectionReason = reason;
      await this.store.save(run);
      return run;
    }

    run.result = await executeComposioWrite(run.request);
    run.state = "EXECUTED";
    await this.store.save(run);
    return run;
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf-8")) as Record<string, unknown>;
}

export function createWorkflowServer(engine?: ErpWriteWorkflowEngine) {
  const resolvedEngine =
    engine ??
    new ErpWriteWorkflowEngine(
      process.env.DATABASE_URL
        ? new PostgresWorkflowStore(process.env.DATABASE_URL)
        : new InMemoryWorkflowStore()
    );

  return createServer(async (req, res) => {
    const url = req.url ?? "/";
    const method = req.method ?? "GET";

    if (method === "GET" && url === "/health") {
      return sendJson(res, 200, { status: "ok" });
    }

    if (method === "POST" && url === "/workflows") {
      try {
        const body = await readJsonBody(req);
        const workflowId = String(body.workflowId ?? "");
        const request = body.request as ErpWriteRequest;
        if (!workflowId || !request?.system || !request?.action) {
          return sendJson(res, 400, { error: "workflowId and request.system/action are required" });
        }
        const run = await resolvedEngine.start(workflowId, request);
        return sendJson(res, 201, run);
      } catch (err) {
        return sendJson(res, 400, { error: String(err) });
      }
    }

    const signalMatch = url.match(/^\/workflows\/([a-zA-Z0-9_-]{1,64})\/signal$/);
    if (method === "POST" && signalMatch) {
      const workflowId = signalMatch[1];
      let body: Record<string, unknown>;
      try {
        body = await readJsonBody(req);
      } catch {
        return sendJson(res, 400, { error: "Invalid JSON payload" });
      }
      const decision = body.decision;
      if (decision !== "approve" && decision !== "reject") {
        return sendJson(res, 400, { error: "decision must be 'approve' or 'reject'" });
      }
      try {
        const run = await resolvedEngine.signal(workflowId, decision, String(body.reason ?? ""));
        return sendJson(res, 200, run);
      } catch (err) {
        if (err instanceof WorkflowNotFoundError) {
          return sendJson(res, 404, { error: err.message });
        }
        if (err instanceof WorkflowConflictError) {
          return sendJson(res, 409, { error: err.message });
        }
        return sendJson(res, 500, { error: String(err) });
      }
    }

    return sendJson(res, 404, { error: "Not found" });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 4100);
  createWorkflowServer().listen(port, "0.0.0.0", () => {
    console.log(`Workflows server listening on port ${port}`);
  });
}
