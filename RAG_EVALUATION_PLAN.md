# Production-ready RAG evaluation plan

**Goal:** Measure and improve Manual Mentor's retrieval quality and answer faithfulness before shipping to real users.

**Context:** Next.js + Supabase pgvector + Gemini Flash. RAG pipeline: embed question → cosine similarity → top-k chunks → grounded prompt → LLM answer.

---

## Phase 1: Golden evaluation set (Week 1)

### 1.1 Build the dataset

**Size:** Start with 30–50 questions spanning common use cases.

**Sources:**
- Real user questions if available (anonymized)
- Synthesize from actual uploaded manuals:
  - How-to questions: "How do I reset a password?"
  - Lookup questions: "What is the default timeout?"
  - Multi-hop: "What tools do I need to replace the filter?"
  - Should-refuse cases: Questions about content not in any manual

**Format:** JSON or JSONL file in `frontend/test-data/golden-set.json`

```json
[
  {
    "id": "q001",
    "question": "How do I reset a user password in the Gatekeeper system?",
    "manual": "Gatekeeper-Support-Playbook.pdf",
    "expected_page": 12,
    "expected_sections": ["User Management", "Password Reset"],
    "reference_answer": "Navigate to Admin > Users, select the user, click Reset Password...",
    "should_refuse": false,
    "category": "how-to"
  },
  {
    "id": "q002",
    "question": "What is the warranty period for the solar panels?",
    "manual": null,
    "expected_page": null,
    "should_refuse": true,
    "category": "out-of-scope"
  }
]
```

### 1.2 Manual annotation

For each question, mark:
- **Ground truth doc + pages** that contain the answer (if any)
- **Should refuse:** true if answer is not in manuals
- **Category:** how-to, lookup, troubleshooting, multi-hop, chitchat, out-of-scope
- **Reference answer** (optional but helpful for judge prompts)

**Tool:** Simple script or spreadsheet. Store in git.

**Timeline:** 2–3 days for 30 questions.

---

## Phase 2: Retrieval evaluation (Week 1–2)

Retrieval is the bottleneck. If wrong chunks come back, no prompt engineering fixes it.

### 2.1 Metrics to track

For each golden question where `should_refuse = false`:

| Metric | Formula | What it means |
|--------|---------|---------------|
| **Hit@K** | Did any of top-K chunks come from the right page? | Recall at the retrieval layer |
| **MRR** (Mean Reciprocal Rank) | 1 / rank of first correct chunk | How early the right chunk appears |
| **Precision@K** | % of top-K that are relevant | Signal-to-noise in context |
| **Avg similarity** | Mean cosine score of retrieved chunks | Confidence calibration |

### 2.2 Implementation

Create `frontend/scripts/eval-retrieval.ts`:

```typescript
import { retrieve } from "@/lib/rag";
import goldenSet from "../test-data/golden-set.json";

async function evaluateRetrieval() {
  const results = [];
  
  for (const item of goldenSet) {
    if (item.should_refuse) continue;
    
    const hits = await retrieve(item.question, 4);
    const correctPageHit = hits.some(
      h => h.source === item.manual && h.page === item.expected_page
    );
    
    results.push({
      id: item.id,
      hit: correctPageHit,
      topScore: hits[0]?.score ?? 0,
      topSource: hits[0]?.source,
      topPage: hits[0]?.page,
    });
  }
  
  const hitRate = results.filter(r => r.hit).length / results.length;
  console.log(`Hit@4: ${(hitRate * 100).toFixed(1)}%`);
  console.log(JSON.stringify(results, null, 2));
}

evaluateRetrieval();
```

**Run:** `npx tsx frontend/scripts/eval-retrieval.ts`

### 2.3 Failure analysis

For every miss (expected page not in top-K):
1. Inspect the question embedding vs chunk embeddings
2. Check if the manual text actually answers the question (annotation error?)
3. Try alternate phrasings — does retrieval improve?
4. Is chunk size wrong? (800 chars might split key info)

**Action:** Create `test-data/retrieval-failures.md` to track patterns.

### 2.4 Baseline target

- **Hit@4 ≥ 80%** before considering the retrieval layer acceptable
- **Hit@8 ≥ 90%** if you expand to more neighbors

If you're below 70%, chunking or embeddings need work before worrying about answer quality.

---

## Phase 3: Answer quality evaluation (Week 2–3)

### 3.1 What to measure

| Dimension | Check | Tool |
|-----------|-------|------|
| **Faithfulness** | Every claim in the answer appears in retrieved context | LLM judge |
| **Refusal accuracy** | Says "not in manuals" when `should_refuse = true` | Exact match |
| **Citation presence** | Answer includes `[1]`, `[2]` for how-to Qs | Regex |
| **Format compliance** | How-to answers have steps; no hallucinated steps | LLM judge |
| **Completeness** | Covers key points from reference answer | LLM judge (optional) |

### 3.2 Automated checks (cheap, fast)

Create `frontend/scripts/eval-answers.ts`:

```typescript
function checkRefusalAccuracy(item, answer: string): boolean {
  const refusalPhrases = [
    "not in the manuals",
    "not in the uploaded manuals",
    "couldn't find",
  ];
  const hasRefusal = refusalPhrases.some(phrase => 
    answer.toLowerCase().includes(phrase)
  );
  return item.should_refuse ? hasRefusal : !hasRefusal;
}

function checkCitationPresence(item, answer: string): boolean {
  if (item.category !== "how-to") return true; // not required
  return /\[\d+\]/.test(answer);
}
```

### 3.3 LLM-as-judge (for faithfulness) — Optional

**Model:** Same Gemini model you use for generation. This has same-family bias (softer on its own mistakes), but it's still useful for catching blatant hallucinations.

**Mitigation:** Use strict yes/no rubric and focus only on factual grounding (not style/quality).

**Alternative:** Skip LLM judge entirely and rely on Phase 2 retrieval metrics + automated checks (refusal accuracy, citation presence). The retrieval Hit@K is more actionable anyway.

**Prompt template (if using):**

```
You are evaluating a training assistant's answer for faithfulness.

Question: {question}

Retrieved context:
{retrieved_chunks}

Assistant's answer:
{answer}

Task: Check if every factual claim in the answer is supported by the context above.

Rules:
- Greetings and meta-commentary ("Let me help you") don't need support.
- Procedural steps MUST appear in the context (same order is not required).
- If the assistant invents a step, tool, or setting not in the context, mark FAIL.
- If the assistant says "not in the manuals" and context is empty/irrelevant, mark PASS.

Output JSON:
{
  "faithful": true or false,
  "invented_claims": ["list any claims not in context"],
  "reasoning": "brief explanation"
}
```

**Implementation:**

```typescript
async function judgeFaithfulness(
  question: string,
  context: string,
  answer: string
): Promise<{ faithful: boolean; reasoning: string }> {
  const prompt = buildJudgePrompt(question, context, answer);
  const judgeResponse = await generateAnswer(prompt, []); // Same Gemini model
  return JSON.parse(judgeResponse);
}
```

### 3.4 Scoring thresholds

Set a composite score per question:

- Refusal correct: +1 (automated check — required)
- Citation present (when required): +1 (automated check)
- Faithfulness: +1 (LLM judge — optional if using same model)

**Minimum viable approach without LLM judge:**
- Refusal correct: 100% (critical for trust)
- Citation present: 90%+ (shows grounding discipline)
- Manual spot-check: 10 random answers/week for invented steps

**With LLM judge (same-model bias accepted):**
- **Pass threshold:** ≥ 2/3 on composite score
- **Target:** 85% of golden set passes

Start without judge, add it later if you see quality drift.

---

## Phase 4: Continuous monitoring (Ongoing)

### 4.1 Shadow evaluation in production

Run golden set eval weekly:
- CI job or scheduled GitHub Action
- Post results to Slack / dashboard
- Alert if Hit@4 drops below 75% or faithfulness below 80%

**Cost:** ~50 questions × $0.0001/call = $0.005 per run. Negligible.

### 4.2 Live sampling

Sample 5% of real user queries:
- Log: question, top-4 retrieval scores, answer, citations found
- Weekly manual review of 10 random samples
- Flag: low similarity scores (<0.6), no citations, or user thumbs-down

Store in `logs/` or send to observability tool (once you add one).

### 4.3 Regression detection

Before each deploy:
1. Run retrieval eval on golden set
2. Run answer eval on 10 key questions
3. Block deploy if Hit@4 < 80% or faithfulness < 85%

---

## Phase 5: Iteration and expansion (Week 4+)

### 5.1 Grow the golden set

- Add questions from real usage (anonymized)
- Target weak categories (multi-hop, edge cases)
- Aim for 100–150 questions over 3 months

### 5.2 Advanced metrics (optional)

- **RAGAS** framework: faithfulness, answer relevance, context precision
- **BERTScore** for semantic similarity vs reference answer
- **Human eval:** Have a domain expert rate 20 answers/month

### 5.3 A/B testing retrieval strategies

Once you have stable eval:
- Test chunk_size = 600 vs 1000
- Test top_k = 4 vs 6 vs 8
- Test different similarity thresholds (0.5 vs 0.55 vs 0.6)
- Test query expansion variations

Measure Hit@K and faithfulness before/after.

---

## Implementation checklist

- [x] Create `test-data/golden-set.json` with 30 questions
- [x] Annotate ground truth pages + should-refuse flags
- [x] Write `scripts/eval-retrieval.ts` to measure Hit@K
- [x] Set baseline: Hit@4 ≥ 80%
- [x] Write `scripts/eval-answers.ts` with refusal + citation checks
- [x] (Optional) Add LLM judge for faithfulness using same Gemini model (`--judge`)
- [x] Set answer quality target: Refusal 100%, Citation 90%+
- [x] Add CI job to run evals on PRs (`.github/workflows/rag-eval.yml`)
- [ ] Set up weekly monitoring + Slack alerts
- [x] Document failure patterns in `retrieval-failures.md`

---

## Budget estimate

| Item | Cost |
|------|------|
| Golden set creation (manual) | 8 hours human time |
| Retrieval eval (deterministic) | $0 — local Supabase queries |
| LLM judge (optional, 50 Qs × weekly) | ~$0.10/month (Gemini same model) |
| CI runs | ~$2/month (GitHub Actions free tier likely sufficient) |

**Total:** <$3/month + one-time annotation labor.

---

## Success criteria

**Ready to ship when:**
1. ✅ Hit@4 ≥ 80% on golden set (retrieval works)
2. ✅ Refusal accuracy = 100% (critical for trust)
3. ✅ CI blocks regressions on above metrics
4. ✅ Weekly monitoring + manual spot-checks in place

**Optional but recommended:**
- Faithfulness ≥ 85% via LLM judge (same-model bias accepted)

**Note:** Inline `[1]` / `[2]` citation markers were removed from chat answers. The **Sources** list under each answer still shows which manual pages were used.
