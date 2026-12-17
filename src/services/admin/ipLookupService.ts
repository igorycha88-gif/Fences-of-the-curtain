import { redis } from '@/lib/redis';
import logger from '@/lib/logger';
import { getGeoDispatcher } from '@/lib/geo-proxy';
import { isIP } from 'net';

const CACHE_TTL = 86400;
const REQUEST_TIMEOUT_MS = 1500;
const pending = new Map<string, Promise<string | null>>();
const failures = new Map<string, { count: number; until: number }>();

interface GeoFields {
  city: string | null;
  region: string | null;
  country: string | null;
}

interface GeoProvider {
  name: string;
  url: (ip: string) => string;
  parse: (data: Record<string, unknown>) => GeoFields | null;
}

const PROVIDERS: GeoProvider[] = [
  {
    name: 'ipwho',
    url: (ip) => `https://ipwho.is/${ip}?fields=success,city,region,country`,
    parse: (data) => {
      if (data.success !== true || !data.city) return null;
      return {
        city: data.city as string,
        region: (data.region as string) || (data.regionName as string) || null,
        country: (data.country as string) || null,
      };
    },
  },
  {
    name: 'ip-api',
    url: (ip) => `http://ip-api.com/json/${ip}?fields=status,city,regionName,country`,
    parse: (data) => {
      if (data.status !== 'success' || !data.city) return null;
      return {
        city: data.city as string,
        region: (data.regionName as string) || null,
        country: (data.country as string) || null,
      };
    },
  },
];

function normalizeIP(ip: string): string | null {
  if (!ip || ip === 'unknown') {
    return null;
  }

  // Handle IPv6-mapped IPv4 addresses (::ffff:x.x.x.x)
  if (ip.startsWith('::ffff:')) {
    ip = ip.substring(7);
  }

  // Skip localhost
  if (ip.startsWith('127.') || ip === '::1') {
    return null;
  }

  return isIP(ip) ? ip : null;
}

export function formatLocation(fields: GeoFields): string {
  const parts =
    fields.country === 'Russia'
      ? [fields.city, fields.region]
      : [fields.city, fields.region, fields.country];
  return parts.filter((part): part is string => Boolean(part)).join(', ');
}

async function fetchFromProvider(provider: GeoProvider, ip: string, deadline: number) {
  const startedAt = Date.now();
  const previous = failures.get(provider.name);
  if (startedAt >= deadline || (previous && previous.until > startedAt)) return null;
  const context = { module: 'ipLookup', operation: 'getCityByIP', provider: provider.name };
  try {
    const init: RequestInit & { dispatcher?: unknown } = {
      signal: AbortSignal.timeout(Math.min(REQUEST_TIMEOUT_MS, deadline - startedAt)),
    };
    const dispatcher = getGeoDispatcher();
    if (dispatcher) init.dispatcher = dispatcher;
    const response = await fetch(provider.url(ip), init);
    if (response.ok) {
      const fields = provider.parse(await response.json());
      failures.delete(provider.name);
      if (!fields) {
        logger.warn('IP lookup provider returned no city', context);
        return null;
      }
      logger.info('IP lookup resolved', { ...context, durationMs: Date.now() - startedAt });
      return formatLocation(fields);
    }
    logger.warn('IP lookup provider HTTP error', { ...context, status: response.status });
  } catch (error) {
    logger.warn('IP lookup provider fetch failed', { ...context, error, durationMs: Date.now() - startedAt });
  }
  const count = (failures.get(provider.name)?.count ?? 0) + 1;
  failures.set(provider.name, count >= 3 ? { count: 0, until: Date.now() + 60000 } : { count, until: 0 });
  return null;
}

export async function getCityByIP(input: string): Promise<string | null> {
  const ip = normalizeIP(input);
  if (!ip) return null;
  const existing = pending.get(ip);
  if (existing) return existing;
  let timer: ReturnType<typeof setTimeout>;
  const budget = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      logger.warn('IP lookup deadline exceeded', { operation: 'getCityByIP' });
      resolve(null);
    }, 3000);
  });
  const lookup = Promise.race([resolveCity(ip, Date.now() + 3000), budget]).finally(() => {
    clearTimeout(timer);
    pending.delete(ip);
  });
  pending.set(ip, lookup);
  return lookup;
}

async function resolveCity(ip: string, deadline: number): Promise<string | null> {
  const cacheKey = `geo:${ip}`;

  try {
    const cached = await redis.get(cacheKey);
    if (cached) {
      logger.debug('IP lookup cache hit', {
        module: 'ipLookup',
        operation: 'getCityByIP',
        ip,
        cached: true,
      });
      return cached;
    }
  } catch (error) {
    logger.error('IP lookup Redis read error', {
      module: 'ipLookup',
      operation: 'getCityByIP',
      ip,
      error,
    });
  }

  for (const provider of PROVIDERS) {
    const location = await fetchFromProvider(provider, ip, deadline);
    if (location) {
      try {
        await redis.setex(cacheKey, CACHE_TTL, location);
      } catch (error) {
        logger.error('IP lookup Redis cache write error', {
          module: 'ipLookup',
          operation: 'getCityByIP',
          ip,
          error,
        });
      }
      return location;
    }
  }

  logger.error('IP lookup failed after all providers', {
    module: 'ipLookup',
    operation: 'getCityByIP',
    ip,
    providers: PROVIDERS.map((p) => p.name),
  });

  return null;
}
