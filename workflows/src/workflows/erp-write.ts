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

export class ErpWriteWorkflowEngine {
  private runs = new Map<string, ErpWorkflowRun>();

  start(workflowId: string, request: ErpWriteRequest): ErpWorkflowRun {
    if (!request.system || !request.action) {
      throw new Error("Validation failed: system and action are required");
    }
    const run: ErpWorkflowRun = {
      workflowId,
      state: "SUSPENDED_FOR_APPROVAL",
      request,
    };
    this.runs.set(workflowId, run);
    return run;
  }

  getRun(workflowId: string): ErpWorkflowRun | undefined {
    return this.runs.get(workflowId);
  }

  async signal(
    workflowId: string,
    decision: "approve" | "reject",
    reason = ""
  ): Promise<ErpWorkflowRun> {
    const run = this.runs.get(workflowId);
    if (!run) {
      throw new Error(`Workflow ${workflowId} not found`);
    }
    if (run.state !== "SUSPENDED_FOR_APPROVAL") {
      throw new Error(`Workflow ${workflowId} is in state ${run.state}, cannot signal`);
    }

    if (decision === "reject") {
      run.state = "REJECTED";
      run.rejectionReason = reason;
      return run;
    }

    run.result = await executeComposioWrite(run.request);
    run.state = "EXECUTED";
    return run;
  }
}
