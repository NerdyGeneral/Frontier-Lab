import type { ModelDesignSpec } from '../contracts/model-design';

/** Experimental choices affect new proofs. Their migration defaults are absent
 * from the exact representation that older paid evidence used. */
export function studioDesignEvidenceChoices(design: ModelDesignSpec) {
  const { retrievalNative, transferFromModelId, ...architecture } = design.architecture;
  const { overTraining, ...run } = design.run;
  return {
    architecture: { ...architecture, ...(retrievalNative ? { retrievalNative } : {}), ...(transferFromModelId ? { transferFromModelId } : {}) },
    run: { ...run, ...(overTraining ? { overTraining } : {}) },
  };
}
