# Минимальный деплой: Алиса → Курсор

Нужны три части: **агент**, **webhook**, **навык в Диалогах**.

## Вариант A — всё на своём компьютере (быстрый тест)

### 1. Агент

```bash
cd alice-cursor-bridge
npx --yes "@grok/agent-sdk@0.8.0" login
export AGENT_BEARER="$(openssl rand -hex 24)"
npx --yes "@grok/agent-sdk@0.8.0" serve --dir . --bearer-token "$AGENT_BEARER"
```

База API: `http://127.0.0.1:3000/alice-cursor-bridge`

### 2. Webhook

В другом терминале:

```bash
cd alice-cursor-bridge
cp -n .env.example .env
# в .env:
# AGENT_BASE_URL=http://127.0.0.1:3000/alice-cursor-bridge
# AGENT_BEARER=<тот же токен, что выше>
npm run webhook
```

Проверка: `curl -s http://127.0.0.1:8080/health`

### 3. Публичный HTTPS (cloudflared)

Диалогам нужен HTTPS снаружи. В третьем терминале:

```bash
cloudflared tunnel --url http://127.0.0.1:8080
```

Скопируйте URL вида `https://….trycloudflare.com`. Webhook навыка:

`https://….trycloudflare.com/alice`

Туннель живёт, пока открыт терминал. Для продакшена — свой домен / VPS.

### 4. Черновик навыка в Яндекс Диалогах

1. Зайдите в [dialogs.yandex.ru](https://dialogs.yandex.ru/) под Яндекс ID.
2. **Создать навык** → тип **Кастомный** (не «В навыке Алисы» / Smart Home).
3. Имя, например: `Курсор`.
4. Вкладка **Backend** / **Webhook**:
   - URL: `https://<tunnel>/alice`
   - метод POST, JSON.
5. Фразы активации (примеры):
   - `запусти Курсор`
   - `открой Курсор`
   - `спроси у Курсора`
6. Сохраните → **Тестирование** в консоли:
   - вход в навык → должно быть «Слушаю…»
   - «который час в Москве» → ответ агента или «Приняла…» / «готово?»
7. На колонке: «Алиса, запусти навык Курсор» (после модерации/публикации черновика — по правилам платформы; в тесте консоли можно без публикации).

### 5. Диалог голосом

| Вы | Алиса |
|----|--------|
| запусти Курсор | Слушаю… |
| который час в Москве | краткий ответ **или** Приняла… |
| готово? | ответ агента, если ещё думал |
| хватит | До связи |

---

## Вариант B — агент на Cursor hosting + webhook локально

1. Задеплойте агент из каталога `alice-cursor-bridge` (slug `alice-cursor-bridge`).
2. В [Deployed Agents](https://cursor.com/dashboard/deployed-agents) возьмите **alias URL** и **alias token** (токен показывают один раз; иначе Rotate token).
3. В `.env` webhook:

```bash
AGENT_BASE_URL=https://<alias-host>/alice-cursor-bridge   # как в dashboard
AGENT_BEARER=<alias-token>
```

4. Дальше как в варианте A: `npm run webhook` + `cloudflared` + URL в Диалогах.

Webhook должен оставаться вашим: на hosting кастомные каналы отвечают `202` без тела, а Диалогам нужен JSON ответа навыка за ~4.5 с.

---

## Чеклист, если «не отвечает»

| Симптом | Что проверить |
|---------|----------------|
| Диалоги: навык не отвечает | cloudflared жив? `/alice` отдаёт JSON? таймаут 4.5 с |
| «Не достучалась до Курсора» | `AGENT_BASE_URL`, токен, `serve`/deploy running |
| Вечно «Приняла…» | агент думает дольше `AGENT_QUICK_MS`; спросите «готово?» |
| 401 от агента | неверный bearer / alias token |

## Безопасность

- Не светите `AGENT_BEARER` / alias token в репозитории и в чатах.
- Туннель trycloudflare.com — только для отладки.
- Навык в проде лучше с ограниченным кругом пользователей (настройки Диалогов).
