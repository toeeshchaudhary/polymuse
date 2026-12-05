import { describe, expect, it } from "vitest";
import { MUSE_PROVIDERS, museProvider, museProviderEnvVar } from "../src/muse-providers";

describe("Muse provider catalog", () => {
  it("has unique ids and no empty base URLs (except the custom placeholder)", () => {
    const ids = MUSE_PROVIDERS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of MUSE_PROVIDERS) {
      if (p.id === "custom") continue;
      expect(p.baseUrl, p.id).toMatch(/^https?:\/\//);
      expect(p.baseUrl, p.id).not.toMatch(/\/+$/);
      expect(p.name.length, p.id).toBeGreaterThan(0);
      expect(p.blurb.length, p.id).toBeGreaterThan(0);
    }
  });

  it("includes the providers called out in the provider menu work", () => {
    for (const id of ["cerebras", "refuseless", "baseten", "openai", "anthropic", "google", "openrouter", "ollama"]) {
      expect(museProvider(id), id).toBeDefined();
    }
  });

  it("suggests the default model in its model list when there is one", () => {
    for (const p of MUSE_PROVIDERS) {
      if (p.defaultModel && p.models.length) expect(p.models, p.id).toContain(p.defaultModel);
    }
  });

  it("only local providers are keyless, and they advertise model discovery", () => {
    for (const p of MUSE_PROVIDERS) {
      if (p.keyless) {
        expect(p.group, p.id).toBe("local");
        expect(p.discoverModels, p.id).toBe(true);
      }
    }
  });

  it("maps env vars for hosted providers", () => {
    expect(museProviderEnvVar("cerebras")).toBe("CEREBRAS_API_KEY");
    expect(museProviderEnvVar("baseten")).toBe("BASETEN_API_KEY");
    expect(museProviderEnvVar("refuseless")).toBe("REFUSELESS_API_KEY");
    expect(museProviderEnvVar("ollama")).toBeUndefined();
  });
});
