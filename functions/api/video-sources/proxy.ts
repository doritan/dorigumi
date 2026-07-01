import { apiError, readSearchParam } from "../../_lib/http";
import { proxyVideoEpisode } from "../../_lib/videoSources";

export const onRequestGet: PagesFunction = async ({ request }) => {
  const sourceId = readSearchParam(request, "sourceId");
  const episodeUrl = readSearchParam(request, "episodeUrl");

  if (!sourceId || !episodeUrl) {
    return apiError("Video source and episode URL are required.", 400);
  }

  try {
    return await proxyVideoEpisode(sourceId, episodeUrl, request.headers);
  } catch {
    return apiError("Video stream failed to load. Please try again later.", 502);
  }
};
