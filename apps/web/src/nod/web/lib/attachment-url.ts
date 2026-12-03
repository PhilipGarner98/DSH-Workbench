/* Modified for DSH Workbench to integrate the DeepSeek Harness host. */
export function ownedArtifactUrl(url: string) {
  if (/^\/api\/nod\/attachment\?ref=[^#&]+$/.test(url)) return true;
  return /^\/api\/artifacts\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
    url,
  );
}

export function localPreviewUrl(url: string) {
  return url.startsWith('blob:');
}
