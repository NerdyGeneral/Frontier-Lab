import { AI_SYSTEM_RESEARCH_IDS } from '../content/ai-systems';
import { CUSTOMIZATION_RESEARCH_IDS } from '../content/model-customization-research';

export const isModelCustomizationResearch = (value: unknown): boolean =>
  CUSTOMIZATION_RESEARCH_IDS.some(id => id === value);

export const isAISystemsResearch = (value: unknown): boolean =>
  AI_SYSTEM_RESEARCH_IDS.some(id => id === value);
