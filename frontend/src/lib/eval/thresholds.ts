/** Production gates from RAG_EVALUATION_PLAN.md */
export const THRESHOLDS = {
  /** Hit@K on non-refuse questions */
  hitAtK: 0.8,
  /** Hit@8 stretch target */
  hitAt8: 0.9,
  /** Refusal accuracy must be perfect */
  refusalAccuracy: 1.0,
  /** Citation presence on how-to answers (disabled — no inline [n] markers) */
  citationRate: 0,
  /** Optional LLM judge faithfulness */
  faithfulness: 0.85,
  /** Default top-K for retrieval eval */
  defaultTopK: 4,
} as const;
