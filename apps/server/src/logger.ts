/** Minimal structured logger (JSON lines in production, readable in dev). */
type Level = 'info' | 'warn' | 'error';

const isProd = process.env.NODE_ENV === 'production';

function write(level: Level, msg: string, fields?: Record<string, unknown>): void {
  if (isProd) {
    const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...fields });
    if (level === 'error') process.stderr.write(`${line}\n`);
    else process.stdout.write(`${line}\n`);
    return;
  }
  const extra = fields ? ` ${JSON.stringify(fields)}` : '';
  const out = `[${level}] ${msg}${extra}\n`;
  if (level === 'error') process.stderr.write(out);
  else process.stdout.write(out);
}

export const log = {
  info: (msg: string, fields?: Record<string, unknown>) => write('info', msg, fields),
  warn: (msg: string, fields?: Record<string, unknown>) => write('warn', msg, fields),
  error: (msg: string, fields?: Record<string, unknown>) => write('error', msg, fields),
};
