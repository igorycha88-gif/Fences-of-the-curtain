import logger from '@/lib/logger';

it('preserves diagnostic details but removes nested credentials and personal data', () => {
  const output = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const error = Object.assign(new Error('redis://:private@localhost'), {
      code: 'ETIME', cause: new Error('token=private'),
    });
    const data: Record<string, unknown> = { error, headers: { authorization: 'private' }, ip: 'private' };
    data.self = data;
    logger.withContext({ password: 'private' }).error('failed', data);
    const line = output.mock.calls[0][0];
    expect(line).toContain('ETIME');
    expect(line).toContain('cause');
    expect(line).toContain('[circular]');
    expect(line).not.toContain('private');
  } finally {
    output.mockRestore();
  }
});
