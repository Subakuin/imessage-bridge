async function parseChatCompletionsSse(response) {
  if (!response.body) {
    throw new Error("OpenAI-compatible 流式响应没有 body");
  }

  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let finishReason = null;
  let usage = null;
  let streamError = null;

  function processFrame(frame) {
    const dataLines = frame
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim());

    for (const data of dataLines) {
      if (!data || data === "[DONE]") continue;

      let payload;
      try {
        payload = JSON.parse(data);
      } catch {
        continue;
      }

      const choice = payload?.choices?.[0];
      if (typeof choice?.delta?.content === "string") {
        content += choice.delta.content;
      }
      if (choice?.finish_reason) finishReason = choice.finish_reason;
      if (payload?.usage) usage = payload.usage;
      if (payload?.error) streamError = payload.error;
    }
  }

  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let boundary = buffer.search(/\r?\n\r?\n/);

    while (boundary >= 0) {
      const match = buffer.match(/\r?\n\r?\n/);
      const separatorLength = match?.[0]?.length || 2;
      processFrame(buffer.slice(0, boundary));
      buffer = buffer.slice(boundary + separatorLength);
      boundary = buffer.search(/\r?\n\r?\n/);
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) processFrame(buffer);

  if (streamError || (finishReason && finishReason !== "stop")) {
    const message =
      streamError?.message || `Hermes 流式返回异常结束：${finishReason}`;
    const error = new Error(message);
    error.responseBody = streamError || { finish_reason: finishReason };
    throw error;
  }

  return {
    choices: [
      {
        index: 0,
        message: { role: "assistant", content },
        finish_reason: finishReason || "stop"
      }
    ],
    ...(usage ? { usage } : {})
  };
}

module.exports = { parseChatCompletionsSse };
