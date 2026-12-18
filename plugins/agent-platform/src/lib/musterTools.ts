export function isToolNotFound(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    /tool not found|unknown tool|no tool/i.test(message) ||
    (error instanceof Error && error.name === 'NotFoundError') ||
    (error as { status?: number })?.status === 404
  );
}

export function credentialPagePurpose(href: string): 'credential' | undefined {
  try {
    return /^\/credentials\/[0-9a-f]{48}$/.test(new URL(href).pathname)
      ? 'credential'
      : undefined;
  } catch {
    return undefined;
  }
}
