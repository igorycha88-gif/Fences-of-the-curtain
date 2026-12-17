jest.mock('@/lib/redis', () => ({
  redis: {
    get: jest.fn(),
    setex: jest.fn(),
  },
}));

jest.mock('@/lib/logger', () => ({
  __esModule: true,
  default: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

jest.mock('@/lib/geo-proxy', () => ({
  getGeoDispatcher: jest.fn().mockReturnValue(undefined),
}));

import { redis } from '@/lib/redis';
import logger from '@/lib/logger';
import { getGeoDispatcher } from '@/lib/geo-proxy';
import { getCityByIP } from '@/services/admin/ipLookupService';

const mockRedis = redis as any;
const mockLogger = logger as any;
const mockGetGeoDispatcher = getGeoDispatcher as jest.Mock;

const ok = (body: unknown) =>
  Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);

const httpError = (status: number) =>
  Promise.resolve({ ok: false, status, json: () => Promise.resolve({}) } as Response);

const IP_API_URL = 'http://ip-api.com/json/8.8.8.8';
const IPWHO_URL = 'https://ipwho.is/8.8.8.8';

describe('ipLookupService (ЧТЗ_Фикс_Геолокация_Город_Пользователя)', () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    fetchMock = jest.fn();
    global.fetch = fetchMock as any;
    mockRedis.get.mockResolvedValue(null);
    mockRedis.setex.mockResolvedValue('OK');
    mockGetGeoDispatcher.mockReturnValue(undefined);
  });

  describe('валидация IP', () => {
    it('возвращает null для unknown без запросов', async () => {
      await expect(getCityByIP('unknown')).resolves.toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(mockRedis.get).not.toHaveBeenCalled();
    });

    it('возвращает null для localhost', async () => {
      await expect(getCityByIP('127.0.0.1')).resolves.toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('разворачивает IPv6-mapped IPv4 (::ffff:) в обычный IPv4', async () => {
      fetchMock.mockImplementation((url: string) =>
        ok({ success: true, city: 'Ashburn', region: 'Virginia', country: 'United States' })
      );

      const result = await getCityByIP('::ffff:8.8.8.8');

      expect(result).toBe('Ashburn, Virginia, United States');
      expect(fetchMock).toHaveBeenCalledWith(
        'https://ipwho.is/8.8.8.8?fields=success,city,region,country',
        expect.anything()
      );
    });
  });

  describe('Redis-кэш', () => {
    it('возвращает закэшированное значение без fetch', async () => {
      mockRedis.get.mockResolvedValueOnce('Москва, Москва');

      await expect(getCityByIP('8.8.8.8')).resolves.toBe('Москва, Москва');

      expect(fetchMock).not.toHaveBeenCalled();
      expect(mockRedis.get).toHaveBeenCalledWith('geo:8.8.8.8');
    });

    it('продолжает к провайдеру при ошибке Redis-чтения', async () => {
      mockRedis.get.mockRejectedValueOnce(new Error('redis down'));
      fetchMock.mockImplementation((url: string) =>
        url.startsWith('https://ipwho.is')
          ? ok({ success: true, city: 'Ashburn', region: 'Virginia', country: 'United States' })
          : Promise.reject(new Error('primary fail'))
      );

      await expect(getCityByIP('8.8.8.8')).resolves.toBe('Ashburn, Virginia, United States');
      expect(mockLogger.error).toHaveBeenCalledWith(
        'IP lookup Redis read error',
        expect.objectContaining({ module: 'ipLookup', operation: 'getCityByIP' })
      );
    });

    it('не ломается при ошибке записи кэша', async () => {
      mockRedis.setex.mockRejectedValueOnce(new Error('redis write fail'));
      fetchMock.mockImplementation((url: string) =>
        url.startsWith(IP_API_URL)
          ? ok({ status: 'success', city: 'Москва', regionName: 'Москва', country: 'Russia' })
          : Promise.reject(new Error('unused'))
      );

      await expect(getCityByIP('8.8.8.8')).resolves.toBe('Москва, Москва');
      expect(mockRedis.setex).toHaveBeenCalledWith('geo:8.8.8.8', 86400, 'Москва, Москва');
      expect(mockLogger.error).toHaveBeenCalledWith(
        'IP lookup Redis cache write error',
        expect.objectContaining({ module: 'ipLookup', operation: 'getCityByIP' })
      );
    });
  });

  describe('основной провайдер ipwho', () => {
    it('объединяет параллельные запросы', async () => {
      fetchMock.mockImplementation(() => ok({ success: true, city: 'Москва' }));
      expect(await Promise.all([getCityByIP('8.8.8.8'), getCityByIP('::ffff:8.8.8.8')]))
        .toEqual(['Москва', 'Москва']);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('ограничивает время даже при зависшем Redis', async () => {
      jest.useFakeTimers();
      try {
        mockRedis.get.mockReturnValueOnce(new Promise(() => {}));
        const result = getCityByIP('8.8.8.8');
        jest.advanceTimersByTime(3000);
        await expect(result).resolves.toBeNull();
        expect(mockLogger.warn).toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });
    it('happy path: Россия → «Город, Регион»', async () => {
      fetchMock.mockImplementation((url: string) =>
        ok({ success: true, city: 'Балашиха', region: 'Moscow Oblast', country: 'Russia' })
      );

      await expect(getCityByIP('8.8.8.8')).resolves.toBe('Балашиха, Moscow Oblast');

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(mockLogger.info).toHaveBeenCalledWith(
        'IP lookup resolved',
        expect.objectContaining({ provider: 'ipwho', module: 'ipLookup', operation: 'getCityByIP' })
      );
    });

    it('не-Россия → «Город, Регион, Страна»', async () => {
      fetchMock.mockImplementation((url: string) =>
        ok({ status: 'success', city: 'Ashburn', regionName: 'Virginia', country: 'United States' })
      );

      await expect(getCityByIP('8.8.8.8')).resolves.toBe('Ashburn, Virginia, United States');
    });

    it('не-Россия без региона → «Город, Страна»', async () => {
      fetchMock.mockImplementation((url: string) =>
        ok({ status: 'success', city: 'Ashburn', regionName: '', country: 'United States' })
      );

      await expect(getCityByIP('8.8.8.8')).resolves.toBe('Ashburn, United States');
    });

    it('BUG-001: не-Россия без страны → только «Город, Регион», без null в строке', async () => {
      fetchMock.mockImplementation((url: string) =>
        ok({ status: 'success', city: 'Ashburn', regionName: 'Virginia', country: '' })
      );

      await expect(getCityByIP('8.8.8.8')).resolves.toBe('Ashburn, Virginia');
    });

    it('нет города → переход к фолбэку', async () => {
      fetchMock.mockImplementation((url: string) =>
        url.startsWith(IPWHO_URL)
          ? ok({ success: false })
          : ok({ status: 'success', city: 'Ashburn', regionName: 'Virginia', country: 'United States' })
      );

      await expect(getCityByIP('8.8.8.8')).resolves.toBe('Ashburn, Virginia, United States');

      expect(fetchMock.mock.calls.map(([url]) => url.split('?')[0])).toEqual([IPWHO_URL, IP_API_URL]);
      expect(mockLogger.warn).toHaveBeenCalledWith(
        'IP lookup provider returned no city',
        expect.objectContaining({ provider: 'ipwho' })
      );
    });
  });

  describe('фолбэк ip-api', () => {
    it('таймаут основного → успешный фолбэк', async () => {
      fetchMock.mockImplementation((url: string) => {
        if (url.startsWith(IPWHO_URL)) {
          return Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
        }
        return ok({ status: 'success', city: 'Ashburn', regionName: 'Virginia', country: 'United States' });
      });

      await expect(getCityByIP('8.8.8.8')).resolves.toBe('Ashburn, Virginia, United States');

      expect(fetchMock.mock.calls.filter(([u]: string[]) => u.startsWith(IP_API_URL))).toHaveLength(1);
      expect(fetchMock.mock.calls.filter(([u]: string[]) => u.startsWith(IPWHO_URL))).toHaveLength(1);
      expect(mockLogger.warn).toHaveBeenCalledWith(
        'IP lookup provider fetch failed',
        expect.objectContaining({ provider: 'ipwho' })
      );
    });

    it('HTTP 429 у основного → сразу фолбэк', async () => {
      fetchMock.mockImplementation((url: string) =>
        url.startsWith(IPWHO_URL)
          ? httpError(429)
          : ok({ status: 'success', city: 'Москва', regionName: 'Москва', country: 'Russia' })
      );

      await expect(getCityByIP('8.8.8.8')).resolves.toBe('Москва, Москва');

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(mockLogger.warn).toHaveBeenCalledWith(
        'IP lookup provider HTTP error',
        expect.objectContaining({ provider: 'ipwho', status: 429 })
      );
    });

    it('ограничивает запрос к одному провайдеру', async () => {
      const timeoutSpy = jest.spyOn(AbortSignal, 'timeout');
      fetchMock.mockImplementation(() =>
        ok({ success: true, city: 'Москва', region: 'Москва', country: 'Russia' })
      );

      await getCityByIP('8.8.8.8');

      expect(timeoutSpy).toHaveBeenCalledWith(1500);
      timeoutSpy.mockRestore();
    });
  });

  describe('Direct-IP dispatcher (ЧТЗ_Фикс_Геолокация_DNS_контейнера_2026-11-10)', () => {
    it('передаёт dispatcher в fetch, когда Direct-IP включён (env)', async () => {
      const dispatcher = { dispatch: jest.fn() };
      mockGetGeoDispatcher.mockReturnValue(dispatcher);
      fetchMock.mockImplementation(() =>
        ok({ status: 'success', city: 'Москва', regionName: 'Москва', country: 'Russia' })
      );

      await expect(getCityByIP('8.8.8.8')).resolves.toBe('Москва, Москва');

      expect(fetchMock.mock.calls[0][1]).toMatchObject({ dispatcher });
    });

    it('без Direct-IP fetch идёт без dispatcher (прежнее поведение)', async () => {
      mockGetGeoDispatcher.mockReturnValue(undefined);
      fetchMock.mockImplementation(() =>
        ok({ status: 'success', city: 'Москва', regionName: 'Москва', country: 'Russia' })
      );

      await expect(getCityByIP('8.8.8.8')).resolves.toBe('Москва, Москва');

      expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.anything());
      expect(fetchMock.mock.calls[0][1]).not.toHaveProperty('dispatcher');
    });

    it('DNS-деградация: домен недоступен, но Direct-IP dispatcher подставлен — запрос идёт тем же URL', async () => {
      const dispatcher = { dispatch: jest.fn() };
      mockGetGeoDispatcher.mockReturnValue(dispatcher);
      fetchMock.mockImplementation((url: string) =>
        url.startsWith(IP_API_URL)
          ? ok({ status: 'success', city: 'Балашиха', regionName: 'Moscow Oblast', country: 'Russia' })
          : Promise.reject(new Error('unused'))
      );

      await expect(getCityByIP('8.8.8.8')).resolves.toBe('Балашиха, Moscow Oblast');

      expect(fetchMock.mock.calls[1][0]).toContain('http://ip-api.com/json/8.8.8.8');
      expect(fetchMock.mock.calls[1][1].dispatcher).toBe(dispatcher);
      expect(mockGetGeoDispatcher).toHaveBeenCalled();
    });
  });

  describe('полный отказ провайдеров', () => {
    it('оба провайдера падают → null + итоговый error-лог', async () => {
      fetchMock.mockRejectedValue(new Error('network down'));

      await expect(getCityByIP('8.8.8.8')).resolves.toBeNull();

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(mockLogger.error).toHaveBeenCalledWith(
        'IP lookup failed after all providers',
        expect.objectContaining({
          module: 'ipLookup',
          operation: 'getCityByIP',
          providers: ['ipwho', 'ip-api'],
        })
      );
    });

    it('обе проверки success отрицательные → null без записи кэша', async () => {
      fetchMock.mockImplementation((url: string) =>
        url.startsWith(IP_API_URL) ? ok({ status: 'failed' }) : ok({ success: false })
      );

      await expect(getCityByIP('8.8.8.8')).resolves.toBeNull();
      expect(mockRedis.setex).not.toHaveBeenCalled();
    });

    it('приостанавливает запросы после трёх отказов и возобновляет через минуту', async () => {
      const clock = jest.spyOn(Date, 'now').mockReturnValue(100000);
      try {
        fetchMock.mockRejectedValue(new Error('offline'));
        for (let i = 0; i < 4; i++) await getCityByIP('8.8.8.8');
        expect(fetchMock).toHaveBeenCalledTimes(6);
        clock.mockReturnValue(160001);
        await getCityByIP('8.8.8.8');
        expect(fetchMock).toHaveBeenCalledTimes(8);
      } finally {
        clock.mockRestore();
      }
    });
  });
});
