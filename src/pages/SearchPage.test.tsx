import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCatalogPage, searchAnime } from "../api/client";
import { SearchPage } from "./SearchPage";

vi.mock("../api/client", () => ({
  searchAnime: vi.fn(),
  getCatalogPage: vi.fn(),
  searchAnimeImage: vi.fn(),
}));

const searchAnimeMock = vi.mocked(searchAnime);
const catalogMock = vi.mocked(getCatalogPage);

function openFilters() {
  fireEvent.click(screen.getByRole("button", { name: /^筛选/ }));
}

function SearchHistory() {
  const navigate = useNavigate();
  const location = useLocation();
  return <><output aria-label="当前搜索网址">{location.search}</output>
    <button onClick={() => navigate(-1)}>后退</button>
    <button onClick={() => navigate(1)}>前进</button></>;
}

describe("SearchPage", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    searchAnimeMock.mockReset();
    catalogMock.mockReset();
    catalogMock.mockResolvedValue({ data: [], total: 0, offset: 0, nextOffset: 0, hasMore: false, source: "catalog", updatedAt: 1 });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("hides filters by default and closes them with focus returned to the toggle", () => {
    render(<MemoryRouter><SearchPage /></MemoryRouter>);
    const toggle = screen.getByRole("button", { name: "筛选" });
    const panel = document.getElementById(toggle.getAttribute("aria-controls")!);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(panel).not.toBeVisible();
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
    openFilters();
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(panel).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "关闭筛选" }));
    expect(panel).not.toBeVisible();
    expect(toggle).toHaveFocus();
    expect(catalogMock).not.toHaveBeenCalled();
    expect(searchAnimeMock).not.toHaveBeenCalled();
  });

  it("keeps shared filters active and removable while the panel is collapsed", async () => {
    render(<MemoryRouter initialEntries={["/search?q=测试&tag=科幻&platform=TV&minScore=7.5"]}><SearchPage /><SearchHistory /></MemoryRouter>);
    await waitFor(() => expect(catalogMock).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("button", { name: /^筛选/ })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: /^筛选/ })).toHaveTextContent("3");
    expect(screen.queryByRole("group", { name: "题材类型" })).not.toBeInTheDocument();
    expect(screen.getByText("已选题材：科幻")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "清除题材 科幻" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "heat", order: "desc", tags: [], platform: "TV", q: "测试", minScore: 7.5 }, expect.any(AbortSignal)));
    expect(screen.getByRole("button", { name: /^筛选/ })).toHaveTextContent("2");
    expect(screen.getByRole("button", { name: /^筛选/ })).toHaveAttribute("aria-expanded", "false");
  });

  it("preserves unapplied score and tag drafts across closing and reopening without refetching", async () => {
    render(<MemoryRouter initialEntries={["/search?tag=科幻&minScore=7"]}><SearchPage /></MemoryRouter>);
    await waitFor(() => expect(catalogMock).toHaveBeenCalledTimes(1));
    openFilters();
    fireEvent.click(screen.getByRole("button", { name: "精确输入评分" }));
    fireEvent.change(screen.getByLabelText("评分下界"), { target: { value: "8" } });
    fireEvent.change(screen.getByLabelText("添加标签"), { target: { value: "原创" } });
    fireEvent.keyDown(screen.getByLabelText("添加标签"), { key: "Escape" });
    expect(screen.getByRole("button", { name: /^筛选/ })).toHaveFocus();
    expect(screen.getByLabelText("评分下界")).not.toBeVisible();
    openFilters();
    expect(screen.getByLabelText("评分下界")).toHaveValue(8);
    expect(screen.getByLabelText("添加标签")).toHaveValue("原创");
    expect(catalogMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: /^收起筛选/ }));
    expect(screen.getByText("评分：7～10 分")).toBeVisible();
  });

  it("offers a correction action for an invalid score link while filters stay hidden", () => {
    render(<MemoryRouter initialEntries={["/search?minScore=9&maxScore=7"]}><SearchPage /></MemoryRouter>);
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.getByRole("button", { name: /^筛选/ })).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(screen.getByRole("button", { name: "修改评分" }));
    expect(screen.getByLabelText("评分下界")).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("评分下界不能高于上界");
    expect(catalogMock).not.toHaveBeenCalled();
  });

  it("keeps slider changes local until apply and preserves them when sorting", async () => {
    render(<MemoryRouter initialEntries={["/search?tag=科幻&platform=TV&minScore=7.5&maxScore=8.5"]}><SearchPage /></MemoryRouter>);
    openFilters();
    await waitFor(() => expect(catalogMock).toHaveBeenCalledTimes(1));
    const lower = screen.getByRole("slider", { name: "拖动评分下界" });
    lower.focus();
    fireEvent.keyDown(lower, { key: "ArrowRight" });
    expect(lower).toHaveAttribute("aria-valuenow", "7.6");
    expect(catalogMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "应用区间" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "heat", order: "desc", tags: ["科幻"], platform: "TV", q: "", minScore: 7.6, maxScore: 8.5 }, expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("button", { name: "排序 热度 从高到低" }));
    fireEvent.click(screen.getByRole("option", { name: "评分" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "score", order: "desc", tags: ["科幻"], platform: "TV", q: "", minScore: 7.6, maxScore: 8.5 }, expect.any(AbortSignal)));
  });

  it("applies score drafts with the keyword, keeps the range while sorting, and restores it through history", async () => {
    render(<MemoryRouter initialEntries={["/search?tag=科幻&platform=TV"]}><SearchPage /><SearchHistory /></MemoryRouter>);
    openFilters();
    await waitFor(() => expect(catalogMock).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("搜索番剧"), { target: { value: " 测试 " } });
    fireEvent.change(screen.getByLabelText("评分下界"), { target: { value: "7.5" } });
    fireEvent.change(screen.getByLabelText("评分上界"), { target: { value: "8.5" } });
    expect(catalogMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "应用区间" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "heat", order: "desc", tags: ["科幻"], platform: "TV", q: "测试", minScore: 7.5, maxScore: 8.5 }, expect.any(AbortSignal)));
    expect(screen.getByText("评分：7.5～8.5 分")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "排序 热度 从高到低" }));
    fireEvent.click(screen.getByRole("option", { name: "评分" }));
    fireEvent.click(screen.getByRole("button", { name: "排序 评分 从高到低" }));
    fireEvent.click(screen.getByRole("option", { name: "评分 从高到低" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "score", order: "asc", tags: ["科幻"], platform: "TV", q: "测试", minScore: 7.5, maxScore: 8.5 }, expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("button", { name: "清除评分区间" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "score", order: "asc", tags: ["科幻"], platform: "TV", q: "测试" }, expect.any(AbortSignal)));
    expect(screen.getByLabelText("评分下界")).toHaveValue(null);
    fireEvent.click(screen.getByRole("button", { name: "后退" }));
    await waitFor(() => expect(screen.getByLabelText("评分下界")).toHaveValue(7.5));
    expect(screen.getByLabelText("评分上界")).toHaveValue(8.5);
  });

  it("browses with a single score bound and resets all filters without losing sort or keyword", async () => {
    searchAnimeMock.mockResolvedValue([]);
    render(<MemoryRouter initialEntries={["/search?minScore=0&maxScore=8.5&q=测试&sort=heat&order=asc"]}><SearchPage /><SearchHistory /></MemoryRouter>);
    openFilters();
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "heat", order: "asc", tags: [], platform: "", q: "测试", minScore: 0, maxScore: 8.5 }, expect.any(AbortSignal)));
    fireEvent.change(screen.getByLabelText("评分下界"), { target: { value: "" } });
    fireEvent.submit(screen.getByRole("form", { name: "评分区间" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "heat", order: "asc", tags: [], platform: "", q: "测试", maxScore: 8.5 }, expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("button", { name: "重置筛选" }));
    await waitFor(() => expect(searchAnimeMock).toHaveBeenLastCalledWith("测试", "heat", "asc"));
    expect(screen.getByLabelText("评分上界")).toHaveValue(null);
    expect(screen.getByLabelText("当前搜索网址").textContent).not.toContain("Score");
  });

  it("rejects reversed and out-of-range score drafts without changing applied results", async () => {
    render(<MemoryRouter initialEntries={["/search?tag=科幻"]}><SearchPage /></MemoryRouter>);
    openFilters();
    await waitFor(() => expect(catalogMock).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("评分下界"), { target: { value: "9" } });
    fireEvent.change(screen.getByLabelText("评分上界"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "应用区间" }));
    expect(screen.getByRole("alert")).toHaveTextContent("评分下界不能高于上界");
    expect(catalogMock).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText("评分上界"), { target: { value: "11" } });
    fireEvent.click(screen.getByRole("button", { name: "应用区间" }));
    expect(screen.getByRole("alert")).toHaveTextContent("评分请输入 0～10 之间的数字");
    expect(catalogMock).toHaveBeenCalledTimes(1);
  });

  it("shows invalid shared score bounds without silently fetching unfiltered results", () => {
    render(<MemoryRouter initialEntries={["/search?minScore=9&maxScore=7"]}><SearchPage /></MemoryRouter>);
    expect(screen.getByRole("alert")).toHaveTextContent("评分下界不能高于上界");
    expect(catalogMock).not.toHaveBeenCalled();
    expect(searchAnimeMock).not.toHaveBeenCalled();
  });

  it("searches when Enter is pressed in the query input", async () => {
    searchAnimeMock.mockResolvedValue([]);

    render(
      <MemoryRouter>
        <SearchPage />
      </MemoryRouter>,
    );

    const input = screen.getByLabelText("搜索番剧");
    fireEvent.change(input, { target: { value: "芙莉莲" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(searchAnimeMock).toHaveBeenCalledWith("芙莉莲", "match", "desc");
    });
    expect(await screen.findByText("暂无结果")).toBeInTheDocument();
  });

  it("searches from the visible submit button", async () => {
    searchAnimeMock.mockResolvedValue([]);

    render(<MemoryRouter><SearchPage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("搜索番剧"), { target: { value: "芙莉莲" } });
    fireEvent.click(screen.getByRole("button", { name: "搜索" }));

    await waitFor(() => expect(searchAnimeMock).toHaveBeenCalledWith("芙莉莲", "match", "desc"));
  });

  it("loads an exact tag with default descending heat and supports clearing it", async () => {
    vi.mocked(getCatalogPage).mockResolvedValue({ data: [], total: 0, offset: 0, nextOffset: 0, hasMore: false, source: "catalog", updatedAt: 1 });
    render(<MemoryRouter initialEntries={["/search?tag=%E7%A7%91%E5%B9%BB"]}><SearchPage /></MemoryRouter>);
    openFilters();
    expect(await screen.findByText("科幻")).toBeInTheDocument();
    await waitFor(() => expect(getCatalogPage).toHaveBeenCalledWith(
      { sort: "heat", order: "desc", tags: ["科幻"], platform: "", q: "" }, expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("button", { name: "排序 热度 从高到低" }));
    expect(screen.queryByRole("option", { name: /匹配程度/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: "热度 从高到低" }));
    await waitFor(() => expect(getCatalogPage).toHaveBeenLastCalledWith(
      { sort: "heat", order: "asc", tags: ["科幻"], platform: "", q: "" }, expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("button", { name: "清除题材 科幻" }));
    expect(screen.getByRole("button", { name: "科幻" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("heading", { name: "搜索番剧" })).toBeInTheDocument();
  });

  it("browses by genre and platform without requiring a keyword", async () => {
    render(<MemoryRouter><SearchPage /><SearchHistory /></MemoryRouter>);
    openFilters();
    fireEvent.click(screen.getByRole("button", { name: "科幻" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "heat", order: "desc", tags: ["科幻"], platform: "", q: "" }, expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("button", { name: "剧场版" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "heat", order: "desc", tags: ["科幻"], platform: "剧场版", q: "" }, expect.any(AbortSignal)));
    expect(screen.getByRole("button", { name: "科幻" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "剧场版" })).toHaveAttribute("aria-pressed", "true");
    const url = new URLSearchParams(screen.getByLabelText("当前搜索网址").textContent ?? "");
    expect(url.get("tag")).toBe("科幻");
    expect(url.get("platform")).toBe("剧场版");
    expect(searchAnimeMock).not.toHaveBeenCalled();
  });

  it("adds multiple genres and removes one while preserving the others and the platform", async () => {
    render(<MemoryRouter initialEntries={["/search?platform=TV&q=测试&sort=score&order=asc"]}><SearchPage /><SearchHistory /></MemoryRouter>);
    openFilters();
    fireEvent.click(screen.getByRole("button", { name: "科幻" }));
    fireEvent.click(screen.getByRole("button", { name: "悬疑" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "score", order: "asc", tags: ["科幻", "悬疑"], platform: "TV", q: "测试" }, expect.any(AbortSignal)));
    expect(new URLSearchParams(screen.getByLabelText("当前搜索网址").textContent ?? "").getAll("tag")).toEqual(["科幻", "悬疑"]);
    fireEvent.click(screen.getByRole("button", { name: "清除题材 科幻" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "score", order: "asc", tags: ["悬疑"], platform: "TV", q: "测试" }, expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("button", { name: "悬疑" }));
    expect(screen.getByRole("button", { name: "悬疑" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "后退" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "悬疑" })).toHaveAttribute("aria-pressed", "true"));
    fireEvent.click(screen.getByRole("button", { name: "后退" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "科幻" })).toHaveAttribute("aria-pressed", "true"));
  });

  it("adds exact custom tags, prevents duplicates and empty entries, and waits for IME confirmation", async () => {
    render(<MemoryRouter initialEntries={["/search?tag=科幻&platform=TV"]}><SearchPage /><SearchHistory /></MemoryRouter>);
    openFilters();
    await waitFor(() => expect(catalogMock).toHaveBeenCalledTimes(1));
    const input = screen.getByLabelText("添加标签");
    const add = screen.getByRole("button", { name: "添加标签" });
    expect(add).toBeDisabled();
    fireEvent.change(input, { target: { value: " 漫画改 & 原创 " } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(catalogMock).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "heat", order: "desc", tags: ["科幻", "漫画改 & 原创"], platform: "TV", q: "" }, expect.any(AbortSignal)));
    expect(input).toHaveValue("");
    fireEvent.change(input, { target: { value: " 科幻 " } });
    fireEvent.click(add);
    expect(screen.getByText("标签「科幻」已添加")).toBeInTheDocument();
    expect(catalogMock).toHaveBeenCalledTimes(2);
    expect(new URLSearchParams(screen.getByLabelText("当前搜索网址").textContent ?? "").getAll("tag")).toEqual(["科幻", "漫画改 & 原创"]);
    fireEvent.change(input, { target: { value: " " } });
    expect(add).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "清除标签 漫画改 & 原创" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "heat", order: "desc", tags: ["科幻"], platform: "TV", q: "" }, expect.any(AbortSignal)));
  });

  it("restores repeated tags, normalizes duplicates, and does not refetch when typing drafts", async () => {
    render(<MemoryRouter initialEntries={["/search?tag=科幻&tag=悬疑&tag=漫画改&tag=科幻&tag=%20&platform=TV&q=测试"]}><SearchPage /></MemoryRouter>);
    openFilters();
    await waitFor(() => expect(catalogMock).toHaveBeenCalledTimes(1));
    expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "heat", order: "desc", tags: ["科幻", "悬疑", "漫画改"], platform: "TV", q: "测试" }, expect.any(AbortSignal));
    expect(screen.getByRole("button", { name: "科幻" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "悬疑" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(screen.getByLabelText("添加标签"), { target: { value: "原创" } });
    fireEvent.change(screen.getByLabelText("搜索番剧"), { target: { value: "未提交" } });
    expect(catalogMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "清除标签 漫画改" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "heat", order: "desc", tags: ["科幻", "悬疑"], platform: "TV", q: "测试" }, expect.any(AbortSignal)));
    fireEvent.click(within(screen.getByRole("group", { name: "题材类型" })).getByRole("button", { name: "全部" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "heat", order: "desc", tags: [], platform: "TV", q: "测试" }, expect.any(AbortSignal)));
  });

  it("combines the typed keyword with filters and preserves sorting when clearing them", async () => {
    searchAnimeMock.mockResolvedValue([]);
    render(<MemoryRouter initialEntries={["/search?sort=score&order=asc"]}><SearchPage /></MemoryRouter>);
    openFilters();
    fireEvent.change(screen.getByLabelText("搜索番剧"), { target: { value: " 芙莉莲 " } });
    fireEvent.click(screen.getByRole("button", { name: "奇幻" }));
    fireEvent.click(screen.getByRole("button", { name: "TV" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "score", order: "asc", tags: ["奇幻"], platform: "TV", q: "芙莉莲" }, expect.any(AbortSignal)));
    fireEvent.click(within(screen.getByRole("group", { name: "题材类型" })).getByRole("button", { name: "全部" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "score", order: "asc", tags: [], platform: "TV", q: "芙莉莲" }, expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("button", { name: "重置筛选" }));
    await waitFor(() => expect(searchAnimeMock).toHaveBeenLastCalledWith("芙莉莲", "score", "asc"));
    expect(screen.getByLabelText("搜索番剧")).toHaveValue("芙莉莲");
  });

  it("restores combined filters from links and browser history", async () => {
    render(<MemoryRouter initialEntries={["/search?tag=日常&platform=WEB&q=测试&sort=score&order=asc"]}>
      <SearchPage /><SearchHistory /></MemoryRouter>);
    openFilters();
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "score", order: "asc", tags: ["日常"], platform: "WEB", q: "测试" }, expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("button", { name: "OVA" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "score", order: "asc", tags: ["日常"], platform: "OVA", q: "测试" }, expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("button", { name: "后退" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "WEB" })).toHaveAttribute("aria-pressed", "true"));
    fireEvent.click(screen.getByRole("button", { name: "前进" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "OVA" })).toHaveAttribute("aria-pressed", "true"));
    fireEvent.click(screen.getByRole("button", { name: "清除播放类型 OVA" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "score", order: "asc", tags: ["日常"], platform: "", q: "测试" }, expect.any(AbortSignal)));
  });

  it("keeps arbitrary subject tags compatible with platform filtering", async () => {
    render(<MemoryRouter initialEntries={["/search?tag=漫画改&platform=TV"]}><SearchPage /></MemoryRouter>);
    expect(screen.getByText("已选标签：漫画改")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "清除标签 漫画改" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "heat", order: "desc", tags: [], platform: "TV", q: "" }, expect.any(AbortSignal)));
  });

  it("expands more genres and keeps the selected genre visible when collapsed", async () => {
    render(<MemoryRouter><SearchPage /></MemoryRouter>);
    openFilters();
    expect(screen.queryByRole("button", { name: "美食" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "更多题材" }));
    fireEvent.click(screen.getByRole("button", { name: "美食" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "heat", order: "desc", tags: ["美食"], platform: "", q: "" }, expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("button", { name: "收起题材" }));
    expect(screen.getByRole("button", { name: "美食" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "更多题材" })).toHaveAttribute("aria-expanded", "false");
  });

  it("keeps the URL's sort and direction when opening a shared search", async () => {
    searchAnimeMock.mockResolvedValue([]);
    render(<MemoryRouter initialEntries={["/search?q=测试&sort=score&order=asc"]}><SearchPage /></MemoryRouter>);
    await waitFor(() => expect(searchAnimeMock).toHaveBeenCalledWith("测试", "score", "asc"));
  });

  it("can submit the same query again", async () => {
    searchAnimeMock.mockResolvedValue([]);
    render(<MemoryRouter initialEntries={["/search?q=测试"]}><SearchPage /></MemoryRouter>);
    await waitFor(() => expect(searchAnimeMock).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "搜索" }));
    await waitFor(() => expect(searchAnimeMock).toHaveBeenCalledTimes(2));
  });

  it("does not search while the user is confirming IME composition", async () => {
    searchAnimeMock.mockResolvedValue([]);

    render(
      <MemoryRouter>
        <SearchPage />
      </MemoryRouter>,
    );

    const input = screen.getByLabelText("搜索番剧");
    fireEvent.change(input, { target: { value: "葬" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });

    expect(searchAnimeMock).not.toHaveBeenCalled();
  });

  it("clears old results when Enter is pressed with an empty query", async () => {
    searchAnimeMock.mockResolvedValueOnce([
      {
        id: 1,
        title: "旧结果",
        originalTitle: "Old",
        cover: "",
        score: 8.4,
        heat: 120,
        tags: [],
      },
    ]);

    render(
      <MemoryRouter>
        <SearchPage />
      </MemoryRouter>,
    );

    const input = screen.getByLabelText("搜索番剧");
    fireEvent.change(input, { target: { value: "旧" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByText("旧结果")).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(screen.queryByText("旧结果")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "搜索番剧" })).toBeInTheDocument();
  });
});
