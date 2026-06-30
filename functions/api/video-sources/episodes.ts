import { apiError, json, noStoreHeaders, readSearchParam } from "../../_lib/http";
import { loadVideoEpisodes } from "../../_lib/videoSources";

export const onRequestGet: PagesFunction = async ({ request }) => {
  const sourceId = readSearchParam(request, "sourceId");
  const detailUrl = readSearchParam(request, "detailUrl");

  if (!sourceId || !detailUrl) {
    return apiError("Video source and detail URL are required.", 400);
  }

  try {
    return json({ data: await loadVideoEpisodes(sourceId, detailUrl) }, { headers: noStoreHeaders() });
  } catch {
    return apiError("Video episodes failed to load. Please try again later.", 502);
  }
};
