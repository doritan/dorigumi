import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { getSubject } from "../api/client";
import { FollowStatusSheet } from "../components/FollowStatusSheet";
import { useAuth } from "./AuthContext";
import {
  cancelFollowedSubject,
  getFollowedStatusMap,
  saveFollowedSubject,
  type FollowStatus
} from "../lib/following/followingService";
import { FOLLOWING_REFRESH_EVENT, requestFollowingRefresh } from "../lib/following/followingRefresh";
import type { AnimeCard } from "../types/anime";

type FollowStatusContextValue = {
  statuses: ReadonlyMap<number, FollowStatus> | null;
  loadError: boolean;
  retry: () => void;
  open: (anime: AnimeCard) => void;
};

const FollowStatusContext = createContext<FollowStatusContextValue | null>(null);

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
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setSelectedAnime(null);
    setSheetError(null);
  }, [userId, location.pathname]);

  useEffect(() => {
    const refresh = () => setRevision((current) => current + 1);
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

  const statuses = auth.status === "anonymous"
    ? new Map<number, FollowStatus>()
    : userId && loaded?.userId === userId ? loaded.statuses : null;
  const loadError = Boolean(userId && failedUserId === userId);

  function open(anime: AnimeCard) {
    if (auth.status !== "authenticated" || !userId) {
      navigate("/user");
      return;
    }
    if (!statuses) return;
    setSheetError(null);
    setSelectedAnime(anime);
  }

  async function selectStatus(status: FollowStatus) {
    if (!selectedAnime || !userId || pending) return;
    setPending(true);
    setSheetError(null);
    try {
      const detail = await getSubject(String(selectedAnime.id));
      await saveFollowedSubject(auth.client, userId, detail, status);
      setLoaded((current) => {
        const next = new Map(current?.userId === userId ? current.statuses : []);
        next.set(selectedAnime.id, status);
        return { userId, statuses: next };
      });
      setSelectedAnime(null);
      requestFollowingRefresh();
    } catch {
      setSheetError("更新追番状态失败，请稍后重试");
    } finally {
      setPending(false);
    }
  }

  async function cancelStatus() {
    if (!selectedAnime || !userId || pending) return;
    setPending(true);
    setSheetError(null);
    try {
      await cancelFollowedSubject(auth.client, userId, selectedAnime.id);
      setLoaded((current) => {
        const next = new Map(current?.userId === userId ? current.statuses : []);
        next.delete(selectedAnime.id);
        return { userId, statuses: next };
      });
      setSelectedAnime(null);
      requestFollowingRefresh();
    } catch {
      setSheetError("取消追番失败，请稍后重试");
    } finally {
      setPending(false);
    }
  }

  return (
    <FollowStatusContext.Provider value={{ statuses, loadError, retry: () => { setFailedUserId(null); setRevision((current) => current + 1); }, open }}>
      {children}
      {selectedAnime ? (
        <FollowStatusSheet
          status={statuses?.get(selectedAnime.id) ?? null}
          error={sheetError}
          pending={pending}
          onSelect={(status) => void selectStatus(status)}
          onCancel={() => void cancelStatus()}
          onClose={() => { setSelectedAnime(null); setSheetError(null); }}
        />
      ) : null}
    </FollowStatusContext.Provider>
  );
}
