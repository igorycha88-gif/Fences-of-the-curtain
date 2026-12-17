import unittest
from unittest.mock import Mock, patch
from watch import update, checks, send


class WatchTests(unittest.TestCase):
    def test_short_failure_then_incident_and_recovery(self):
        state, send = {}, Mock()
        for now, failed in [(0, True), (10, False), (20, True), (79, True)]:
            update(state, 'redis', failed, 60, now, send)
        send.assert_not_called()
        for now, failed in [(80, True), (120, True), (150, False), (180, False)]:
            update(state, 'redis', failed, 60, now, send)
        self.assertEqual(send.call_count, 2)
        self.assertIn('восстановлено', send.call_args.args[0])
        self.assertEqual(state, {})

    def test_retry_after_send_failure(self):
        state = {}
        with self.assertRaises(RuntimeError):
            update(state, 'site', True, 0, 0, Mock(side_effect=RuntimeError))
        self.assertFalse(state['site']['sent'])

    @patch('watch.os.environ', {'TELEGRAM_BOT_TOKEN': 'test-token', 'TELEGRAM_CHAT_ID': '123'})
    @patch('watch.subprocess.run')
    def test_delivery_keeps_credentials_out_of_argv(self, run):
        run.return_value = Mock(returncode=0, stdout='{"ok":true}')
        send('test')
        self.assertNotIn('test-token', str(run.call_args.args))
        run.return_value = Mock(returncode=1)
        with self.assertRaises(RuntimeError):
            send('test')

    @patch('watch.subprocess.run')
    @patch('watch.Path.read_text', return_value='MemTotal: 100 kB\nMemAvailable: 9 kB')
    @patch('watch.errors', return_value=6)
    @patch('watch.urllib.request.urlopen')
    def test_exporter_up_but_redis_down(self, request, errors, read, run):
        import json
        jobs = ['redis', 'postgres', 'nginx', 'node', 'prometheus', 'nextjs-app']
        rows = [{'metric': {'job': job, '__name__': 'up'}, 'value': [1, '1']} for job in jobs]
        rows.append({'metric': {'job': 'redis', '__name__': 'redis_up'}, 'value': [1, '0']})
        request.return_value.__enter__.return_value.read.side_effect = [
            '{"status":"ok"}', json.dumps({'data': {'result': rows}})]
        run.return_value.stdout = 'notAfter=Jan 18 12:26:43 2027 GMT'
        alerts = {name: delay for name, failed, delay in checks(1) if failed}
        self.assertNotIn('Потеря метрик', alerts)
        self.assertEqual(alerts['redis: источник метрик недоступен'], 60)
        self.assertEqual(alerts['RAM >90%'], 300)
        self.assertEqual(alerts['HTTP 5xx >5 за 5 минут'], 0)
