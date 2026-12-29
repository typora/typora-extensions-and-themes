const ENDPOINTS = Object.freeze({
  international: "https://api.superbed.cc/api/v1/upload/",
  china: "https://api.superbed.cn/api/v1/upload/",
});

const EXTENSIONS = Object.freeze({
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/bmp": "bmp",
  "image/x-ms-bmp": "bmp",
  "image/tiff": "tiff",
  "image/svg+xml": "svg",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
  "image/heic": "heic",
  "image/heif": "heif",
});

const REQUEST_TIMEOUT_MS = 90_000;
const UPLOAD_BUDGET_MS = 540_000;

function selectedRegion() {
  const region = typora.settings.get("region");
  if (region !== "international" && region !== "china") {
    throw new Error("Select a Superbed upload endpoint in the extension settings.");
  }
  return region;
}

function keyName(region) {
  return "apiKey:" + region;
}

function validateKey(value) {
  if (typeof value !== "string" || !value.trim() || /[\r\n]/.test(value)) {
    throw new Error("Enter a valid Superbed API key in the extension settings.");
  }
  return value.trim();
}

function prepareImage(image) {
  const type = typeof image?.type === "string" ? image.type.toLowerCase() : "";
  if (!Object.hasOwn(EXTENSIONS, type)) {
    throw new Error("This image format is not supported by Superbed.");
  }
  if (!(image.bytes instanceof Uint8Array) || image.bytes.byteLength === 0) {
    throw new Error("The selected image has no data.");
  }

  // Use the provided filename, never the local path. Normalize the extension
  // to the MIME type so files cannot be sent to a non-image import handler.
  let name = typeof image.name === "string" ? image.name.split(/[\\/]/).pop() : "";
  name = name.replace(/[\x00-\x1f\x7f"\\]/g, "_");
  name = name.replace(/\.[^.]*$/, "").trim().slice(0, 120);
  return { name: (name || "image") + "." + EXTENSIONS[type], type, bytes: image.bytes };
}

async function multipart(image) {
  const boundary = "superbed-" + crypto.randomUUID();
  const body = new Uint8Array(await new Blob([
    "--" + boundary + "\r\n",
    'Content-Disposition: form-data; name="files"; filename="' + image.name + '"\r\n',
    "Content-Type: " + image.type + "\r\n\r\n",
    image.bytes,
    "\r\n--" + boundary + "--\r\n",
  ]).arrayBuffer());
  return { body, contentType: "multipart/form-data; boundary=" + boundary };
}

function statusError(status) {
  if (status === 401) return "Superbed rejected the API key. Check the selected endpoint and saved key.";
  if (status === 403) return "Superbed denied the upload. Check your API plan, quota and account permissions.";
  if (status === 413) return "The image exceeds the server's upload size limit.";
  if (status === 429) return "Superbed upload rate limit reached. Wait before trying again.";
  if (status >= 500) return "Superbed is temporarily unavailable.";
  return "Superbed rejected the upload (HTTP " + status + ").";
}

function resultUrl(result) {
  if (result?.success !== true || result.total !== 1 || result.succeed !== 1 ||
      result.failed !== 0 || result.upload_type !== "direct" ||
      !Array.isArray(result.files) || result.files.length !== 1) {
    throw new Error("Superbed did not confirm a successful image upload.");
  }
  const value = result.files[0]?.url;
  if (typeof value !== "string" || /[\s\x00-\x1f\x7f]/.test(value)) {
    throw new Error("Superbed returned an invalid image link.");
  }
  let link;
  try { link = new URL(value); }
  catch { throw new Error("Superbed returned an invalid image link."); }
  if (link.protocol !== "https:" || link.username || link.password || !link.hostname) {
    throw new Error("Superbed returned a non-HTTPS or credential-bearing image link.");
  }
  // Custom CDN domains are supported. The extension does not fetch the URL.
  return value;
}

async function uploadOne(image, endpoint, key, timeoutMs) {
  const { body, contentType } = await multipart(image);
  let response;
  try {
    response = await typora.net.fetch(endpoint, {
      method: "POST",
      headers: { "X-API-Key": key, "Content-Type": contentType },
      body,
      timeoutMs,
      redirect: "error",
    });
  } catch {
    // Do not log the underlying error, which could contain a URL or credential.
    throw new Error("Could not reach Superbed. The upload may have completed; check your account before retrying.");
  }
  if (response.url && response.url !== endpoint) {
    throw new Error("Superbed redirected the upload unexpectedly. Check your account before retrying.");
  }
  if (!response.ok) throw new Error(statusError(response.status));

  let result;
  try { result = await response.json(); }
  catch { throw new Error("Superbed returned an unexpected response. Check your account before retrying."); }
  return resultUrl(result);
}

async function uploadImages(images) {
  if (!Array.isArray(images)) throw new Error("Invalid image selection.");
  if (images.length === 0) return [];
  // Validate every input before creating anything remotely.
  const prepared = images.map(prepareImage);
  const region = selectedRegion();
  const endpoint = ENDPOINTS[region];
  const key = validateKey(await typora.secrets.get(keyName(region)));
  const started = Date.now();
  const urls = [];
  for (const image of prepared) {
    const remaining = UPLOAD_BUDGET_MS - (Date.now() - started);
    if (remaining <= 0) {
      throw new Error("Upload time limit reached. " + urls.length + " image(s) may already be in your Superbed account.");
    }
    try {
      urls.push(await uploadOne(image, endpoint, key, Math.min(REQUEST_TIMEOUT_MS, remaining)));
    } catch (error) {
      // Returning a partial array would shift image links in the document.
      // Never auto-retry a POST because its outcome may be uncertain.
      if (urls.length === 0) throw error;
      throw new Error("Stopped after " + urls.length + " successful image(s). " + error.message);
    }
  }
  return urls;
}

export function activate(ctx) {
  ctx.subscriptions.push(
    typora.commands.register("saveApiKey", async ({ apiKey }) => {
      const region = selectedRegion();
      await typora.secrets.set(keyName(region), validateKey(apiKey));
    }),
    typora.commands.register("forgetApiKeys", async () => {
      await typora.secrets.delete(keyName("international"));
      await typora.secrets.delete(keyName("china"));
      await typora.ui.toast("Saved Superbed API keys removed from this computer.");
    }),
    typora.images.registerUploader("superbed", uploadImages),
  );
}
