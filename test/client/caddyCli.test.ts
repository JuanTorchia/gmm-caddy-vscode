import * as path from 'path';
import { adaptArgs, parseAdaptOutput, parseHash, runCaddy } from '../../client/src/caddyCli';

describe('caddy CLI helpers', () => {
  it('builds adapt arguments', () => {
    expect(adaptArgs('/etc/caddy/Caddyfile', true)).toEqual(['adapt', '--config', '/etc/caddy/Caddyfile', '--adapter', 'caddyfile', '--pretty', '--validate']);
    expect(adaptArgs('/etc/caddy/Caddyfile', false)).not.toContain('--validate');
  });

  it('reads errors and warnings from caddy adapt logs', () => {
    const file = path.join('/w', 'Caddyfile');
    const stderr = [
      '{"level":"info","ts":1,"msg":"using adjacent Caddyfile"}',
      '{"level":"warn","ts":1,"logger":"caddyfile","msg":"Caddyfile input is not formatted","file":"/w/Caddyfile","line":2}',
      '{"level":"error","ts":1,"msg":"/w/Caddyfile:7: unrecognized directive: email"}',
      'Error: adapting config using caddyfile: parsing caddyfile tokens for \'tls\': wrong argument count',
    ].join('\n');
    expect(parseAdaptOutput(stderr, file)).toEqual([
      { message: 'Caddyfile input is not formatted', severity: 'warning', line: 1 },
      { message: '/w/Caddyfile:7: unrecognized directive: email', severity: 'error', line: 6 },
      { message: "Error: adapting config using caddyfile: parsing caddyfile tokens for 'tls': wrong argument count", severity: 'error' },
    ]);
  });

  it('reads the hash printed by caddy hash-password', () => {
    expect(parseHash('$2a$14$Zkx19XLiW6VYouLHR5NmfOFU0z2GTNmpkT/5qqR7hx4IjWJPDhjvG\n')).toMatch(/^\$2a\$14\$/);
    expect(parseHash('Enter password:\n')).toBeUndefined();
  });

  it('reports a missing executable instead of throwing', async () => {
    const result = await runCaddy('caddy-binary-that-does-not-exist', ['version'], process.cwd());
    expect(result.ok).toBe(false);
    expect(result.stderr.length).toBeGreaterThan(0);
  });
});
