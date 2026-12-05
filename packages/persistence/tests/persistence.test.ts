import { describe, expect, it } from "vitest";
import { createEmptyWorkflow } from "@polymuse/core";
import { exportWorkflowJson, importWorkflowJson } from "../src/index";

describe("export/import", () => {
  it("round-trips and strips secrets", () => {
    const doc = createEmptyWorkflow("t");
    doc.services.push({
      id: "s",
      name: "S",
      language: "python",
      integration: "mcp",
      endpoint: "http://user:pw@localhost:81/mcp?projectKey=abc&x=1",
      enabled: true,
      createdAt: "",
      updatedAt: "",
      credentialReference: "cred_1"
    });
    doc.nodes.push({ id: "n", functionId: "s::f", position: { x: 1, y: 2 }, parameters: { apiKey: "zzz", value: 3 }, config: {} });
    const json = exportWorkflowJson(doc);
    expect(json).not.toMatch(/pw|abc|cred_1|zzz/);
    const back = importWorkflowJson(json);
    expect(back.ok).toBe(true);
    if (back.ok) {
      expect(back.document.nodes[0].parameters).toEqual({ value: 3 });
      expect(back.document.services[0].endpoint).toBe("http://localhost:81/mcp?x=1");
    }
  });
  it("rejects malformed files", () => {
    expect(importWorkflowJson("{").ok).toBe(false);
    expect(importWorkflowJson(JSON.stringify({ schemaVersion: 1 })).ok).toBe(false);
  });
});
