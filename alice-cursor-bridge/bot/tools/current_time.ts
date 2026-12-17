import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";

export default defineTool({
  description:
    "Return the current date and time in a timezone (default Europe/Moscow).",
  effect: "read",
  inputSchema: z.object({
    timeZone: z
      .string()
      .optional()
      .describe("IANA timezone, e.g. Europe/Moscow"),
  }),
  async execute({ timeZone }) {
    const zone = timeZone?.trim() || "Europe/Moscow";
    const now = new Date();
    const formatted = new Intl.DateTimeFormat("ru-RU", {
      timeZone: zone,
      dateStyle: "full",
      timeStyle: "medium",
    }).format(now);
    return { iso: now.toISOString(), timeZone: zone, formatted };
  },
});
