const BANGUMI_IMAGE_HOST = "lain.bgm.tv";

export function bangumiImageUrl(imageUrl: string | null | undefined): string {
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
    !image.pathname.startsWith("/pic/")
  ) {
    return imageUrl;
  }

  const path = `${image.pathname}${image.search}`;
  return `/api/bangumi-image?${new URLSearchParams({ path })}`;
}
