# Superbed Image Uploader

Upload images from Typora to [Superbed](https://superbed.cc), then use their HTTPS links in your Markdown. No companion uploader, separate runtime, or AI service is needed.

## Setup

1. Create or sign in to your own Superbed account. The Superbed API requires a Lite or higher plan; this extension is free but hosting is governed by your account's plan.
2. In Superbed, copy your API key. In Typora 2.0, open **Settings → Extensions → Superbed Image Uploader → Options**.
3. Enter a fresh API key for `api.superbed.cc` and save. Earlier region-specific keys are not read or reused.
4. In **Settings → Image → Image Uploader**, select **Superbed / 聚合图床**, then use **Test Uploader** with a non-sensitive image.
5. Use Typora's **Upload Image** or **Upload All Local Images** action. Enable automatic upload on insert only if you want that behavior.

If you change your key, enter a replacement in Options. To remove all saved keys, run **Forget Superbed API Keys** from the command palette, or uninstall the extension. Revoke the key in your Superbed account if needed.

## Privacy and permissions

This extension asks for network access to `https://api.superbed.cc` only. It sends the image bytes and filename supplied by Typora, plus your API key in the request header, to the fixed API endpoint `https://api.superbed.cc/api/v1/upload/` when you request an upload (including automatic upload if you explicitly enable Typora’s option). The URL returned by the API is kept unchanged. No document text, local file path, clipboard, analytics, AI service or other network destination is accessed. Keys are stored with Typora's secret storage, not in settings, documents or logs.

**Uploaded images can be publicly accessible by URL.** Only upload images you are authorized to share; do not upload private screenshots or documents. Image access, quotas, custom domains, storage, deletion and retention are controlled by your Superbed account. This extension does not change those settings.

Images are uploaded in sequence so the returned URLs match the selected images. If any request fails, the whole action reports an error; earlier images may already be saved in Superbed. Check the account before retrying to avoid duplicate uploads. There are no automatic retries.

[API documentation](https://www.superbed.cn/help) · [Privacy policy](https://superbed.cc/privacy) · [Contact](https://superbed.cc/contact).

## 中文说明

在 Typora 2.0 扩展设置中重新填入 api.superbed.cc 的聚合图床 API Key（Lite 及以上套餐），然后在图片上传器中选择 Superbed / 聚合图床。可测试上传，也可手动上传文档中的本地图片。

只向 https://api.superbed.cc/api/v1/upload/发送图片内容、文件名和密钥，不读取文档正文、剪贴板或本机文件路径；密钥通过 Typora 的安全存储保存，不再读取旧地区的密钥，返回的图片 URL 保持原样。上传后的外链可能公开，请勿上传敏感图片。上传失败不会返回部分链接；之前成功的图片可能已保存在图床中，请先检查账户，再重新上传。
