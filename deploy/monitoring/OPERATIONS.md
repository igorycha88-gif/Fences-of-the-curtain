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

Для смены `listen 8099` на `listen 127.0.0.1:8099` временно убрать файл
`stub_status.conf` из `conf.d/*.conf`, проверить конфигурацию и выполнить reload.
Убедиться, что `ss -ltn` больше не показывает 8099, затем вернуть файл с новой
привязкой и повторить проверку и reload. При смене адреса за один шаг старый
сокет препятствует запуску новых worker-процессов.

Перед выпуском установить оба обновлённых файла `fences-filter.conf` и
`fences-site.conf`, сохраняя режим блокировки. В каталоге проекта на VPS:
`bash -c 'source scripts/nginx-switch.sh; verify_nginx_route 3001'`.
Проверка использует локальную HTTPS-пробу и `/var/log/nginx/fences-route.log`.
Тест отказа без изменения nginx: `bash scripts/test-nginx-switch.sh`.

Мониторинг запускать из каталога проекта на VPS:
`docker compose --env-file .env --env-file /etc/fences/monitoring.env -f docker-compose.monitoring.yml up -d`.
В отдельном `monitoring.env` (0600) — MONITORING_PG_DSN и REDIS_EXPORTER_PASSWORD
пользователя monitor. Приложение использует REDIS_PASSWORD из `.env`.
После смены учётных данных проверять подключение заново, `redis_up`, `nginx_up`, `pg_up`,
`systemctl status fences-watch.timer` и `journalctl -u fences-watch.service`.
Для доставки оповещений при потере всего VPS требуется внешний наблюдатель.
