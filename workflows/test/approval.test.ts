import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ErpWriteWorkflowEngine } from "../src/workflows/erp-write.ts";

describe("ErpWriteWorkflowEngine", () => {
  it("suspends for approval and executes only on approve signal", async () => {
    const engine = new ErpWriteWorkflowEngine();
    const run = await engine.start("wf-1", {
      system: "netsuite",
      action: "create_journal_entry",
      payload: { amount: 1500, currency: "USD" },
    });

    assert.equal(run.state, "SUSPENDED_FOR_APPROVAL");
    assert.equal(run.result, undefined);

    const completed = await engine.signal("wf-1", "approve");
    assert.equal(completed.state, "EXECUTED");
    assert.equal(completed.result?.status, "EXECUTED");
  });

  it("terminates as REJECTED on reject signal without executing", async () => {
    const engine = new ErpWriteWorkflowEngine();
    await engine.start("wf-2", {
      system: "salesforce",
      action: "update_opportunity",
      payload: { stage: "Closed Won" },
    });

    const rejected = await engine.signal("wf-2", "reject", "Out of policy");
    assert.equal(rejected.state, "REJECTED");
    assert.equal(rejected.rejectionReason, "Out of policy");
    assert.equal(rejected.result, undefined);
  });
});
