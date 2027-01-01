/**
 * Avatar initials: first letter of the first name + first letter of the
 * last name ("Test Profile" -> "TP", not "TE"). Single-word names use
 * one letter; blank names return '' so callers can show an icon.
 */
export function initialsFor(name?: string | null): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  const first = parts[0][0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '';
  return (first + last).toUpperCase();
}
