import { apiError, readSearchParam } from "../../_lib/http";
import { proxyVideoEpisode, proxyVideoResource } from "../../_lib/videoSources";

export const onRequestGet: PagesFunction = async ({ request }) => {
  const sourceId = readSearchParam(request, "sourceId");
  const episodeUrl = readSearchParam(request, "episodeUrl");
  const sessionId = readSearchParam(request, "sessionId");
  const resourceUrl = readSearchParam(request, "resourceUrl");

  if (!sourceId || (!episodeUrl && (!sessionId || !resourceUrl))) {
    return apiError("Video source and episode or resource URL are required.", 400);
  }

  try {
    if (sessionId && resourceUrl) {
      return await proxyVideoResource(sourceId, sessionId, resourceUrl, request.headers);
    }
    return await proxyVideoEpisode(sourceId, episodeUrl, request.headers);
  } catch {
    return apiError("Video stream failed to load. Please try again later.", 502);
  }
};
