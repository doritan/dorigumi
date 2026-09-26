import { apiError, json, noStoreHeaders, readSearchParam } from "../../_lib/http";
import { resolveVideoEpisodeForPlayback } from "../../_lib/videoSources";

export const onRequestGet: PagesFunction = async ({ request }) => {
  const sourceId = readSearchParam(request, "sourceId");
  const episodeUrl = readSearchParam(request, "episodeUrl");

  if (!sourceId || !episodeUrl) {
    return apiError("Video source and episode URL are required.", 400);
  }

  try {
    return json({ data: await resolveVideoEpisodeForPlayback(sourceId, episodeUrl) }, { headers: noStoreHeaders() });
  } catch {
    return apiError("Video playback URL failed to resolve. Please try again later.", 502);
  }
};
