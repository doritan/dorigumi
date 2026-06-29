export const FOLLOWING_REFRESH_EVENT = "dorigumi:following-refresh";

export function requestFollowingRefresh(): void {
  window.dispatchEvent(new Event(FOLLOWING_REFRESH_EVENT));
}
