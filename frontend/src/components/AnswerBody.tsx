type Block =
  | { type: "p"; text: string }
  | { type: "h"; text: string }
  | { type: "ol"; items: string[] }
  | { type: "ul"; items: string[] };

const HEADING =
  /^(before you start|what you need|prerequisites?|warnings?|cautions?|notes?|steps?|procedure|if it doesn'?t work|troubleshooting)\s*:?\s*$/i;

function parseAnswerBlocks(content: string): Block[] {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: { type: "ol" | "ul"; items: string[] } | null = null;

  const flushPara = () => {
    const text = para.join(" ").trim();
    para = [];
    if (text) blocks.push({ type: "p", text });
  };

  const flushList = () => {
    if (list?.items.length) blocks.push(list);
    list = null;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushPara();
      flushList();
      continue;
    }

    const heading = line.replace(/^#+\s*/, "").replace(/\*+/g, "").trim();
    if (HEADING.test(heading)) {
      flushPara();
      flushList();
      blocks.push({ type: "h", text: heading.replace(/:$/, "") });
      continue;
    }

    const ol = line.match(/^\d+[\.)]\s+(.*)$/);
    if (ol) {
      flushPara();
      if (list?.type !== "ol") {
        flushList();
        list = { type: "ol", items: [] };
      }
      list.items.push(ol[1]);
      continue;
    }

    const ul = line.match(/^[-*•]\s+(.*)$/);
    if (ul) {
      flushPara();
      if (list?.type !== "ul") {
        flushList();
        list = { type: "ul", items: [] };
      }
      list.items.push(ul[1]);
      continue;
    }

    if (list) {
      list.items[list.items.length - 1] += ` ${line}`;
      continue;
    }

    para.push(line);
  }

  flushPara();
  flushList();
  return blocks;
}

export function AnswerBody({ content }: { content: string }) {
  const blocks = parseAnswerBlocks(content);
  if (!blocks.length) {
    return <div className="body">{content}</div>;
  }

  return (
    <div className="body answer-body">
      {blocks.map((block, i) => {
        if (block.type === "h") {
          return (
            <p key={i} className="answer-h">
              {block.text}
            </p>
          );
        }
        if (block.type === "ol") {
          return (
            <ol key={i} className="answer-steps">
              {block.items.map((item, j) => (
                <li key={j}>{item}</li>
              ))}
            </ol>
          );
        }
        if (block.type === "ul") {
          return (
            <ul key={i} className="answer-bullets">
              {block.items.map((item, j) => (
                <li key={j}>{item}</li>
              ))}
            </ul>
          );
        }
        return <p key={i}>{block.text}</p>;
      })}
    </div>
  );
}
