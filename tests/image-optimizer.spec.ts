import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { matchRemotePattern } from "next/dist/shared/lib/match-remote-pattern";
import nextConfig from "../next.config";
import { standaloneBuildPresent, startStandalone, type StandaloneServer } from "./support/standalone-server";

// What the image optimizer (/_next/image) will do for a visitor. It fetches and transforms images on this server, so what it accepts is pinned to the exact shapes the site uses,
// redirects are not followed, and its on-disk cache is capped (unset, it may grow to half of the free disk). No request in this file reaches the remote image host.
const images = nextConfig.images!;
const patterns = images.remotePatterns!;
const allowed = (url: string) => patterns.some((p) => matchRemotePattern(p as Parameters<typeof matchRemotePattern>[0], new URL(url)));

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(path.join(dir, e.name)) : /\.(ts|tsx|json)$/.test(e.name) ? [path.join(dir, e.name)] : []));
}

test.describe("image optimizer configuration", () => {
  test("every remote image in the source matches an allowed pattern (a new image with another query or path fails here, not in production)", () => {
    const urls = sources(path.resolve(__dirname, "..", "src")).flatMap((f) => [...fs.readFileSync(f, "utf8").matchAll(/https:\/\/images\.unsplash\.com\/[^"'`\s)]+/g)].map((m) => m[0]));
    expect(urls.length, "the scan found the images").toBeGreaterThan(50);
    expect([...new Set(urls)].filter((u) => !allowed(u))).toEqual([]);
  });

  test("anything else is outside the patterns: another query, no query, another path, another host, plain http", () => {
    const good = "https://images.unsplash.com/photo-1700811476524-ebfc7ddff253?q=80&w=1600&auto=format&fit=crop";
    expect(allowed(good)).toBe(true);
    for (const bad of [
      good.replace("w=1600", "w=9000"),
      good + "&blur=2000",
      good.split("?")[0],
      "https://images.unsplash.com/premium_photo-1?q=80&w=1600&auto=format&fit=crop",
      "https://images.unsplash.com/photo-1/extra?q=80&w=1600&auto=format&fit=crop",
      "https://images.unsplash.com.example.invalid/photo-1?q=80&w=1600&auto=format&fit=crop",
      good.replace("https:", "http:"),
    ]) expect(allowed(bad), bad).toBe(false);
  });

  test("redirects are not followed, the disk cache is capped, local network addresses stay refused, and only two qualities exist", () => {
    expect(images.maximumRedirects).toBe(0);
    expect(images.maximumDiskCacheSize).toBeGreaterThan(0);
    expect(images.maximumDiskCacheSize).toBeLessThanOrEqual(500_000_000);
    expect((images as { dangerouslyAllowLocalIP?: boolean }).dangerouslyAllowLocalIP ?? false).toBe(false);
    expect(images.qualities).toEqual([55, 75]);
  });
});

test.describe("image optimizer on a real server", () => {
  test.skip(!standaloneBuildPresent(), "needs a standalone build (NEXT_OUTPUT=standalone npm run build)");
  test.setTimeout(120_000);
  let server: StandaloneServer;
  test.beforeAll(async () => {
    server = await startStandalone({ label: "image optimizer", port: 3283, withStaticAssets: true, env: {} });
  });
  test.afterAll(async () => {
    await server?.stop();
  });

  test("a local image is optimised; remote requests outside the patterns, odd widths and qualities, and private addresses are refused with 400", async () => {
    const get = (url: string, w = 640, q = 75) => fetch(`${server.origin}/_next/image?url=${encodeURIComponent(url)}&w=${w}&q=${q}`);
    const local = await get("/brand-mark.png");
    expect(local.status).toBe(200);
    expect(local.headers.get("content-type")).toMatch(/^image\//);
    const base = "https://images.unsplash.com/photo-1700811476524-ebfc7ddff253";
    for (const url of [`${base}?q=80&w=9999&auto=format&fit=crop`, base, "https://example.invalid/photo-1?q=80&w=1600&auto=format&fit=crop", "http://127.0.0.1:3999/x.png", "http://169.254.169.254/latest/meta-data/", "//example.invalid/x.png"]) {
      expect((await get(url)).status, url).toBe(400);
    }
    expect((await get("/brand-mark.png", 641)).status, "a width outside the list").toBe(400);
    expect((await get("/brand-mark.png", 640, 100)).status, "a quality outside the list").toBe(400);
  });
});
