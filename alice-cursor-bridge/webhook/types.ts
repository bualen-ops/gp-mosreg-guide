/** Yandex Dialogs (Alice) protocol v1.0 — request/response shapes we use. */

export type AliceRequest = {
  version?: string;
  meta?: {
    locale?: string;
    timezone?: string;
  };
  request?: {
    type?: string;
    command?: string;
    original_utterance?: string;
    payload?: unknown;
  };
  session?: {
    new?: boolean;
    session_id?: string;
    message_id?: number;
    user_id?: string;
  };
  state?: {
    session?: AliceSessionState;
  };
};

export type AliceSessionState = {
  agentSessionId?: string;
  continuationToken?: string;
  pending?: boolean;
};

export type AliceResponse = {
  version: string;
  response: {
    text: string;
    tts?: string;
    end_session: boolean;
    buttons?: Array<{ title: string; hide?: boolean }>;
  };
  session_state?: AliceSessionState;
};
