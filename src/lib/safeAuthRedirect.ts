// Accept only a local, same-origin navigation after authentication.
export function safeAuthRedirect(value: string | null, origin: string): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(value)) return null;
  try {
    const target = new URL(value, origin);
    if (target.origin !== origin || target.username || target.password) return null;
    // Return the checked absolute URL, rather than a path that could be parsed a second time.
    return target.href;
  } catch {
    return null;
  }
}
