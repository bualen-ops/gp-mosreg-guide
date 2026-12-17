import { defineEval } from "@grok/agent-sdk/evals";

export default defineEval({
  tags: ["smoke"],
  description: "Uses current_time and answers briefly in Russian.",
  async test(t) {
    await t.send("Который сейчас час в Москве? Используй инструмент.");
    t.succeeded();
    t.calledTool("current_time");
  },
});
