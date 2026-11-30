export function clerkErrorCode(error: unknown): string {
  const e = error as { code?: unknown; errors?: { code?: unknown }[] } | null;
  const code = e?.errors?.[0]?.code ?? e?.code;
  return typeof code === 'string' && /^[a-z0-9_]{1,80}$/i.test(code) ? code : 'unknown_error';
}
export function recoveryMessage(error: unknown): string {
  const code = clerkErrorCode(error);
  if (code === 'form_code_incorrect') return 'That code is incorrect. Use the newest code and try again.';
  if (code.includes('expired')) return 'That code has expired. Request a new code.';
  if (code.includes('rate') || code.includes('too_many')) return 'Too many attempts. Please wait before trying again.';
  if (code.includes('password_pwned')) return 'Choose a different password. This one has appeared in a data breach.';
  const e = error as { message?: unknown; longMessage?: unknown; errors?: { longMessage?: unknown; message?: unknown }[] } | null;
  const message = e?.errors?.[0]?.longMessage ?? e?.longMessage ?? e?.errors?.[0]?.message ?? e?.message;
  return typeof message === 'string' ? message : 'The request could not finish. Check your connection and try again.';
}
