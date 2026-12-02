/** Research ids are prefixed by scope: M1–M13 are model customization, A1–A12 are AI systems. */
export const isModelCustomizationResearch = (value: unknown): boolean =>
  typeof value === 'string' && /^M(?:[1-9]|1[0-3])$/.test(value);

export const isAISystemsResearch = (value: unknown): boolean =>
  typeof value === 'string' && /^A(?:[1-9]|1[0-2])$/.test(value);
