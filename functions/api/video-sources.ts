import { apiError, json, noStoreHeaders, readSearchParam } from "../_lib/http";
import { searchVideoSources } from "../_lib/videoSources";

export const onRequestGet: PagesFunction = async ({ request }) => {
  const title = readSearchParam(request, "title");
  const originalTitle = readSearchParam(request, "originalTitle");
  const keyword = title || originalTitle;

  if (!keyword) {
    return apiError("Video source keyword is required.", 400);
  }

  try {
    return json({ data: await searchVideoSources(keyword) }, { headers: noStoreHeaders() });
  } catch {
    return apiError("Video source search failed. Please try again later.", 502);
  }
};
