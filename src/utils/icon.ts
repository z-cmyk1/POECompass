export function getPoedbIconUrl(url?: string): string | undefined {
  if (!url) return undefined;
  if (url.startsWith('/api/icon-proxy')) return url;
  return `/api/icon-proxy?url=${encodeURIComponent(url)}`;
}

