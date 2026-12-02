const TEAMS_HOSTS = [
  "teams.microsoft.com",
  "teams.microsoft.us",
  "teams.live.com",
  "teams.cloud.microsoft",
] as const;

function hostMatches(hostname: string, allowed: string) {
  return hostname === allowed || hostname.endsWith(`.${allowed}`);
}

/**
 * The join URL comes from the database (Graph or the mock provider), but it is still validated
 * before it is released in a redirect. This prevents a tampered/compromised row from turning the
 * gateway into an open redirect, and keeps the mock flow working only on the app's own origin.
 */
export function isSafeJoinUrl(raw: string, appUrl: string): boolean {
  let url: URL;
  let app: URL;
  try {
    url = new URL(raw);
    app = new URL(appUrl);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  // Plain HTTP is only acceptable for the local mock provider running on the app origin.
  if (url.protocol === "http:" && !app.protocol.startsWith("http:")) return false;
  if (url.origin === app.origin) return true;
  if (url.protocol !== "https:") return false;
  return TEAMS_HOSTS.some((host) => hostMatches(url.hostname.toLowerCase(), host));
}
