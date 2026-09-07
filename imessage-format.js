function cleanInlineMarkdown(value) {
  return String(value || "")
    .replace(/<br\s*\/?>/gi, "；")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1（$2）")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/~~(.*?)~~/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function splitTableRow(line) {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cleanInlineMarkdown(cell));
}

function isTableSeparator(line) {
  const cells = splitTableRow(line);
  return (
    cells.length >= 2 &&
    cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s+/g, "")))
  );
}

function convertTable(headers, rows) {
  return rows
    .map((row) => {
      const parts = [];

      for (let index = 0; index < row.length; index += 1) {
        const value = cleanInlineMarkdown(row[index]);
        if (!value) continue;

        const header = cleanInlineMarkdown(headers[index] || "");
        parts.push(header ? `${header}：${value}` : value);
      }

      return parts.length ? `- ${parts.join("；")}` : "";
    })
    .filter(Boolean);
}

function formatForIMessage(markdown) {
  const normalized = String(markdown || "").replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const output = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const nextLine = lines[index + 1] || "";

    if (
      line.includes("|") &&
      nextLine.includes("|") &&
      isTableSeparator(nextLine)
    ) {
      const headers = splitTableRow(line);
      const rows = [];
      index += 2;

      while (index < lines.length && lines[index].includes("|")) {
        rows.push(splitTableRow(lines[index]));
        index += 1;
      }

      output.push(...convertTable(headers, rows));
      index -= 1;
      continue;
    }

    if (/^\s*(```|~~~)/.test(line)) {
      continue;
    }

    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      continue;
    }

    let cleaned = line
      .replace(/^\s{0,3}#{1,6}\s+/, "")
      .replace(/^\s*>\s?/, "")
      .replace(/^\s*[-*+]\s+/, "- ");

    cleaned = cleanInlineMarkdown(cleaned);
    output.push(cleaned);
  }

  return output
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

module.exports = {
  cleanInlineMarkdown,
  formatForIMessage
};
