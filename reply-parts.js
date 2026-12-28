const CODE_ONLY_NOTICE = "代码见下一条，可直接复制。";

// Splits Markdown fences out of an answer. Code keeps every space, tab and blank line.
function splitCodeBlocks(answer) {
  const parts = [];
  let lines = [];
  let fence = null;

  function flush(type) {
    const text = type === "code" ? lines.join("\n") : lines.join("\n").trim();
    if (text.trim()) parts.push({ type, text });
    lines = [];
  }

  for (const line of String(answer || "").replace(/\r\n?/g, "\n").split("\n")) {
    if (!fence) {
      const opening = line.match(/^([ \t]*)(`{3,}|~{3,})([^`]*)$/);
      if (!opening) { lines.push(line); continue; }
      flush("text");
      fence = { indent: opening[1], marker: opening[2] };
      continue;
    }
    const closing = line.match(/^[ \t]*(`{3,}|~{3,})[ \t]*$/);
    if (closing && closing[1][0] === fence.marker[0] && closing[1].length >= fence.marker.length) {
      flush("code");
      fence = null;
      continue;
    }
    // A fence nested in a list indents its content by the same amount.
    lines.push(fence.indent && line.startsWith(fence.indent) ? line.slice(fence.indent.length) : line);
  }
  // A reply cut off before its closing fence is still code.
  flush(fence ? "code" : "text");
  return parts;
}

// Code goes out without the prefix so the whole bubble can be copied. A prefixed
// message always comes first, so the recipient still sees who is answering.
function buildReplyMessages(answer, { prefix, splitCode = false, formatText = (text) => text } = {}) {
  const withPrefix = (text) => ({ type: "text", text: `${prefix}\n${text}` });
  const parts = splitCode ? splitCodeBlocks(answer) : [];
  if (!parts.some((part) => part.type === "code")) return [withPrefix(formatText(answer))];
  const messages = parts.map((part) => part.type === "code" ? part : withPrefix(formatText(part.text)));
  return parts[0].type === "code" ? [withPrefix(CODE_ONLY_NOTICE), ...messages] : messages;
}

// Unprefixed messages can echo back before imsg returns their ID, so match on content too.
function createSentTextTracker({ windowMs = 60000, now = Date.now } = {}) {
  const sent = new Map();
  const key = (chatGuid, text) => `${String(chatGuid || "").trim().toLowerCase().split(/;[-+];/).pop()}\n${String(text || "").replace(/\s+/g, " ").trim()}`;
  return {
    remember(chatGuid, text) {
      for (const [entry, expires] of sent) if (expires <= now()) sent.delete(entry);
      sent.set(key(chatGuid, text), now() + windowMs);
    },
    has(chatGuid, text) { return (sent.get(key(chatGuid, text)) || 0) > now(); }
  };
}

module.exports = { CODE_ONLY_NOTICE, splitCodeBlocks, buildReplyMessages, createSentTextTracker };
