type Level = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

function configuredLevel(): Level {
  const value = (process.env.LOG_LEVEL || 'info').toLowerCase();
  return value === 'debug' || value === 'warn' || value === 'error' ? value : 'info';
}

function formatMeta(meta: unknown): string {
  if (meta === undefined) return '';
  if (meta instanceof Error) return meta.stack || `${meta.name}: ${meta.message}`;
  if (typeof meta === 'string') return meta;
  try {
    return JSON.stringify(meta);
  } catch {
    return String(meta);
  }
}

function write(level: Level, message: string, meta?: unknown) {
  if (LEVEL_ORDER[level] < LEVEL_ORDER[configuredLevel()]) return;
  const line = `[${new Date().toISOString()}] [${level.toUpperCase()}] ${message}${meta === undefined ? '' : ` ${formatMeta(meta)}`}`;
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export const logger = {
  debug: (message: string, meta?: unknown) => write('debug', message, meta),
  info: (message: string, meta?: unknown) => write('info', message, meta),
  warn: (message: string, meta?: unknown) => write('warn', message, meta),
  error: (message: string, error?: unknown) => write('error', message, error),
};
