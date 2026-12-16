const CDN = "https://pbs.twimg.com";
const MAX_BYTES = 8 * 1024 * 1024;
const RASTER = /^image\/(?:png|jpeg|gif|webp|avif)$/;

export function customImageOrigin(setting) {
  const value = typeof setting === "string" ? setting.trim() : "";
  if (!/^https:\/\/[^/?#\\*@]+\/?$/i.test(value) || !URL.canParse(value)) return null;
  return new URL(value).origin;
}

export function presentationImageUrl(source, customOrigin) {
  if (!URL.canParse(source)) return null;
  const url = new URL(source);
  return (url.origin === CDN || url.origin === customImageOrigin(customOrigin)) && !url.username && !url.password ? url.href : null;
}

export async function fetchPresentationImage(source, viewFetch, customOrigin) {
  const url = presentationImageUrl(source, customOrigin);
  if (!url) throw new Error("图片域名未获授权");
  const response = await viewFetch(url, { redirect: "error", credentials: "omit" });
  if (!response.ok || !URL.canParse(response.url) || new URL(response.url).origin !== new URL(url).origin) throw new Error("外链图片请求失败");
  const headers = Object.fromEntries(Object.entries(response.headers).map(([name, value]) => [name.toLowerCase(), value]));
  const type = headers["content-type"]?.split(";")[0].trim().toLowerCase();
  if (!RASTER.test(type) || Number(headers["content-length"]) > MAX_BYTES) throw new Error("图片格式或大小不受支持");
  const bytes = await response.arrayBuffer();
  if (!bytes.byteLength || bytes.byteLength > MAX_BYTES) throw new Error("图片大小不受支持");
  return new Blob([bytes], { type });
}
