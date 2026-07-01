import { describe, expect, it } from "vitest";

import {
  checkLibvioCompatibility,
  parseLibvioPublicationUrls,
  selectCompatibleOrigin,
  upsertEnvVar
} from "./refresh-libvio-origin.mjs";

describe("refresh-libvio-origin script helpers", () => {
  it("decodes available Libvio URLs from the publication page config", () => {
    const html = `
      const _K = 'lv2025';
      const _BACKUP = [
        { e: xorDecode('0,31,80,70,91,90,66,4,71,94', _K), label: 'backup 01' },
        { e: xorDecode('27,1,69,30,94,92,14,0,91,95,28,88,3,0', _K), label: 'backup 02' },
      ];
    `;

    expect(parseLibvioPublicationUrls(html)).toEqual(["https://libvio.run", "https://www.libvio.mov"]);
  });

  it("updates LIBVIO_ORIGIN in env file content without dropping other values", () => {
    expect(upsertEnvVar("NODE_ENV=production\nLIBVIO_ORIGIN=https://old.example\n", "LIBVIO_ORIGIN", "https://libvio.run")).toBe(
      "NODE_ENV=production\nLIBVIO_ORIGIN=https://libvio.run\n"
    );
    expect(upsertEnvVar("NODE_ENV=production\n", "LIBVIO_ORIGIN", "https://libvio.run")).toBe(
      "NODE_ENV=production\nLIBVIO_ORIGIN=https://libvio.run\n"
    );
  });

  it("rejects reachable candidates that do not expose the Libvio search-detail-playback shape", async () => {
    const fetchImpl = async (url) => {
      if (String(url) === "https://stopped.example/") {
        return new Response("<title>domain stopped</title>", { status: 200 });
      }
      return new Response("not found", { status: 404 });
    };

    await expect(checkLibvioCompatibility("https://stopped.example", { fetchImpl })).resolves.toBe(false);
  });

  it("selects only candidates with compatible search, detail, and playback pages", async () => {
    const fetchImpl = async (url) => {
      const value = String(url);
      if (value === "https://bad.example" || value === "https://bad.example/") {
        return new Response("<title>domain stopped</title>", { status: 200 });
      }
      if (value === "https://good.example" || value === "https://good.example/") {
        return new Response("<title>LIBVIO</title>", { status: 200 });
      }
      if (value.startsWith("https://good.example/search/")) {
        return new Response('<a class="stui-vodlist__thumb" href="/detail/1.html" title="Smoke title"></a>', { status: 200 });
      }
      if (value === "https://good.example/detail/1.html") {
        return new Response('<ul class="stui-content__playlist"><li><a href="/w/1-1-1.html">Episode 1</a></li></ul>', {
          status: 200
        });
      }
      if (value === "https://good.example/w/1-1-1.html") {
        return new Response('<script>var player_aaaa={"url":"https:\\/\\/video.example\\/1.mp4","from":"vr2"}</script>', {
          status: 200
        });
      }
      return new Response("", { status: 404 });
    };

    await expect(selectCompatibleOrigin(["https://bad.example", "https://good.example"], { fetchImpl })).resolves.toBe(
      "https://good.example"
    );
  });
});
