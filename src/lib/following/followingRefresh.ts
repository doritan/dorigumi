export const FOLLOWING_REFRESH_EVENT = "dorigumi:following-refresh";

export function requestFollowingRefresh(source: "card" | "other" = "other"): void {
  window.dispatchEvent(new CustomEvent(FOLLOWING_REFRESH_EVENT, { detail: source }));
}
