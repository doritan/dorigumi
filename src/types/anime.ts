export type SortMode = "match" | "heat" | "score";
export type SortOrder = "desc" | "asc";

export const ANIME_PLATFORMS = ["TV", "WEB", "OVA", "剧场版", "动态漫画", "其他"] as const;
export type AnimePlatform = typeof ANIME_PLATFORMS[number];

export type CatalogPage = {
  data: AnimeCard[];
  total: number | null;
  offset: number;
  nextOffset: number;
  hasMore: boolean;
  source: "catalog" | "search";
  updatedAt: number;
};

export type AiringStatus = "upcoming" | "airing" | "completed" | "unknown";

export type AiringInfo = {
  firstAirDate?: string;
  weekday?: number;
  weekdayLabel?: string;
  time?: string;
  status: AiringStatus;
};

export type AnimeCard = {
  id: number;
  title: string;
  originalTitle: string;
  cover: string;
  date?: string;
  platform?: string;
  score?: number;
  rank?: number;
  heat?: number;
  summary?: string;
  summaryOriginal?: string;
  tags: string[];
};

export type Episode = {
  id: number;
  sort: number;
  // Bangumi's season-local number can differ from the displayed continuous sort.
  ep?: number;
  name: string;
  nameCn?: string;
  airdate?: string;
};

export type CharacterPreview = {
  id: number;
  name: string;
  relation?: string;
  image?: string;
};

export type StaffPreview = {
  id: number;
  name: string;
  relation?: string;
  image?: string;
  career?: string[];
};

export type AnimeDetail = AnimeCard & {
  episodesUnavailable?: boolean;
  dataSource?: {
    subject: "primary" | "fallback" | "cache";
    episodes: "primary" | "fallback" | "cache" | "unavailable";
  };
  totalEpisodes?: number;
  episodes: Episode[];
  characters: CharacterPreview[];
  staff?: StaffPreview[];
  airing?: AiringInfo;
  collection?: {
    wish: number;
    doing: number;
    collect: number;
    onHold: number;
    dropped: number;
  };
};

export type ScheduleDay = {
  weekday: {
    id: number;
    cn: string;
    en?: string;
    ja?: string;
  };
  items: AnimeCard[];
};
