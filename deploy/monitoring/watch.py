"""Local production watchdog. Never emit response bodies or credentials."""
import json
import logging
import os
import shutil
import ssl
import subprocess
import time
import urllib.request
from urllib.parse import urlencode
from pathlib import Path

STATE = Path('/var/lib/fences-watch/state.json')
HOST = 'zabor-i-naves.ru'


def send(text):
    token = os.environ['TELEGRAM_BOT_TOKEN']
    chat = os.environ['TELEGRAM_CHAT_ID']
    args = ['curl', '-fsS', '--max-time', '8', '--config', '-']
    # Keep both the token and the destination out of process arguments.
    config = [f'url = "https://api.telegram.org/bot{token}/sendMessage"',
              f'data-urlencode = "chat_id={chat}"', f'data-urlencode = "text={text}"']
    ip = os.getenv('TELEGRAM_API_IP', '').split(',')[0]
    if ip:
        args.extend(['--resolve', f'api.telegram.org:443:{ip}'])
    elif os.getenv('TELEGRAM_PROXY_URL'):
        config.append(f'proxy = "{os.environ["TELEGRAM_PROXY_URL"]}"')
    result = subprocess.run(args, input='\n'.join(config) + '\n', text=True, capture_output=True)
    if result.returncode or not json.loads(result.stdout).get('ok'):
        raise RuntimeError('Telegram delivery failed')


def update(state, key, failed, delay, now, notify):
    if failed:
        item = state.setdefault(key, {'since': now, 'sent': False})
        if not item['sent'] and now - item['since'] >= delay:
            notify(f'🔴 {HOST}: {key}')
            item['sent'] = True
    elif key in state:
        if state[key]['sent']:
            notify(f'🟢 {HOST}: восстановлено — {key}')
        del state[key]


def errors(now):
    count = 0
    for suffix in ['', '.1']:
        path = Path('/var/log/nginx/fences-errors.log' + suffix)
        if path.exists():
            with path.open() as stream:
                count += sum(float(line.split()[0]) >= now - 300 for line in stream if line.strip())
    return count


def checks(now):
    try:
        with urllib.request.urlopen(f'https://{HOST}/api/health', timeout=5) as response:
            health = json.load(response)
        yield 'Сайт недоступен', health.get('status') != 'ok', 60
    except Exception as exc:
        logging.warning('health: %s', type(exc).__name__)
        yield 'Сайт недоступен', True, 60
    try:
        # A PromQL "or" drops source metrics with the same labels as up.
        query = urlencode({'query': '{__name__=~"up|redis_up|pg_up|nginx_up"}'})
        with urllib.request.urlopen('http://127.0.0.1:9090/api/v1/query?' + query, timeout=3) as response:
            rows = json.load(response)['data']['result']
        values = {(r['metric']['__name__'], r['metric']['job']): float(r['value'][1]) for r in rows}
        for metric, job in [('redis_up', 'redis'), ('pg_up', 'postgres'), ('nginx_up', 'nginx')]:
            yield job + ': источник метрик недоступен', values.get((metric, job)) != 1, 60
        jobs = ['redis', 'postgres', 'nginx', 'node', 'prometheus', 'nextjs-app']
        yield 'Потеря метрик', any(values.get(('up', job)) != 1 for job in jobs), 180
    except Exception as exc:
        logging.warning('metrics: %s', type(exc).__name__)
        yield 'Потеря метрик', True, 180
    disk = shutil.disk_usage('/')
    yield 'Диск >80%', disk.used / disk.total > .8, 0
    mem = {line.split(':')[0]: int(line.split()[1]) for line in Path('/proc/meminfo').read_text().splitlines()}
    yield 'RAM >90%', mem['MemAvailable'] < mem['MemTotal'] * .1, 300
    yield 'HTTP 5xx >5 за 5 минут', errors(now) > 5, 0
    try:
        result = subprocess.run(['openssl', 'x509', '-in', f'/etc/letsencrypt/live/{HOST}/cert.pem',
                                 '-noout', '-enddate'], capture_output=True, text=True, check=True)
        expires = ssl.cert_time_to_seconds(result.stdout.strip().split('=', 1)[1])
    except Exception as exc:
        logging.warning('certificate: %s', type(exc).__name__)
        expires = 0
    yield 'SSL менее 14 дней или недоступен', expires - now < 14 * 86400, 0


if __name__ == '__main__':
    state = json.loads(STATE.read_text()) if STATE.exists() else {}
    now = time.time()
    for key, failed, delay in checks(now):
        try:
            update(state, key, failed, delay, now, send)
        except Exception as exc:
            logging.error('notification %s: %s', key, type(exc).__name__)
    tmp = STATE.with_suffix('.tmp')
    tmp.write_text(json.dumps(state))
    tmp.replace(STATE)
