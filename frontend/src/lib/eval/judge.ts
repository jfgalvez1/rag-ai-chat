import { generateAnswer } from "../gemini";
import { parseJudgeJson } from "./checks";

export function buildJudgePrompt(
  question: string,
  context: string,
  answer: string,
): string {
  return (
    "You are evaluating a training assistant's answer for faithfulness.\n\n" +
    `Question: ${question}\n\n` +
    `Retrieved context:\n${context || "(empty)"}\n\n` +
    `Assistant's answer:\n${answer}\n\n` +
    "Task: Check if every factual claim in the answer is supported by the context above.\n\n" +
    "Rules:\n" +
    '- Greetings and meta-commentary ("Let me help you") don\'t need support.\n' +
    "- Procedural steps MUST appear in the context (same order is not required).\n" +
    "- If the assistant invents a step, tool, or setting not in the context, mark FAIL.\n" +
    '- If the assistant says "not in the manuals" and context is empty/irrelevant, mark PASS.\n\n' +
    "Output ONLY valid JSON with this shape:\n" +
    "{\n" +
    '  "faithful": true or false,\n' +
    '  "invented_claims": ["list any claims not in context"],\n' +
    '  "reasoning": "brief explanation"\n' +
    "}"
  );
}

export async function judgeFaithfulness(
  question: string,
  context: string,
  answer: string,
): Promise<{
  faithful: boolean;
  inventedClaims: string[];
  reasoning: string;
}> {
  const prompt = buildJudgePrompt(question, context, answer);
  const raw = await generateAnswer(prompt, [], { temperature: 0 });
  const parsed = parseJudgeJson(raw);
  return {
    faithful: parsed.faithful,
    inventedClaims: parsed.invented_claims,
    reasoning: parsed.reasoning,
  };
}
