import type Hls from "hls.js";

let pending: Promise<typeof Hls> | undefined;

export function loadHls(): Promise<typeof Hls> {
  if (pending) return pending;
  const request = import("hls.js").then(module => module.default).catch(error => {
    if (pending === request) pending = undefined;
    throw error;
  });
  pending = request;
  return request;
}
