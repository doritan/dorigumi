import { useEffect, useState, type MouseEvent } from "react";
import { ArrowLeft, Play } from "lucide-react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { getSubject, searchVideoResources } from "../api/client";
import { StateBlock } from "../components/StateBlock";
import { useAuth } from "../contexts/AuthContext";
import { useAsyncResource } from "../hooks/useAsyncResource";
import {
  cancelFollowedSubject,
  getSubjectUserState,
  markEpisodeWatched,
  markEpisodesWatched,
  saveFollowedSubject,
  unmarkEpisodeWatched,
  unmarkEpisodesWatched,
  type FollowStatus,
  type SubjectUserState
} from "../lib/following/followingService";
import { requestFollowingRefresh } from "../lib/following/followingRefresh";
import type { AiringInfo, Episode } from "../types/anime";
import type { VideoSourceGroup, VideoSourceResult } from "../types/video";

type SubjectRouteState = {
  backgroundLocation?: unknown;
};

type SheetState = { type: "follow" } | { type: "episode"; episode: Episode } | null;
type PlaybackIntent = { episode: Episode };
type SourcePickerStatus = "idle" | "loading" | "success" | "error";
type LocalFollow = NonNullable<SubjectUserState["follow"]> | { status: FollowStatus };
type LocalSubjectUserState = {
  follow: LocalFollow | null;
  watchedEpisodeIds: Set<number>;
  latestWatchedEpisodeId: number | null;
};

function emptySubjectUserState(): LocalSubjectUserState {
  return {
    follow: null,
    watchedEpisodeIds: new Set(),
    latestWatchedEpisodeId: null
  };
}

function toLocalSubjectUserState(nextState: SubjectUserState): LocalSubjectUserState {
  return {
    follow: nextState.follow,
    watchedEpisodeIds: new Set(nextState.watchedEpisodeIds),
    latestWatchedEpisodeId: nextState.latestWatchedEpisodeId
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

function airingStatusLabel(status: AiringInfo["status"]): string {
  if (status === "upcoming") return "未开播";
  if (status === "airing") return "连载中";
  if (status === "completed") return "已完结";
  return "状态未知";
}

function updateScheduleLabel(airing: AiringInfo): string | null {
  if (airing.weekdayLabel && airing.time) return `更新 每${airing.weekdayLabel} ${airing.time}`;
  if (airing.weekdayLabel) return `更新 每${airing.weekdayLabel}`;
  if (airing.time) return `更新 ${airing.time}`;
  return null;
}

function sourceRecommendation(sourceId: string): string | null {
  if (sourceId === "huazi") return "国内用户推荐该网站";
  if (sourceId === "sotvla") return "\u7535\u89c6\u5267\u63a8\u8350\u8be5\u7f51\u7ad9";
  return null;
}

function sourceRecommendationBadge(sourceId: string): string | null {
  if (sourceId === "huazi") return "国内推荐";
  if (sourceId === "sotvla") return "\u7535\u89c6\u5267\u63a8\u8350";
  return null;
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
  const [playbackIntent, setPlaybackIntent] = useState<PlaybackIntent | null>(null);
  const [sourceGroups, setSourceGroups] = useState<VideoSourceGroup[]>([]);
  const [sourceStatus, setSourceStatus] = useState<SourcePickerStatus>("idle");
  const [selectedSourceId, setSelectedSourceId] = useState<string>("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isSelectingEpisodes, setIsSelectingEpisodes] = useState(false);
  const [selectedEpisodeIds, setSelectedEpisodeIds] = useState<Set<number>>(() => new Set());
  const subjectId = state.status === "success" ? state.data.id : null;

  useEffect(() => {
    let active = true;
    setSheet(null);
    setPlaybackIntent(null);
    setSourceGroups([]);
    setSourceStatus("idle");
    setSelectedSourceId("");
    setStatusMessage(null);
    setIsSelectingEpisodes(false);
    setSelectedEpisodeIds(new Set());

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

  function openEpisodeSelection() {
    if (auth.status !== "authenticated" || !auth.user) {
      navigate("/user");
      return;
    }

    setStatusMessage(null);
    setSheet(null);
    setIsSelectingEpisodes(true);
    setSelectedEpisodeIds(new Set());
  }

  function closeEpisodeSelection() {
    setIsSelectingEpisodes(false);
    setSelectedEpisodeIds(new Set());
    setStatusMessage(null);
  }

  function toggleEpisodeSelection(episode: Episode) {
    setSelectedEpisodeIds((current) => {
      const next = new Set(current);
      if (next.has(episode.id)) next.delete(episode.id);
      else next.add(episode.id);
      return next;
    });
  }

  function handleEpisodeButtonClick(episode: Episode) {
    if (isSelectingEpisodes) {
      toggleEpisodeSelection(episode);
      return;
    }

    openEpisodeSheet(episode);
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

  async function markSelectedEpisodesWatched() {
    if (state.status !== "success" || auth.status !== "authenticated" || !auth.user) {
      return;
    }

    const selectedEpisodes = episodes.filter((episode) => selectedEpisodeIds.has(episode.id));
    const episodesToMark = selectedEpisodes.filter((episode) => !userState.watchedEpisodeIds.has(episode.id));

    try {
      if (episodesToMark.length) {
        await markEpisodesWatched(auth.client, auth.user.id, state.data.id, episodesToMark);
      }

      setUserState((current) => {
        const watchedEpisodeIds = new Set(current.watchedEpisodeIds);
        selectedEpisodes.forEach((episode) => watchedEpisodeIds.add(episode.id));

        return {
          ...current,
          watchedEpisodeIds
        };
      });
      setSelectedEpisodeIds(new Set());
      setStatusMessage(null);
    } catch {
      setStatusMessage("批量更新观看记录失败，请稍后重试");
    }
  }

  async function unmarkSelectedEpisodesWatched() {
    if (state.status !== "success" || auth.status !== "authenticated" || !auth.user) {
      return;
    }

    const selectedWatchedEpisodeIds = episodes
      .filter((episode) => selectedEpisodeIds.has(episode.id) && userState.watchedEpisodeIds.has(episode.id))
      .map((episode) => episode.id);

    try {
      if (selectedWatchedEpisodeIds.length) {
        await unmarkEpisodesWatched(auth.client, auth.user.id, state.data.id, selectedWatchedEpisodeIds);
      }

      setUserState((current) => {
        const watchedEpisodeIds = new Set(current.watchedEpisodeIds);
        selectedWatchedEpisodeIds.forEach((episodeId) => watchedEpisodeIds.delete(episodeId));

        return {
          ...current,
          watchedEpisodeIds
        };
      });
      setSelectedEpisodeIds(new Set());
      setStatusMessage(null);
    } catch {
      setStatusMessage("批量更新观看记录失败，请稍后重试");
    }
  }

  function requirePlaybackAuth(): boolean {
    if (auth.status !== "authenticated" || !auth.user) {
      setSheet(null);
      setPlaybackIntent(null);
      setStatusMessage("未登录无法观看，请先登录。");
      return false;
    }

    return true;
  }

  function getDefaultPlaybackEpisode(): Episode | null {
    return episodes.find((episode) => episode.id === userState.latestWatchedEpisodeId) ?? episodes[0] ?? null;
  }

  async function openSourcePicker(episode?: Episode) {
    if (state.status !== "success") {
      return;
    }

    if (!requirePlaybackAuth()) {
      return;
    }

    const targetEpisode = episode ?? getDefaultPlaybackEpisode();
    if (!targetEpisode) {
      setStatusMessage("暂无可播放集数。");
      return;
    }

    setSheet(null);
    setPlaybackIntent({ episode: targetEpisode });
    setSourceGroups([]);
    setSelectedSourceId("");
    setSourceStatus("loading");
    setStatusMessage(null);

    try {
      const groups = await searchVideoResources(state.data.title, state.data.originalTitle);
      setSourceGroups(groups);
      setSelectedSourceId(groups.find((group) => group.results.length)?.sourceId ?? groups[0]?.sourceId ?? "");
      setSourceStatus("success");
    } catch {
      setSourceStatus("error");
    }
  }

  function startPlaybackWithResource(resource: VideoSourceResult) {
    if (state.status !== "success" || !playbackIntent) {
      return;
    }

    const params = new URLSearchParams({
      sourceId: resource.sourceId,
      detailUrl: resource.detailUrl,
      resourceTitle: resource.title,
      sourceLabel: resource.sourceLabel
    });
    navigate(`/watch/${state.data.id}/${playbackIntent.episode.id}?${params}`);
  }

  function closeSourcePicker() {
    setPlaybackIntent(null);
    setSourceGroups([]);
    setSourceStatus("idle");
    setSelectedSourceId("");
  }

  function handleSheetBackdropClick(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      setSheet(null);
    }
  }

  function handleSourcePickerBackdropClick(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      closeSourcePicker();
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
  const staff = Array.isArray(anime.staff) ? anime.staff : [];
  const summary = anime.summary || anime.summaryOriginal || "暂无简介";
  const updateLabel = anime.airing ? updateScheduleLabel(anime.airing) : null;
  const totalEpisodes = anime.totalEpisodes ?? episodes.length;
  const followStatus = userState.follow?.status ?? null;
  const followButtonLabel =
    auth.status !== "authenticated"
      ? "登录后追番"
      : followStatus === "wish"
        ? "追番状态：想看"
        : followStatus === "watching"
          ? "追番状态：在看"
          : followStatus === "completed"
            ? "追番状态：看完"
            : "追番";
  const selectedEpisode = sheet?.type === "episode" ? sheet.episode : null;
  const selectedEpisodeWatched = selectedEpisode ? userState.watchedEpisodeIds.has(selectedEpisode.id) : false;
  const selectedEpisodeCount = selectedEpisodeIds.size;
  const activeSourceGroup = sourceGroups.find((group) => group.sourceId === selectedSourceId) ?? sourceGroups[0] ?? null;
  const activeSourceRecommendation = activeSourceGroup ? sourceRecommendation(activeSourceGroup.sourceId) : null;

  return (
    <main className={`page-stack subject-page${isSelectingEpisodes ? " selecting-episodes" : ""}`}>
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
          {anime.airing ? (
            <div className="airing-panel" aria-label="播出信息">
              {anime.airing.firstAirDate ? <span>首播 {anime.airing.firstAirDate}</span> : null}
              {updateLabel ? <span>{updateLabel}</span> : null}
              <span>状态 {airingStatusLabel(anime.airing.status)}</span>
            </div>
          ) : null}
          <p className="summary">{summary}</p>
          <div className="subject-actions">
            <button type="button" className="primary-action" onClick={openFollowSheet}>
              {followButtonLabel}
            </button>
            <button type="button" className="primary-action play-action" onClick={() => void openSourcePicker()}>
              <Play size={18} aria-hidden="true" />
              <span>开始播放</span>
            </button>
          </div>
          {!sheet && statusMessage ? (
            <p className="subject-status-message" role="status">
              {statusMessage}
            </p>
          ) : null}
        </div>
      </section>

      <section className="detail-section">
        <div className="section-heading-row">
          <h2>集数</h2>
          <button
            type="button"
            className="secondary-action"
            onClick={isSelectingEpisodes ? closeEpisodeSelection : openEpisodeSelection}
          >
            {isSelectingEpisodes ? "完成" : "多选"}
          </button>
        </div>
        <p className="detail-note">{totalEpisodes ? `目前共有 ${totalEpisodes} 集` : "目前集数未知"}</p>
        {episodes.length ? (
          <div className="episode-grid">
            {episodes.map((episode) => (
              <button
                type="button"
                className={
                  [
                    userState.watchedEpisodeIds.has(episode.id) ? "watched" : "",
                    selectedEpisodeIds.has(episode.id) ? "selected" : ""
                  ]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
                aria-pressed={isSelectingEpisodes ? selectedEpisodeIds.has(episode.id) : undefined}
                key={episode.id}
                onClick={() => handleEpisodeButtonClick(episode)}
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

      {staff.length ? (
        <section className="detail-section">
          <h2>制作团队</h2>
          <div className="staff-grid">
            {staff.map((member) => (
              <article key={member.id}>
                {member.image ? <img src={member.image} alt={member.name} /> : null}
                <div>
                  <strong>{member.name}</strong>
                  {member.relation ? <span>{member.relation}</span> : null}
                  {!member.relation && member.career?.length ? <span>{member.career.join("、")}</span> : null}
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {isSelectingEpisodes ? (
        <div className="episode-bulk-bar" role="region" aria-label="批量设置集数状态">
          <span>已选择 {selectedEpisodeCount} 集</span>
          <button type="button" disabled={!selectedEpisodeCount} onClick={() => void markSelectedEpisodesWatched()}>
            标记看过
          </button>
          <button type="button" disabled={!selectedEpisodeCount} onClick={() => void unmarkSelectedEpisodesWatched()}>
            取消看过
          </button>
          <button type="button" onClick={closeEpisodeSelection}>
            完成
          </button>
        </div>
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
                <button type="button" className="primary" onClick={() => void updateFollowStatus("wish")}>
                  想看
                </button>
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
                <button type="button" className="primary" onClick={() => void openSourcePicker(selectedEpisode)}>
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

      {playbackIntent ? (
        <div className="sheet-backdrop" onClick={handleSourcePickerBackdropClick}>
          <div
            className="source-picker-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="选择视频源"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="source-picker-header">
              <div>
                <h2>选择视频源</h2>
                <p>将从第 {playbackIntent.episode.sort} 集开始播放</p>
              </div>
              <button type="button" onClick={closeSourcePicker}>
                关闭
              </button>
            </div>

            {sourceStatus === "loading" ? <p className="source-picker-message">正在搜索可用资源...</p> : null}
            {sourceStatus === "error" ? <p className="source-picker-message">视频源搜索失败，请稍后重试。</p> : null}

            {sourceStatus === "success" ? (
              <>
                <div className="source-tabs" role="tablist" aria-label="视频源">
                  {sourceGroups.map((group) => {
                    const recommendationBadge = sourceRecommendationBadge(group.sourceId);
                    return (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={group.sourceId === activeSourceGroup?.sourceId}
                        className={group.sourceId === activeSourceGroup?.sourceId ? "active" : undefined}
                        key={group.sourceId}
                        onClick={() => setSelectedSourceId(group.sourceId)}
                      >
                        <span className="source-tab-label">
                          <span>{group.sourceLabel}</span>
                          {recommendationBadge ? <small className="source-tab-badge">{recommendationBadge}</small> : null}
                        </span>
                        <strong>{group.results.length}</strong>
                      </button>
                    );
                  })}
                </div>

                {activeSourceGroup ? (
                  <div className="source-results">
                    {activeSourceRecommendation ? (
                      <p className="source-recommendation">{activeSourceRecommendation}</p>
                    ) : null}
                    {activeSourceGroup.results.length ? (
                      activeSourceGroup.results.map((resource) => (
                        <button type="button" key={resource.id} onClick={() => startPlaybackWithResource(resource)}>
                          <strong>{resource.title}</strong>
                          {resource.description ? <span>{resource.description}</span> : null}
                        </button>
                      ))
                    ) : (
                      <p className="source-picker-message">
                        {activeSourceGroup.message ?? "该视频源暂未搜索到匹配资源。"}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="source-picker-message">暂未搜索到可用视频源。</p>
                )}
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </main>
  );
}
