// Prisma wraps PostgreSQL errors from raw queries in P2010.
export function databaseError(cause: unknown) {
  const err = cause as { code?: string; meta?: { code?: string } } | null;
  const code = err?.meta?.code || err?.code || 'unknown';
  return { code, missingSchema: ['P2021', 'P2022', '42P01', '42703'].includes(code) };
}
