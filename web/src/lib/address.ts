/** One address for everyone: https, without www. Returns where to send the visitor, or null when they are already there. */
export function rightAddress(siteUrl: string, requested: string): string | null {
  const home = new URL(siteUrl);
  const url = new URL(requested);
  const ours = url.hostname === home.hostname || url.hostname === `www.${home.hostname}`;
  if (!ours || home.protocol !== "https:" || url.origin === home.origin) return null;
  return home.origin + url.pathname + url.search;
}
