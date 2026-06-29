import { useEffect, useState, type MouseEvent } from "react";
import { ArrowLeft } from "lucide-react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { getSubject } from "../api/client";
import { StateBlock } from "../components/StateBlock";
import { useAuth } from "../contexts/AuthContext";
import { useAsyncResource } from "../hooks/useAsyncResource";
import {
  cancelFollowedSubject,
  getSubjectUserState,
  markEpisodeWatched,
  saveFollowedSubject,
  unmarkEpisodeWatched,
  type FollowStatus,
  type SubjectUserState
} from "../lib/following/followingService";
import { requestFollowingRefresh } from "../lib/following/followingRefresh";
import type { Episode } from "../types/anime";

type SubjectRouteState = {
  backgroundLocation?: unknown;
};

type SheetState = { type: "follow" } | { type: "episode"; episode: Episode } | null;
type LocalFollow = NonNullable<SubjectUserState["follow"]> | { status: FollowStatus };
type LocalSubjectUserState = {
  follow: LocalFollow | null;
  watchedEpisodeIds: Set<number>;
};

function emptySubjectUserState(): LocalSubjectUserState {
  return {
    follow: null,
    watchedEpisodeIds: new Set()
  };
}

function toLocalSubjectUserState(nextState: SubjectUserState): LocalSubjectUserState {
  return {
    follow: nextState.follow,
    watchedEpisodeIds: new Set(nextState.watchedEpisodeIds)
  };
}

function isFollowingBackgroundLocation(backgroundLocation: unknown): boolean {
  return (
    typeof backgroundLocation === "object" &&
    backgroundLocation !== null &&
    "pathname" in backgroundLocation &&
    backgroundLocation.pathname === "/following"
  );
}

export function SubjectPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const routeState = location.state as SubjectRouteState | null;
  const state = useAsyncResource(() => getSubject(id), [id]);
  const auth = useAuth();
  const [userState, setUserState] = useState<LocalSubjectUserState>(() => emptySubjectUserState());
  const [sheet, setSheet] = useState<SheetState>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const subjectId = state.status === "success" ? state.data.id : null;

  useEffect(() => {
    let active = true;
    setSheet(null);
    setStatusMessage(null);

    if (state.status !== "success" || auth.status !== "authenticated" || !auth.user) {
      setUserState(emptySubjectUserState());
      return () => {
        active = false;
      };
    }

    void getSubjectUserState(auth.client, auth.user.id, state.data.id)
      .then((nextState) => {
        if (active) {
          setUserState(toLocalSubjectUserState(nextState));
        }
      })
      .catch(() => {
        if (active) {
          setUserState(emptySubjectUserState());
          setStatusMessage("加载追番状态失败，请稍后重试");
        }
      });

    return () => {
      active = false;
    };
  }, [auth.client, auth.status, auth.user, subjectId, state]);

  function goBack() {
    if (routeState?.backgroundLocation) {
      if (isFollowingBackgroundLocation(routeState.backgroundLocation)) {
        requestFollowingRefresh();
      }
      navigate(-1);
      return;
    }

    navigate("/", { replace: true });
  }

  function openFollowSheet() {
    if (auth.status !== "authenticated" || !auth.user) {
      navigate("/user");
      return;
    }

    setStatusMessage(null);
    setSheet({ type: "follow" });
  }

  async function updateFollowStatus(nextStatus: FollowStatus) {
    if (state.status !== "success" || auth.status !== "authenticated" || !auth.user) {
      return;
    }

    try {
      await saveFollowedSubject(auth.client, auth.user.id, state.data, nextStatus);
      setUserState((current) => ({
        ...current,
        follow: current.follow ? { ...current.follow, status: nextStatus } : { status: nextStatus }
      }));
      setSheet(null);
      setStatusMessage(null);
    } catch {
      setStatusMessage("更新追番状态失败，请稍后重试");
    }
  }

  async function cancelFollow() {
    if (state.status !== "success" || auth.status !== "authenticated" || !auth.user) {
      return;
    }

    try {
      await cancelFollowedSubject(auth.client, auth.user.id, state.data.id);
      setUserState((current) => ({
        ...current,
        follow: null
      }));
      setSheet(null);
      setStatusMessage(null);
    } catch {
      setStatusMessage("取消追番失败，请稍后重试");
    }
  }

  function openEpisodeSheet(episode: Episode) {
    setStatusMessage(null);
    setSheet({ type: "episode", episode });
  }

  async function toggleEpisodeWatched(episode: Episode) {
    if (state.status !== "success") {
      return;
    }

    if (auth.status !== "authenticated" || !auth.user) {
      navigate("/user");
      return;
    }

    const watched = userState.watchedEpisodeIds.has(episode.id);

    try {
      if (watched) {
        await unmarkEpisodeWatched(auth.client, auth.user.id, state.data.id, episode.id);
      } else {
        await markEpisodeWatched(auth.client, auth.user.id, state.data.id, episode);
      }

      setUserState((current) => {
        const watchedEpisodeIds = new Set(current.watchedEpisodeIds);
        if (watched) {
          watchedEpisodeIds.delete(episode.id);
        } else {
          watchedEpisodeIds.add(episode.id);
        }

        return {
          ...current,
          watchedEpisodeIds
        };
      });
      setStatusMessage(null);
    } catch {
      setStatusMessage("更新观看记录失败，请稍后重试");
    }
  }

  function startEpisode(episode: Episode) {
    if (state.status !== "success") {
      return;
    }

    setSheet(null);
    navigate(`/watch/${state.data.id}/${episode.id}`);
  }

  function handleSheetBackdropClick(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      setSheet(null);
    }
  }

  const backButton = (
    <button type="button" className="subject-back-button" aria-label="返回" onClick={goBack}>
      <ArrowLeft size={20} aria-hidden="true" />
      <span>返回</span>
    </button>
  );

  if (state.status === "loading") {
    return (
      <main className="page-stack subject-page">
        {backButton}
        <StateBlock title="加载中" detail="正在读取番剧详情" />
      </main>
    );
  }

  if (state.status === "error") {
    return (
      <main className="page-stack subject-page">
        {backButton}
        <StateBlock title="加载失败，请重试" />
      </main>
    );
  }

  const anime = state.data;
  const episodes = Array.isArray(anime.episodes) ? anime.episodes : [];
  const tags = Array.isArray(anime.tags) ? anime.tags : [];
  const characters = Array.isArray(anime.characters) ? anime.characters : [];
  const totalEpisodes = anime.totalEpisodes ?? episodes.length;
  const followStatus = userState.follow?.status ?? null;
  const followButtonLabel =
    auth.status !== "authenticated"
      ? "登录后追番"
      : followStatus === "watching"
        ? "追番状态：在看"
        : followStatus === "completed"
          ? "追番状态：看完"
          : "追番";
  const selectedEpisode = sheet?.type === "episode" ? sheet.episode : null;
  const selectedEpisodeWatched = selectedEpisode ? userState.watchedEpisodeIds.has(selectedEpisode.id) : false;

  return (
    <main className="page-stack subject-page">
      {backButton}
      <section className="subject-hero">
        <div className="subject-cover">
          {anime.cover ? <img src={anime.cover} alt={anime.title} /> : <span>暂无封面</span>}
        </div>
        <div className="subject-info">
          <h1>{anime.title}</h1>
          {anime.originalTitle && anime.originalTitle !== anime.title ? <p>{anime.originalTitle}</p> : null}
          <div className="subject-meta">
            <span>评分 {anime.score != null ? anime.score.toFixed(1) : "暂无"}</span>
            <span>排名 {anime.rank ?? "暂无"}</span>
            <span>热度 {anime.heat ?? 0}</span>
          </div>
          <p className="summary">{anime.summary || "暂无简介"}</p>
          <button type="button" className="primary-action" onClick={openFollowSheet}>
            {followButtonLabel}
          </button>
          {!sheet && statusMessage ? (
            <p className="subject-status-message" role="status">
              {statusMessage}
            </p>
          ) : null}
        </div>
      </section>

      <section className="detail-section">
        <h2>集数</h2>
        <p className="detail-note">{totalEpisodes ? `目前共有 ${totalEpisodes} 集` : "目前集数未知"}</p>
        {episodes.length ? (
          <div className="episode-grid">
            {episodes.map((episode) => (
              <button
                type="button"
                className={userState.watchedEpisodeIds.has(episode.id) ? "watched" : undefined}
                key={episode.id}
                onClick={() => openEpisodeSheet(episode)}
              >
                {episode.sort}. {episode.nameCn || episode.name || "未命名"}
              </button>
            ))}
          </div>
        ) : (
          <p className="empty-detail">暂无集数信息</p>
        )}
      </section>

      {tags.length ? (
        <section className="detail-section">
          <h2>标签</h2>
          <div className="tag-list">
            {tags.map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
          </div>
        </section>
      ) : null}

      {characters.length ? (
        <section className="detail-section">
          <h2>角色</h2>
          <div className="character-grid">
            {characters.map((character) => (
              <article key={character.id}>
                {character.image ? <img src={character.image} alt={character.name} /> : null}
                <strong>{character.name}</strong>
                {character.relation ? <span>{character.relation}</span> : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {sheet ? (
        <div className="sheet-backdrop" onClick={handleSheetBackdropClick}>
          <div className="bottom-sheet" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            {statusMessage ? (
              <p className="subject-status-message" role="status">
                {statusMessage}
              </p>
            ) : null}
            {sheet.type === "follow" ? (
              <>
                <h2>设置追番状态</h2>
                <button type="button" className="primary" onClick={() => void updateFollowStatus("watching")}>
                  在看
                </button>
                <button type="button" className="primary" onClick={() => void updateFollowStatus("completed")}>
                  看完
                </button>
                <button type="button" onClick={() => void cancelFollow()}>
                  取消追番
                </button>
                <button type="button" onClick={() => setSheet(null)}>
                  关闭
                </button>
              </>
            ) : selectedEpisode ? (
              <>
                <h2>第 {selectedEpisode.sort} 集</h2>
                <button type="button" onClick={() => void toggleEpisodeWatched(selectedEpisode)}>
                  {selectedEpisodeWatched ? "取消看过" : "标记为看过"}
                </button>
                <button type="button" className="primary" onClick={() => startEpisode(selectedEpisode)}>
                  开始观看
                </button>
                <button type="button" onClick={() => setSheet(null)}>
                  关闭
                </button>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </main>
  );
}
