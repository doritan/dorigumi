import { apiError, json, noStoreHeaders, readSearchParam } from "../_lib/http";
import { searchVideoSources } from "../_lib/videoSources";
import type { VideoSourceId } from "../../src/types/video";

const VIDEO_SOURCE_IDS: VideoSourceId[] = ["age", "dmbus", "yhdm", "sotvla", "moonci"];

export const onRequestGet: PagesFunction = async ({ request }) => {
  const title = readSearchParam(request, "title");
  const originalTitle = readSearchParam(request, "originalTitle");
  const requestedSourceId = readSearchParam(request, "sourceId");
  const keywords = [title, originalTitle].filter((value): value is string => Boolean(value?.trim()));

  if (!keywords.length) {
    return apiError("Video source keyword is required.", 400);
  }
  if (requestedSourceId && !VIDEO_SOURCE_IDS.includes(requestedSourceId as VideoSourceId)) {
    return apiError("Unknown video source.", 400);
  }

  try {
    return json(
      { data: await searchVideoSources(keywords, fetch, requestedSourceId as VideoSourceId | undefined) },
      { headers: noStoreHeaders() }
    );
  } catch {
    return apiError("Video source search failed. Please try again later.", 502);
  }
};
