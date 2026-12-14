import { createHash } from "node:crypto";
import { mkdir, readdir, unlink } from "node:fs/promises";
import { extname, join } from "node:path";

const maxPartSize = 20 * 1024 * 1024;
const contentTypes = {
  ".glb": "model/gltf-binary",
  ".mp4": "video/mp4",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".wasm": "application/wasm",
  ".bin": "application/octet-stream",
};

// only run on the disposable copy that will be uploaded as static assets.
// include(url) may limit which files are considered at all.
export async function packMedia(root, { include = () => true } = {}) {
  const manifest = {};
  const directory = join(root, "_parts");
  await mkdir(directory);

  async function visit(folder, prefix) {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (path === directory) continue;
      const url = prefix + "/" + encodeURIComponent(entry.name);
      if (entry.isDirectory()) {
        await visit(path, url);
        continue;
      }
      if (!entry.isFile()) throw new Error("expected an ordinary file at " + path);
      if (!include(url)) continue;
      const file = Bun.file(path);
      const size = file.size;
      const type = contentTypes[extname(entry.name).toLowerCase()];
      // the asset binding can ignore range requests, even for a short preview.
      const seekable = type?.startsWith("video/") || type?.startsWith("audio/");
      if (!seekable && size <= maxPartSize) continue;
      if (!size) throw new Error("empty media asset " + url);
      if (!type) throw new Error("missing content type for large asset " + url);

      const partSize = seekable ? 4 * 1024 * 1024 : maxPartSize;
      const parts = [];
      const hash = createHash("sha256");
      for (let start = 0; start < size; start += partSize) {
        const end = Math.min(size, start + partSize);
        const bytes = new Uint8Array(await file.slice(start, end).arrayBuffer());
        if (bytes.length !== end - start) throw new Error("short read of " + url);
        hash.update(bytes);
        const name = createHash("sha256").update(bytes).digest("hex") + ".bin";
        const written = await Bun.write(join(directory, name), bytes);
        if (written !== bytes.length) throw new Error("short write for " + url);
        parts.push("/_parts/" + name);
      }
      manifest[url] = { type, size, etag: '"' + hash.digest("hex") + '"', partSize, parts };
      await unlink(path);
    }
  }

  await visit(root, "");
  return manifest;
}
