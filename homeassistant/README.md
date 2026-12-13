# Home Assistant → `ha.alenos.ru`

Docker Container на Timeweb (`5.42.116.238`) за Caddy.

## Быстрый деплой

С машины, где уже есть SSH (`timeweb-n8n` или `root@5.42.116.238`):

```bash
chmod +x homeassistant/deploy.sh
SSH_HOST=timeweb-n8n ./homeassistant/deploy.sh
```

DNS: `ha.alenos.ru` → `5.42.116.238` (A-запись).

## После первого входа

1. Открыть https://ha.alenos.ru → создать админа  
2. Установить [HACS](https://hacs.xyz/docs/setup/download)  
3. Интеграции:
   - **Tuya** (Smart Life) — официальная  
   - **Pushok Zigbee Hub** — HACS custom repo `https://github.com/kosyakow/ha-pushok-hub`  
   - **Yandex Smart Home** — HACS, облако Yaha Cloud для Алисы  
4. Собрать Lovelace-дашборд по комнатам / устройствам  

## Файлы

| Файл | Назначение |
|------|------------|
| `docker-compose.yml` | контейнер HA, порт только `127.0.0.1:8123` |
| `Caddyfile.ha.alenos.ru` | reverse proxy + TLS через Caddy |
| `config/configuration.yaml` | TZ Moscow, trusted_proxies для Caddy |
| `deploy.sh` | заливка и запуск по SSH |
