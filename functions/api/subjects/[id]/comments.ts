import { cacheHeaders, json } from "../../../_lib/http";

export const onRequestGet: PagesFunction = async () => {
  return json({ data: [] }, { headers: cacheHeaders(300) });
};
