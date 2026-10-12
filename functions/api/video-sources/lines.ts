import { apiError, json, noStoreHeaders, readSearchParam } from "../../_lib/http";
import { loadVideoEpisodeLines } from "../../_lib/videoSources";

export const onRequestGet: PagesFunction = async ({ request }) => {
  const sourceId = readSearchParam(request, "sourceId");
  const episodeUrl = readSearchParam(request, "episodeUrl");
  if (!sourceId || !episodeUrl) return apiError("Video source and episode URL are required.", 400);
  try {
    return json({ data: await loadVideoEpisodeLines(sourceId, episodeUrl) }, { headers: noStoreHeaders() });
  } catch {
    return apiError("Video episode lines failed to load. Please try again later.", 502);
  }
};
