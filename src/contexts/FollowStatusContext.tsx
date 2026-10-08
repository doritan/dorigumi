import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { FollowStatusSheet } from "../components/FollowStatusSheet";
import { useAuth } from "./AuthContext";
import {
  cancelFollowedSubject,
  getFollowedStatusMap,
  saveFollowedCard,
  type FollowStatus
} from "../lib/following/followingService";
import { FOLLOWING_REFRESH_EVENT, requestFollowingRefresh } from "../lib/following/followingRefresh";
import type { AnimeCard } from "../types/anime";

type FollowStatusContextValue = {
  statuses: ReadonlyMap<number, FollowStatus> | null;
  busyIds: ReadonlySet<number>;
  loadError: boolean;
  retry: () => void;
  open: (anime: AnimeCard) => void;
};

const FollowStatusContext = createContext<FollowStatusContextValue | null>(null);

type PendingChange = { userId: string; status: FollowStatus | null; token: number };

export function useOptionalFollowStatus() {
  return useContext(FollowStatusContext);
}

export function FollowStatusProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const userId = auth.status === "authenticated" ? auth.user?.id : undefined;
  const [loaded, setLoaded] = useState<{ userId: string; statuses: Map<number, FollowStatus> } | null>(null);
  const [failedUserId, setFailedUserId] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [selectedAnime, setSelectedAnime] = useState<AnimeCard | null>(null);
  const [pendingChanges, setPendingChanges] = useState<Map<number, PendingChange>>(() => new Map());
  const [actionError, setActionError] = useState<string | null>(null);
  const inFlight = useRef(new Set<string>());
  const mutationToken = useRef(0);
  const activeUserId = useRef(userId);
  const activePath = useRef(location.pathname);
  activeUserId.current = userId;
  activePath.current = location.pathname;

  useEffect(() => {
    setSelectedAnime(null);
    setActionError(null);
  }, [userId, location.pathname]);

  useEffect(() => {
    const refresh = (event: Event) => {
      if (event instanceof CustomEvent && event.detail === "card") return;
      setRevision((current) => current + 1);
    };
    window.addEventListener(FOLLOWING_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(FOLLOWING_REFRESH_EVENT, refresh);
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void getFollowedStatusMap(auth.client, userId)
      .then((statuses) => {
        if (!active) return;
        setLoaded({ userId, statuses });
        setFailedUserId(null);
      })
      .catch(() => {
        if (active) setFailedUserId(userId);
      });
    return () => { active = false; };
  }, [auth.client, userId, revision]);

  const statuses = useMemo(() => {
    const base = auth.status === "anonymous"
      ? new Map<number, FollowStatus>()
      : userId && loaded?.userId === userId ? loaded.statuses : null;
    if (!base) return null;
    const next = new Map(base);
    for (const [id, change] of pendingChanges) {
      if (change.userId !== userId) continue;
      if (change.status) next.set(id, change.status);
      else next.delete(id);
    }
    return next;
  }, [auth.status, loaded, pendingChanges, userId]);
  const busyIds = useMemo(() => new Set(
    [...pendingChanges].filter(([, change]) => change.userId === userId).map(([id]) => id)
  ), [pendingChanges, userId]);
  const loadError = Boolean(userId && failedUserId === userId);

  const retry = useCallback(() => {
    setFailedUserId(null);
    setRevision((current) => current + 1);
  }, []);
  const open = useCallback((anime: AnimeCard) => {
    if (auth.status !== "authenticated" || !userId) {
      navigate("/user");
      return;
    }
    if (!statuses || busyIds.has(anime.id)) return;
    setActionError(null);
    setSelectedAnime(anime);
  }, [auth.status, userId, navigate, statuses, busyIds]);
  const value = useMemo(() => ({ statuses, busyIds, loadError, retry, open }), [statuses, busyIds, loadError, retry, open]);

  async function changeStatus(nextStatus: FollowStatus | null) {
    if (!selectedAnime || !userId || !statuses) return;
    const anime = selectedAnime;
    const mutationUserId = userId;
    const mutationPath = location.pathname;
    const key = `${mutationUserId}:${anime.id}`;
    if (inFlight.current.has(key)) return;
    const previousStatus = statuses.get(anime.id) ?? null;
    if (nextStatus === previousStatus) {
      setSelectedAnime(null);
      return;
    }
    const token = ++mutationToken.current;
    inFlight.current.add(key);
    setPendingChanges((current) => new Map(current).set(anime.id, { userId: mutationUserId, status: nextStatus, token }));
    setSelectedAnime(null);
    setActionError(null);

    try {
      if (nextStatus) await saveFollowedCard(auth.client, mutationUserId, anime, nextStatus, previousStatus);
      else await cancelFollowedSubject(auth.client, mutationUserId, anime.id);
      setLoaded((current) => {
        if (current?.userId !== mutationUserId) return current;
        const next = new Map(current.statuses);
        if (nextStatus) next.set(anime.id, nextStatus);
        else next.delete(anime.id);
        return { userId: mutationUserId, statuses: next };
      });
      requestFollowingRefresh("card");
    } catch {
      if (activeUserId.current === mutationUserId && activePath.current === mutationPath) {
        setActionError(nextStatus
          ? "更新追番状态失败，已恢复原状态，请重试"
          : "取消追番失败，已恢复原状态，请重试");
      }
    } finally {
      inFlight.current.delete(key);
      setPendingChanges((current) => {
        if (current.get(anime.id)?.token !== token) return current;
        const next = new Map(current);
        next.delete(anime.id);
        return next;
      });
    }
  }

  return (
    <FollowStatusContext.Provider value={value}>
      {children}
      {selectedAnime ? (
        <FollowStatusSheet
          status={statuses?.get(selectedAnime.id) ?? null}
          error={null}
          pending={false}
          onSelect={(status) => void changeStatus(status)}
          onCancel={() => void changeStatus(null)}
          onClose={() => setSelectedAnime(null)}
        />
      ) : null}
      {actionError ? (
        <div className="follow-action-error" role="status">
          <span>{actionError}</span>
          <button type="button" aria-label="关闭追番错误提示" onClick={() => setActionError(null)}>关闭</button>
        </div>
      ) : null}
    </FollowStatusContext.Provider>
  );
}
