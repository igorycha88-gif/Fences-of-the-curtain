jest.mock('ioredis', () => ({
  Redis: jest.fn().mockImplementation(() => new (require('events').EventEmitter)()),
}));
jest.mock('@/lib/logger', () => ({
  __esModule: true, default: { error: jest.fn(), info: jest.fn() },
}));

it('uses ACL credentials and records connection failures without logging config', () => {
  const original = process.env;
  process.env = { ...original, REDIS_USERNAME: 'example-user', REDIS_PASSWORD: 'example-secret' };
  try {
    const { redis } = require('@/lib/redis');
    const logger = require('@/lib/logger').default;
    expect(require('ioredis').Redis).toHaveBeenCalledWith(
      expect.any(Number), expect.any(String),
      expect.objectContaining({ username: 'example-user', password: 'example-secret' })
    );
    redis.emit('ready');
    redis.emit('error', new Error('ECONNREFUSED'));
    expect(logger.info).toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('example-secret');
  } finally {
    process.env = original;
  }
});
