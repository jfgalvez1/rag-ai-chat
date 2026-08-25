export type ChatHistoryTurn = { role: string; content: string };

const HOW_TO_RE =
  /\b(how\s+(do\s+i|do\s+you|can\s+i|can\s+you|to|should\s+i)|steps?\s+to|walk\s*me\s+through|procedure|install(?:ing)?|replac(?:e|ing)|reset(?:ting)?|set\s*up|configur(?:e|ing)|calibrat(?:e|ing)|troubleshoot(?:ing)?|fix(?:ing)?|remov(?:e|ing)|assembl(?:e|ing)|disassembl(?:e|ing)|turn(?:ing)?\s+(it\s+)?(on|off)|shut\s*down|start(?:ing)?\s+up|clean(?:ing)?)\b/i;

export function isHowToQuestion(question: string): boolean {
  return HOW_TO_RE.test(question.trim());
}

const SMALL_TALK_RE =
  /^(hi+|h[iy]a|hello+|hey+|yo+|sup|howdy)([\s,]+(there|everyone|all))?[\s!.?,]*$|^(thanks?|thank you|thx|ok(ay)?|k+|cool|great|nice|got it|sounds good|good (morning|afternoon|evening|night)|how are you( doing)?|what'?s up|bye+|goodbye|see you|cheers)[\s!.?,]*$/i;

const META_CHAT_RE =
  /^(what can you do|who are you|help|help me)\??$/i;

/** Greetings and small-talk that should not search the manuals. */
export function isChitchat(question: string): boolean {
  const q = question.trim().replace(/\s+/g, " ");
  if (!q) return true;
  return SMALL_TALK_RE.test(q) || META_CHAT_RE.test(q);
}

/** Turn a short follow-up ("what about step 3?") into a searchable standalone question. */
export function standaloneQuestion(
  question: string,
  history: ChatHistoryTurn[],
): string {
  const q = question.trim();
  const lastUser = [...history]
    .reverse()
    .find((m) => m.role === "user")
    ?.content?.trim();
  if (!lastUser) return q;

  const short = q.split(/\s+/).length <= 8;
  const deictic = /\b(it|that|this|those|them|the same|there|again)\b/i.test(q);
  if (short && deictic) return `${lastUser} — ${q}`;
  return q;
}

/**
 * Queries to embed for retrieval. How-to questions get a second
 * "procedure steps" phrasing so the vector search matches manual language.
 */
export function searchQueries(
  question: string,
  history: ChatHistoryTurn[],
): string[] {
  const standalone = standaloneQuestion(question, history);
  const queries = [standalone];

  if (isHowToQuestion(question) || isHowToQuestion(standalone)) {
    const stripped = standalone
      .replace(
        /^(please\s+)?(how\s+(do\s+i|do\s+you|can\s+i|can\s+you|to|should\s+i)\s+)/i,
        "",
      )
      .replace(/[?!.]+$/g, "")
      .trim();
    const expanded = stripped
      ? `${stripped} procedure steps instructions`
      : `${standalone} procedure steps instructions`;
    queries.push(expanded);
  }

  return [...new Set(queries.map((item) => item.trim()).filter(Boolean))];
}
