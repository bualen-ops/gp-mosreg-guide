/**
 * Thin client for Agent SDK HTTP session API.
 *
 * Example:
 *   await startOrContinue({ message: "привет" })
 *   → { sessionId, continuationToken }
 *   await waitForAssistantText(sessionId) → "Краткий ответ…"
 */

export type AgentHandle = {
  sessionId: string;
  continuationToken?: string;
};

export type AgentClientOptions = {
  baseUrl: string;
  /**
   * Local `serve --bearer-token`, or the hosted deployment alias token.
   * Hosted session API requires the alias token (Bearer and/or X-Agent-Alias-Token).
   */
  bearerToken: string;
  /** How long to wait for the first assistant text when polling (ms). */
  pollTimeoutMs?: number;
  pollIntervalMs?: number;
};

type Json = Record<string, unknown>;

function authHeaders(token: string): HeadersInit {
  return {
    "content-type": "application/json",
    authorization: `Bearer ${token}`,
    // Hosted deployments accept the alias token on this header.
    "x-agent-alias-token": token,
  };
}

async function readJson(res: Response): Promise<Json> {
  const text = await res.text();
  try {
    return text ? (JSON.parse(text) as Json) : {};
  } catch {
    return { raw: text };
  }
}

export function createAgentClient(opts: AgentClientOptions) {
  const base = opts.baseUrl.replace(/\/$/, "");
  const pollTimeoutMs = opts.pollTimeoutMs ?? 12_000;
  const pollIntervalMs = opts.pollIntervalMs ?? 400;

  async function startOrContinue(
    message: string,
    prev?: Pick<AgentHandle, "sessionId" | "continuationToken"> | null,
  ): Promise<AgentHandle> {
    const url =
      prev?.sessionId && prev.continuationToken
        ? `${base}/v1/session/${encodeURIComponent(prev.sessionId)}`
        : `${base}/v1/session`;

    const body =
      prev?.sessionId && prev.continuationToken
        ? { message, continuationToken: prev.continuationToken }
        : { message };

    const res = await fetch(url, {
      method: "POST",
      headers: authHeaders(opts.bearerToken),
      body: JSON.stringify(body),
    });
    const data = await readJson(res);
    if (!res.ok) {
      throw new Error(
        `agent HTTP ${res.status}: ${String(data.message || data.error || res.statusText)}`,
      );
    }

    const sessionId = String(data.sessionId || prev?.sessionId || "");
    if (!sessionId) {
      throw new Error("agent response missing sessionId");
    }

    return {
      sessionId,
      continuationToken:
        typeof data.continuationToken === "string"
          ? data.continuationToken
          : prev?.continuationToken,
    };
  }

  function extractAssistantTexts(events: unknown[]): string[] {
    const out: string[] = [];
    for (const raw of events) {
      if (!raw || typeof raw !== "object") continue;
      const e = raw as Record<string, unknown>;
      const type = String(e.type || e.kind || "");
      const looksAssistant =
        /assistant|agent\.message|message\.completed|turn\.completed/i.test(
          type,
        ) || e.role === "assistant";

      const candidates = [
        e.text,
        e.message,
        e.content,
        typeof e.data === "object" && e.data
          ? (e.data as Json).text || (e.data as Json).message
          : undefined,
      ];

      for (const c of candidates) {
        if (typeof c === "string" && c.trim()) {
          if (looksAssistant || type === "" || type === "message") {
            out.push(c.trim());
          }
          break;
        }
      }

      // Nested message object
      if (e.message && typeof e.message === "object") {
        const m = e.message as Json;
        if (typeof m.text === "string" && m.text.trim()) {
          out.push(m.text.trim());
        }
      }
    }
    return out;
  }

  async function fetchEvents(sessionId: string): Promise<unknown[]> {
    const res = await fetch(
      `${base}/v1/session/${encodeURIComponent(sessionId)}/events?format=json`,
      { headers: authHeaders(opts.bearerToken) },
    );
    const data = await readJson(res);
    if (!res.ok) {
      throw new Error(
        `agent events HTTP ${res.status}: ${String(data.message || data.error || res.statusText)}`,
      );
    }
    if (Array.isArray(data.events)) return data.events;
    if (Array.isArray(data)) return data;
    return [];
  }

  async function waitForAssistantText(
    sessionId: string,
    options?: { afterCount?: number },
  ): Promise<string | null> {
    const afterCount = options?.afterCount ?? 0;
    const deadline = Date.now() + pollTimeoutMs;

    while (Date.now() < deadline) {
      const events = await fetchEvents(sessionId);
      const texts = extractAssistantTexts(events);
      if (texts.length > afterCount) {
        return texts[texts.length - 1] ?? null;
      }
      await new Promise((r) => setTimeout(r, pollIntervalMs));
    }
    return null;
  }

  async function listAssistantTexts(sessionId: string): Promise<string[]> {
    const events = await fetchEvents(sessionId);
    return extractAssistantTexts(events);
  }

  async function latestAssistantText(sessionId: string): Promise<string | null> {
    const texts = await listAssistantTexts(sessionId);
    return texts.at(-1) ?? null;
  }

  return {
    startOrContinue,
    waitForAssistantText,
    latestAssistantText,
    listAssistantTexts,
  };
}
