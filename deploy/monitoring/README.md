# Production: контроль после выпуска

На VPS каталог `/etc/fences` доступен только root. Установить туда `watch.py`, `fences.nft`,
а юниты `fences-*` — в `/etc/systemd/system`. `telegram.env` (0600) содержит только
TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID и при необходимости TELEGRAM_API_IP/TELEGRAM_PROXY_URL.
После `systemctl daemon-reload` включить `fences-firewall.service` и `fences-watch.timer`.
До применения проверить `nft -c -f /etc/fences/fences.nft`, оставить второй SSH-сеанс
и запланировать удаление только таблицы `inet fences` при недоступности.

Файл `nginx/fences-filter.conf` устанавливается в `conf.d/zz-fences-filter.conf`
после `monitoring-key.conf` (тот задаёт map_hash_bucket_size). В HTTPS server
подключить `snippets/fences-site.conf`. После наблюдения проверить `fences-probes.log`,
переключить `limit_req_dry_run` в `off` и подключить `snippets/fences-block.conf`.
Перед каждой перезагрузкой выполнить `nginx -t`. Для возврата в наблюдение убрать
подключение блокировки и вернуть `limit_req_dry_run on`.

Мониторинг запускать из каталога проекта на VPS:
`docker compose --env-file .env --env-file /etc/fences/monitoring.env -f docker-compose.monitoring.yml up -d`.
В отдельном `monitoring.env` (0600) — MONITORING_PG_DSN и REDIS_EXPORTER_PASSWORD
пользователя monitor. Приложение использует REDIS_PASSWORD из `.env`.
После смены учётных данных проверять подключение заново, `redis_up`, `nginx_up`, `pg_up`,
`systemctl status fences-watch.timer` и `journalctl -u fences-watch.service`.
Для доставки оповещений при потере всего VPS требуется внешний наблюдатель.
