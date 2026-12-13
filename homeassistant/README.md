# Home Assistant → `ha.alenos.ru`

Docker Container на Timeweb (`5.42.116.238`) за Caddy.

## Быстрый деплой

С машины, где уже есть SSH (`timeweb-n8n` или `root@5.42.116.238`):

```bash
chmod +x homeassistant/deploy.sh
SSH_HOST=timeweb-n8n ./homeassistant/deploy.sh
```

DNS: `ha.alenos.ru` → `5.42.116.238` (A-запись в Timeweb).

Живой инстанс: `/opt/homeassistant` + блок `ha.alenos.ru` в `/opt/n8n/Caddyfile`.

## После первого входа

1. Открыть https://ha.alenos.ru → создать админа  
2. Установить [HACS](https://hacs.xyz/docs/setup/download)  
3. Интеграции:
   - **Tuya** (Smart Life) — официальная  
   - **Pushok Zigbee Hub** — HACS custom repo `https://github.com/kosyakow/ha-pushok-hub`  
   - **Yandex Smart Home** — HACS, облако Yaha Cloud для Алисы  
4. Собрать Lovelace-дашборд по комнатам / устройствам  

## Прокси (HA 2026.12+)

Секция `http:` в YAML deprecated: `trusted_proxies` живут в `.storage/http`.  
`deploy.sh` один раз кладёт seed `config/http.storage.seed.json` (Docker-сеть `172.18.0.0/16` + `172.16.0.0/12`), иначе Caddy получит `400 Bad Request`.

## Файлы

| Файл | Назначение |
|------|------------|
| `docker-compose.yml` | контейнер HA в сети `n8n_default` |
| `Caddyfile.ha.alenos.ru` | reverse proxy + TLS через Caddy |
| `config/configuration.yaml` | TZ Moscow, без `http:` |
| `config/http.storage.seed.json` | trusted_proxies для Caddy |
| `deploy.sh` | заливка и запуск по SSH |
