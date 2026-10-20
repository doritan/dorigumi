import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { ArrowLeft, Play } from "lucide-react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { getSubject, searchVideoResources } from "../api/client";
import { StateBlock } from "../components/StateBlock";
import { SubjectSummary } from "../components/SubjectSummary";
import { FollowStatusSheet } from "../components/FollowStatusSheet";
import { TagSearchDialog } from "../components/TagSearchDialog";
import { SourceResourceButton } from "../components/SourceResourceButton";
import { getLastSubjectPlayback, type PlaybackProgress } from "../lib/playback/progressService";
import { useAuth } from "../contexts/AuthContext";
import { useAsyncResource } from "../hooks/useAsyncResource";
import { latestAiredEpisode } from "../lib/bangumi/normalize";
import { bangumiImageUrl } from "../lib/bangumi/imageUrl";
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
import { VIDEO_SOURCE_CATALOG, type VideoSourceGroup, type VideoSourceId, type VideoSourceResult } from "../types/video";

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
  if (sourceId === "sotvla") return "\u7535\u89c6\u5267\u63a8\u8350\u8be5\u7f51\u7ad9";
  return null;
}

function sourceRecommendationBadge(sourceId: string): string | null {
  if (sourceId === "sotvla") return "\u7535\u89c6\u5267\u63a8\u8350";
  return null;
}

function emptySourceGroups(): VideoSourceGroup[] {
  return VIDEO_SOURCE_CATALOG.map(({ sourceId, sourceLabel }) => ({
    sourceId,
    sourceLabel,
    status: "empty",
    results: []
  }));
}

export function SubjectPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const routeState = location.state as SubjectRouteState | null;
  const [retryCount, setRetryCount] = useState(0);
  const state = useAsyncResource(() => getSubject(id), [id, retryCount]);
  const auth = useAuth();
  const [userState, setUserState] = useState<LocalSubjectUserState>(() => emptySubjectUserState());
  const [sheet, setSheet] = useState<SheetState>(null);
  const [searchTag, setSearchTag] = useState<string | null>(null);
  const closeTagSearch = useCallback(() => setSearchTag(null), []);
  useEffect(closeTagSearch, [id, closeTagSearch]);
  const [playbackIntent, setPlaybackIntent] = useState<PlaybackIntent | null>(null);
  const [sourceGroups, setSourceGroups] = useState<VideoSourceGroup[]>([]);
  const [sourceStatus, setSourceStatus] = useState<SourcePickerStatus>("idle");
  const [sourceLoadingIds, setSourceLoadingIds] = useState<Set<VideoSourceId>>(() => new Set());
  const [selectedSourceId, setSelectedSourceId] = useState<string>("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [followPending, setFollowPending] = useState(false);
  const [isSelectingEpisodes, setIsSelectingEpisodes] = useState(false);
  const [selectedEpisodeIds, setSelectedEpisodeIds] = useState<Set<number>>(() => new Set());
  const sourceSearchRequestRef = useRef(0);
  const subjectId = state.status === "success" ? state.data.id : null;
  const currentSubjectId = useRef(subjectId);
  currentSubjectId.current = subjectId;
  const [lastPlayback, setLastPlayback] = useState<PlaybackProgress | null>(null);
  const lastUserPlayback = lastPlayback?.user_id === auth.user?.id && lastPlayback?.subject_id === subjectId ? lastPlayback : null;

  useEffect(() => {
    let active = true;
    setLastPlayback(null);
    if (auth.status === "authenticated" && auth.user && subjectId) {
      void getLastSubjectPlayback(auth.client, auth.user.id, subjectId)
        .then((record) => { if (active) setLastPlayback(record); })
        .catch(() => { if (active) setLastPlayback(null); });
    }
    return () => { active = false; };
  }, [auth.client, auth.status, auth.user?.id, subjectId]);

  useEffect(() => {
    let active = true;
    sourceSearchRequestRef.current += 1;
    setSheet(null);
    setPlaybackIntent(null);
    setSourceGroups([]);
    setSourceStatus("idle");
    setSourceLoadingIds(new Set());
    setSelectedSourceId("");
    setStatusMessage(null);
    setFollowPending(false);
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
    if (state.status !== "success" || auth.status !== "authenticated" || !auth.user || followPending) {
      return;
    }
    if (userState.follow?.status === nextStatus) {
      setSheet(null);
      return;
    }

    const previousFollow = userState.follow;
    setFollowPending(true);
    setUserState((current) => ({
      ...current,
      follow: current.follow ? { ...current.follow, status: nextStatus } : { status: nextStatus }
    }));
    setSheet(null);
    setStatusMessage(null);
    try {
      await saveFollowedSubject(auth.client, auth.user.id, state.data, nextStatus);
      requestFollowingRefresh();
    } catch {
      if (currentSubjectId.current === state.data.id) {
        setUserState((current) => ({ ...current, follow: previousFollow }));
        setStatusMessage("更新追番状态失败，已恢复原状态，请重试");
        setSheet({ type: "follow" });
      }
    } finally {
      if (currentSubjectId.current === state.data.id) setFollowPending(false);
    }
  }

  async function cancelFollow() {
    if (state.status !== "success" || auth.status !== "authenticated" || !auth.user || followPending) {
      return;
    }

    const previousFollow = userState.follow;
    setFollowPending(true);
    setUserState((current) => ({ ...current, follow: null }));
    setSheet(null);
    setStatusMessage(null);
    try {
      await cancelFollowedSubject(auth.client, auth.user.id, state.data.id);
      requestFollowingRefresh();
    } catch {
      if (currentSubjectId.current === state.data.id) {
        setUserState((current) => ({ ...current, follow: previousFollow }));
        setStatusMessage("取消追番失败，已恢复原状态，请重试");
        setSheet({ type: "follow" });
      }
    } finally {
      if (currentSubjectId.current === state.data.id) setFollowPending(false);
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
    return episodes.find((episode) => episode.id === lastUserPlayback?.episode_id)
      ?? episodes.find((episode) => episode.id === userState.latestWatchedEpisodeId) ?? episodes[0] ?? null;
  }

  function openSourcePicker(episode?: Episode) {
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
    const requestId = sourceSearchRequestRef.current + 1;
    sourceSearchRequestRef.current = requestId;
    const sourceIds = VIDEO_SOURCE_CATALOG.map(({ sourceId }) => sourceId);
    setSourceGroups(emptySourceGroups());
    setSourceLoadingIds(new Set(sourceIds));
    setSelectedSourceId(sourceIds.find((source) => source === lastUserPlayback?.source_id) ?? sourceIds[0] ?? "");
    setSourceStatus("success");
    setStatusMessage(null);

    void Promise.all(
      VIDEO_SOURCE_CATALOG.map(async ({ sourceId }) => {
        try {
          const [group] = await searchVideoResources(state.data.title, state.data.originalTitle, sourceId);
          if (sourceSearchRequestRef.current !== requestId || !group) return;
          setSourceGroups((current) => current.map((item) => (item.sourceId === sourceId ? group : item)));
        } catch {
          if (sourceSearchRequestRef.current !== requestId) return;
          setSourceGroups((current) =>
            current.map((item) =>
              item.sourceId === sourceId
                ? { ...item, status: "error", message: "片源搜索失败，请稍后重试。" }
                : item
            )
          );
        } finally {
          if (sourceSearchRequestRef.current === requestId) {
            setSourceLoadingIds((current) => {
              const next = new Set(current);
              next.delete(sourceId);
              return next;
            });
          }
        }
      })
    );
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
    sourceSearchRequestRef.current += 1;
    setPlaybackIntent(null);
    setSourceGroups([]);
    setSourceStatus("idle");
    setSourceLoadingIds(new Set());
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
        <button type="button" className="secondary-action" onClick={() => setRetryCount((value) => value + 1)}>重试</button>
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
  const latestEpisode = latestAiredEpisode(episodes);
  const episodeUpdateLabel =
    anime.airing?.status === "upcoming"
      ? "尚未开播"
      : latestEpisode !== null
        ? `更新至第 ${latestEpisode} 集`
        : "更新集数未知";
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
            ? "追番状态：看过"
            : "追番";
  const selectedEpisode = sheet?.type === "episode" ? sheet.episode : null;
  const selectedEpisodeWatched = selectedEpisode ? userState.watchedEpisodeIds.has(selectedEpisode.id) : false;
  const selectedEpisodeCount = selectedEpisodeIds.size;
  const activeSourceGroup = sourceGroups.find((group) => group.sourceId === selectedSourceId) ?? sourceGroups[0] ?? null;
  const activeSourceRecommendation = activeSourceGroup ? sourceRecommendation(activeSourceGroup.sourceId) : null;
  const activeSourceLoading = activeSourceGroup ? sourceLoadingIds.has(activeSourceGroup.sourceId) : false;

  return (
    <main className={`page-stack subject-page${isSelectingEpisodes ? " selecting-episodes" : ""}`}>
      {backButton}
      <section className="subject-hero">
        <div className="subject-cover">
          {anime.cover ? <img src={bangumiImageUrl(anime.cover)} alt={anime.title} /> : <span>暂无封面</span>}
        </div>
        <div className="subject-info">
          <h1>{anime.title}</h1>
          {anime.originalTitle && anime.originalTitle !== anime.title ? <p>{anime.originalTitle}</p> : null}
          <div className="subject-meta">
            <span>评分 {anime.score != null ? anime.score.toFixed(1) : "暂无"}</span>
            <span>排名 {anime.rank ?? "暂无"}</span>
            <span>热度 {anime.heat ?? 0}</span>
          </div>
          <div className="airing-panel" aria-label="播出信息">
            <span className="episode-update-badge" title="根据 Bangumi 剧集播出日期统计">{episodeUpdateLabel}</span>
            {anime.airing?.firstAirDate ? <span>首播 {anime.airing.firstAirDate}</span> : null}
            {updateLabel ? <span>{updateLabel}</span> : null}
            {anime.airing ? <span>状态 {airingStatusLabel(anime.airing.status)}</span> : null}
          </div>
          <SubjectSummary key={anime.id} summary={summary} />
          {anime.dataSource?.subject === "cache" ? <p className="detail-note">正在显示最近一次成功加载的番剧资料。</p> : null}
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
            disabled={!episodes.length}
            onClick={isSelectingEpisodes ? closeEpisodeSelection : openEpisodeSelection}
          >
            {isSelectingEpisodes ? "完成" : "多选"}
          </button>
        </div>
        <p className="detail-note">{totalEpisodes ? `目前共有 ${totalEpisodes} 集` : "目前集数未知"}</p>
        {anime.dataSource?.episodes === "cache" ? <p className="detail-note">正在显示最近一次成功加载的集数，更新可能延迟。</p> : null}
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
        ) : anime.episodesUnavailable ? (
          <div role="status">
            <p className="empty-detail">集数暂时无法加载，番剧资料仍可浏览。</p>
            <button type="button" className="secondary-action" onClick={() => setRetryCount((value) => value + 1)}>重新加载集数</button>
          </div>
        ) : (
          <p className="empty-detail">暂无集数信息</p>
        )}
      </section>

      {tags.length ? (
        <section className="detail-section">
          <div className="subject-tags-heading">
            <h2>标签</h2>
            <button type="button" className="secondary-action" onClick={() => setSearchTag("")}>多选标签</button>
          </div>
          <div className="tag-list">
            {tags.map((tag) => (
              <button type="button" key={tag} aria-label={`搜索标签 ${tag}`} onClick={() => setSearchTag(tag)}>{tag}</button>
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
                {character.image ? <img src={bangumiImageUrl(character.image)} alt={character.name} /> : null}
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
                {member.image ? <img src={bangumiImageUrl(member.image)} alt={member.name} /> : null}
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
          <span>已选 {selectedEpisodeCount} 集</span>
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

      {sheet?.type === "follow" ? (
        <FollowStatusSheet
          status={followStatus}
          error={statusMessage}
          pending={followPending}
          onSelect={(status) => void updateFollowStatus(status)}
          onCancel={() => void cancelFollow()}
          onClose={() => { setSheet(null); setStatusMessage(null); }}
        />
      ) : sheet ? (
        <div className="sheet-backdrop" onClick={handleSheetBackdropClick}>
          <div className="bottom-sheet" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            {statusMessage ? (
              <p className="subject-status-message" role="status">
                {statusMessage}
              </p>
            ) : null}
            {selectedEpisode ? (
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

      {searchTag !== null ? <TagSearchDialog tags={tags} initialTag={searchTag} onClose={closeTagSearch} onConfirm={(selectedTags) => {
        const params = new URLSearchParams({ sort: "heat", order: "desc" });
        for (const tag of selectedTags) params.append("tag", tag);
        navigate(`/search?${params}`);
      }} /> : null}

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
                        <strong>{sourceLoadingIds.has(group.sourceId) ? "…" : group.results.length}</strong>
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
                        <SourceResourceButton key={`${resource.sourceId}:${resource.id}`} resource={resource}
                          preferred={resource.sourceId === lastUserPlayback?.source_id && resource.detailUrl === lastUserPlayback?.detail_url}
                          episode={playbackIntent.episode} subjectEpisodes={anime.episodes} onSelect={startPlaybackWithResource} />
                      ))
                    ) : (
                      <p className="source-picker-message">
                        {activeSourceLoading ? "正在搜索该视频源..." : activeSourceGroup.message ?? "该视频源暂未搜索到匹配资源。"}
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
