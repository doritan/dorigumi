export const MAX_IMAGE_SEARCH_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_SEARCH_REQUEST_BYTES = MAX_IMAGE_SEARCH_BYTES + 64 * 1024;
export const IMAGE_SEARCH_TYPES = ["image/jpeg", "image/png"] as const;

export type ImageSearchCharacter = {
  originalName: string;
  nameCn: string | null;
  id: number | null;
  url: string | null;
};

export type ImageSearchSubject = {
  id: number;
  name: string;
  nameCn: string | null;
  date: string | null;
  platform: string | null;
  totalEpisodes: number | null;
  cover: string | null;
  url: string;
  characters: ImageSearchCharacter[];
};

export type ImageSearchWork = {
  name: string;
  characterNames: string[];
  notConfident: boolean;
  subjects: ImageSearchSubject[];
  matchStatus: "matched" | "unmatched" | "unavailable";
};

export type ImageSearchResult = {
  works: ImageSearchWork[];
  truncated: boolean;
};
