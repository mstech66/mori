/**
 * Server-side ImageKit file deletion helper.
 * Looks up files by name via ImageKit's REST API and deletes them by fileId.
 */

function getImageKitConfig() {
  const privateKey = process.env.IMAGEKIT_PRIVATE_KEY;
  const urlEndpoint = process.env.IMAGEKIT_URL_ENDPOINT?.replace(/\/+$/, "");
  if (!privateKey || !urlEndpoint) return null;
  const authHeader = `Basic ${Buffer.from(`${privateKey}:`).toString("base64")}`;
  return { authHeader, urlEndpoint };
}

export async function deleteImageKitUrls(
  urls: string[],
  userId?: string
): Promise<void> {
  const config = getImageKitConfig();
  if (!config || urls.length === 0) return;

  const uniqueUrls = Array.from(new Set(urls)).filter((url) => {
    if (!url || !url.startsWith(config.urlEndpoint)) return false;
    if (userId && !url.includes(`/mori/${userId}/`)) return false;
    return true;
  });

  await Promise.all(
    uniqueUrls.map(async (url) => {
      try {
        const parsed = new URL(url);
        const fileName = parsed.pathname.split("/").pop();
        if (!fileName) return;

        const searchQuery = encodeURIComponent(`name="${fileName}"`);
        const listRes = await fetch(
          `https://api.imagekit.io/v1/files?searchQuery=${searchQuery}`,
          {
            headers: { Authorization: config.authHeader },
          }
        );

        if (!listRes.ok) return;
        const files = (await listRes.json()) as Array<{
          fileId?: string;
          url?: string;
          filePath?: string;
        }>;

        const match = files.find(
          (f) => f.url === url || (f.filePath && parsed.pathname.endsWith(f.filePath))
        );
        if (!match?.fileId) return;

        await fetch(`https://api.imagekit.io/v1/files/${match.fileId}`, {
          method: "DELETE",
          headers: { Authorization: config.authHeader },
        });
      } catch (err) {
        console.warn("[Mori] Failed to delete ImageKit file:", err);
      }
    })
  );
}
