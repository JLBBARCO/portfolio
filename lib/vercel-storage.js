import { put } from "@vercel/blob";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function safeName(value) {
  return String(value || "image")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "image";
}

export async function storeRemoteImage(url, pathname) {
  if (!process.env.BLOB_READ_WRITE_TOKEN || !url) return "";

  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "portfolio-image-snapshot" },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return "";

    const contentType = (response.headers.get("content-type") || "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (!contentType.startsWith("image/")) return "";

    const declaredSize = Number(response.headers.get("content-length"));
    if (Number.isFinite(declaredSize) && declaredSize > MAX_IMAGE_BYTES) return "";
    const body = Buffer.from(await response.arrayBuffer());
    if (!body.length || body.length > MAX_IMAGE_BYTES) return "";

    const result = await put(safeName(pathname), body, {
      access: "public",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType,
      cacheControlMaxAge: 604800,
    });
    return result.url;
  } catch (error) {
    console.warn(`[vercel-storage] Nao foi possivel salvar ${pathname}: ${error.message}`);
    return "";
  }
}
