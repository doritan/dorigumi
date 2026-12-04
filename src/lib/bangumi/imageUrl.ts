const BANGUMI_IMAGE_HOST = "lain.bgm.tv";

export function bangumiImageUrl(imageUrl: string | null | undefined, size?: "card"): string {
  if (!imageUrl) return "";

  let image: URL;
  try {
    image = new URL(imageUrl, `https://${BANGUMI_IMAGE_HOST}`);
  } catch {
    return imageUrl;
  }

  if (
    (image.protocol !== "https:" && image.protocol !== "http:") ||
    image.hostname !== BANGUMI_IMAGE_HOST ||
    (!image.pathname.startsWith("/pic/") && !image.pathname.startsWith("/r/400/pic/cover/l/"))
  ) {
    return imageUrl;
  }

  const pathname = size === "card" ? image.pathname.replace(/^\/pic\/cover\/l\//, "/r/400/pic/cover/l/") : image.pathname;
  const path = `${pathname}${image.search}`;
  return `/api/bangumi-image?${new URLSearchParams({ path })}`;
}
