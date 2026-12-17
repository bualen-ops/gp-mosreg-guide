# alice-cursor-bridge

Мост **Яндекс Алиса (Диалоги) → Cursor Agent SDK**.

Алису нельзя перепрошить в Cursor Voice. Этот проект делает навык: голос Алисы → ваш webhook → HTTP API агента → короткий ответ обратно в колонку.

```
Алиса ──POST──► webhook:/alice ──► Agent SDK /v1/session
                     │
                     └── JSON Dialogs ≤ 4.5 с
```

## Состав

| Путь | Назначение |
|------|------------|
| `bot/` | Agent SDK агент (короткие голосовые ответы) |
| `webhook/` | HTTPS webhook для Яндекс Диалогов |
| `evals/` | smoke-проверка инструмента `current_time` |

## Быстрый старт (локально)

Нужны Node 22.13+ и credential Cursor (`npx @grok/agent-sdk@0.8.0 login` или `CURSOR_API_KEY`).

```bash
cd alice-cursor-bridge
cp .env.example .env
# задайте AGENT_BEARER — тот же токен, что у serve

# терминал 1 — агент
npx --yes "@grok/agent-sdk@0.8.0" serve --dir . --bearer-token "$AGENT_BEARER"

# терминал 2 — webhook Алисы
set -a && source .env && set +a
npm run webhook
```

Проверка webhook без Алисы:

```bash
curl -s http://127.0.0.1:8080/health

curl -s -X POST http://127.0.0.1:8080/alice \
  -H 'content-type: application/json' \
  -d '{
    "version":"1.0",
    "session":{"new":true,"session_id":"test","message_id":0},
    "request":{"type":"SimpleUtterance","original_utterance":"","command":""}
  }' | jq .
```

Пример с задачей:

```bash
curl -s -X POST http://127.0.0.1:8080/alice \
  -H 'content-type: application/json' \
  -d '{
    "version":"1.0",
    "session":{"new":false,"session_id":"test","message_id":1},
    "request":{
      "type":"SimpleUtterance",
      "command":"который час в Москве",
      "original_utterance":"который час в Москве"
    },
    "state":{"session":{}}
  }' | jq .
```

Если агент не успел за `AGENT_QUICK_MS`, webhook ответит «Приняла…». Повторите с `"command":"готово?"` и тем же `session_state` из предыдущего ответа.

## Пошаговый деплой

См. **[DEPLOY.md](./DEPLOY.md)** — `serve` + webhook + cloudflared + черновик в Диалогах.

## Публикация навыка в Яндекс Диалогах

1. Откройте [dialogs.yandex.ru](https://dialogs.yandex.ru/) → создать навык → **Кастомный**.
2. Backend URL: `https://<ваш-хост>/alice` (нужен публичный HTTPS).
3. Для локальной отладки поднимите туннель, например:
   ```bash
   cloudflared tunnel --url http://127.0.0.1:8080
   ```
   Webhook URL: `https://<tunnel>/alice`.
4. В консоли Диалогов укажите фразы активации, например: «запусти Курсор», «спроси у Курсора».
5. Прогоните черновик в тестовом виджете Диалогов, затем подайте на модерацию при необходимости.

### Ограничение 4.5 секунды

Диалоги ждут ответ навыка максимум ~4.5 с. Агент часто думает дольше. Мост:

1. Стартует сессию Agent SDK.
2. Коротко ждёт быстрый ответ (`AGENT_QUICK_MS`, по умолчанию 2.8 с).
3. Если не успел — говорит «Приняла…» и кладёт `agentSessionId` / `continuationToken` в `session_state`.
4. На фразу «готово?» читает последний ответ агента из `/v1/session/:id/events`.

## Переменные окружения

См. `.env.example`.

| Переменная | Смысл |
|------------|--------|
| `AGENT_BASE_URL` | База HTTP API агента, со slug: `http://127.0.0.1:3000/alice-cursor-bridge` |
| `AGENT_BEARER` | Токен `serve --bearer-token` |
| `WEBHOOK_PORT` | Порт webhook (8080) |
| `AGENT_QUICK_MS` | Бюджет ожидания быстрого ответа |

## Скрипты

```bash
npm run check      # tsc
npm run dev        # playground агента
npm run webhook    # сервер Алисы
npm run validate   # agent-sdk validate
```

## Вынести в отдельный репозиторий

Каталог `alice-cursor-bridge/` самодостаточен: скопируйте его в новый git-репозиторий, выполните `npm install`, настройте `.env`.

## Что это не делает

- Не заменяет нативный Voice в Cursor IDE.
- Не перепрошивает колонку с Алисой.
- Не даёт Алисе доступ к вашему локальному IDE без вашего агента и секретов.
