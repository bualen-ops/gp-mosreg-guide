/**
 * Yandex Alice (Dialogs) webhook → Cursor Agent SDK HTTP API.
 *
 * Alice must get a JSON reply within ~4.5s. Agent turns are often slower,
 * so we:
 *   1) start/continue the agent session,
 *   2) try a short poll for a ready answer,
 *   3) otherwise ack and store session handles in session_state;
 *      the user says «готово?» to hear the result.
 *
 * Env:
 *   AGENT_BASE_URL   — e.g. http://127.0.0.1:3000/alice-cursor-bridge
 *   AGENT_BEARER     — serve --bearer-token value
 *   WEBHOOK_PORT     — default 8080
 *   AGENT_QUICK_MS   — max wait for a fast agent reply (default 2800)
 */

import http from "node:http";
import { createAgentClient } from "./agent-client.ts";
import type { AliceRequest, AliceResponse, AliceSessionState } from "./types.ts";

const PORT = Number(process.env.WEBHOOK_PORT || 8080);
const AGENT_BASE_URL = process.env.AGENT_BASE_URL || "";
const AGENT_BEARER = process.env.AGENT_BEARER || "";
const AGENT_QUICK_MS = Number(process.env.AGENT_QUICK_MS || 2800);

const EXIT_RE = /^(хватит|выход|закрой|стоп|все|всё)([\s!.]|$)/i;
const READY_RE = /^(готово|результат|ответ|ну\s*что)([\s?!]|$)/i;

function clip(text: string, max = 1024): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1).trimEnd()}…`;
}

function reply(
  text: string,
  opts: { end?: boolean; state?: AliceSessionState } = {},
): AliceResponse {
  const body = clip(text);
  const end = Boolean(opts.end);
  return {
    version: "1.0",
    response: {
      text: body,
      tts: body,
      end_session: end,
      buttons: end
        ? []
        : [
            { title: "Готово?", hide: true },
            { title: "Хватит", hide: true },
          ],
    },
    session_state: opts.state || {},
  };
}

function utteranceOf(req: AliceRequest): string {
  return (
    req.request?.command ||
    req.request?.original_utterance ||
    ""
  ).trim();
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

function sendJson(res: http.ServerResponse, status: number, data: unknown) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

async function handleAlice(
  aliceReq: AliceRequest,
  agent: ReturnType<typeof createAgentClient>,
): Promise<AliceResponse> {
  const text = utteranceOf(aliceReq);
  const state: AliceSessionState = { ...(aliceReq.state?.session || {}) };
  const isNew = Boolean(aliceReq.session?.new);

  if (EXIT_RE.test(text)) {
    return reply("До связи.", { end: true });
  }

  if (isNew && !text) {
    return reply("Слушаю. Скажите задачу для Курсора.", { state });
  }

  if (READY_RE.test(text) && state.agentSessionId) {
    const ready = await agent.latestAssistantText(state.agentSessionId);
    if (ready) {
      return reply(ready, {
        state: { ...state, pending: false },
      });
    }
    return reply("Ещё думаю. Спросите «готово?» чуть позже.", {
      state: { ...state, pending: true },
    });
  }

  if (!text) {
    return reply("Не расслышала. Повторите, пожалуйста.", { state });
  }

  const prev =
    state.agentSessionId && state.continuationToken
      ? {
          sessionId: state.agentSessionId,
          continuationToken: state.continuationToken,
        }
      : null;

  let priorCount = 0;
  if (prev?.sessionId) {
    try {
      priorCount = (await agent.listAssistantTexts(prev.sessionId)).length;
    } catch {
      priorCount = 0;
    }
  }

  const handle = await agent.startOrContinue(text, prev);
  const answer = await agent.waitForAssistantText(handle.sessionId, {
    afterCount: priorCount,
  });

  const nextState: AliceSessionState = {
    agentSessionId: handle.sessionId,
    continuationToken: handle.continuationToken,
    pending: !answer,
  };

  if (answer) {
    return reply(answer, { state: nextState });
  }

  return reply(
    "Приняла. Скажите «готово?», когда хотите услышать ответ.",
    { state: nextState },
  );
}

function main() {
  if (!AGENT_BASE_URL || !AGENT_BEARER) {
    console.error(
      "Set AGENT_BASE_URL and AGENT_BEARER before starting the webhook.",
    );
    process.exit(1);
  }

  const agent = createAgentClient({
    baseUrl: AGENT_BASE_URL,
    bearerToken: AGENT_BEARER,
    pollTimeoutMs: AGENT_QUICK_MS,
    pollIntervalMs: 350,
  });

  const server = http.createServer(async (req, res) => {
    if (req.method === "GET" && (req.url === "/" || req.url === "/health")) {
      sendJson(res, 200, { ok: true, service: "alice-cursor-bridge-webhook" });
      return;
    }

    if (req.method !== "POST" || req.url !== "/alice") {
      sendJson(res, 404, { ok: false, error: "not_found" });
      return;
    }

    try {
      const raw = await readBody(req);
      const aliceReq = JSON.parse(raw || "{}") as AliceRequest;
      const out = await handleAlice(aliceReq, agent);
      sendJson(res, 200, out);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("[alice]", message);
      sendJson(
        res,
        200,
        reply("Не достучалась до Курсора. Попробуйте ещё раз."),
      );
    }
  });

  server.listen(PORT, () => {
    console.log(`Alice webhook listening on :${PORT}/alice`);
    console.log(`Agent base: ${AGENT_BASE_URL}`);
  });
}

main();
