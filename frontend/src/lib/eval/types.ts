export type EvalCategory =
  | "how-to"
  | "lookup"
  | "troubleshooting"
  | "multi-hop"
  | "chitchat"
  | "out-of-scope";

export type GoldenItem = {
  id: string;
  question: string;
  /** Exact or partial filename of the indexed PDF. Null when should_refuse. */
  manual: string | null;
  /** Primary expected PDF page (1-based, as stored by ingest). */
  expected_page: number | null;
  /** Optional alternate acceptable pages (e.g. procedure spans two pages). */
  expected_pages?: number[];
  expected_sections?: string[];
  reference_answer?: string;
  should_refuse: boolean;
  category: EvalCategory;
};

export type RetrievalHitLike = {
  source: string;
  page: number | null;
  score: number | null;
  text?: string;
};

export type RetrievalEvalRow = {
  id: string;
  question: string;
  hit: boolean;
  mrr: number;
  precisionAtK: number;
  topScore: number | null;
  topSource: string | null;
  topPage: number | null;
  expectedPages: number[];
  retrieved: Array<{ source: string; page: number | null; score: number | null }>;
};

export type AnswerEvalRow = {
  id: string;
  question: string;
  category: EvalCategory;
  shouldRefuse: boolean;
  answer: string;
  refusalOk: boolean;
  citationOk: boolean;
  faithfulnessOk: boolean | null;
  faithfulnessReason: string | null;
  inventedClaims: string[];
  sourcesCount: number;
  passed: boolean;
};
