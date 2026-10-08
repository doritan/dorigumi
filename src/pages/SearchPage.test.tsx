import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCatalogPage, searchAnime } from "../api/client";
import { SearchPage } from "./SearchPage";

vi.mock("../api/client", () => ({
  searchAnime: vi.fn(),
  getCatalogPage: vi.fn(),
  searchAnimeImage: vi.fn(),
}));

const searchAnimeMock = vi.mocked(searchAnime);
const catalogMock = vi.mocked(getCatalogPage);

function SearchHistory() {
  const navigate = useNavigate();
  const location = useLocation();
  return <><output aria-label="当前搜索网址">{location.search}</output>
    <button onClick={() => navigate(-1)}>后退</button>
    <button onClick={() => navigate(1)}>前进</button></>;
}

describe("SearchPage", () => {
  beforeEach(() => {
    searchAnimeMock.mockReset();
    catalogMock.mockReset();
    catalogMock.mockResolvedValue({ data: [], total: 0, offset: 0, updatedAt: 1 });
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
    vi.mocked(getCatalogPage).mockResolvedValue({ data: [], total: 0, offset: 0, updatedAt: 1 });
    render(<MemoryRouter initialEntries={["/search?tag=%E7%A7%91%E5%B9%BB"]}><SearchPage /></MemoryRouter>);
    expect(await screen.findByText("科幻")).toBeInTheDocument();
    await waitFor(() => expect(getCatalogPage).toHaveBeenCalledWith(
      { sort: "heat", order: "desc", tag: "科幻", platform: "", q: "" }, expect.any(AbortSignal), expect.any(Function)));
    fireEvent.click(screen.getByRole("button", { name: "排序 热度 从高到低" }));
    expect(screen.queryByRole("option", { name: /匹配程度/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: "热度 从高到低" }));
    await waitFor(() => expect(getCatalogPage).toHaveBeenLastCalledWith(
      { sort: "heat", order: "asc", tag: "科幻", platform: "", q: "" }, expect.any(AbortSignal), expect.any(Function)));
    fireEvent.click(screen.getByRole("button", { name: "清除题材 科幻" }));
    expect(screen.getByRole("button", { name: "科幻" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText(/输入番名，点击搜索或按回车/)).toBeInTheDocument();
  });

  it("browses by genre and platform without requiring a keyword", async () => {
    render(<MemoryRouter><SearchPage /><SearchHistory /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "科幻" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "heat", order: "desc", tag: "科幻", platform: "", q: "" }, expect.any(AbortSignal), expect.any(Function)));
    fireEvent.click(screen.getByRole("button", { name: "剧场版" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "heat", order: "desc", tag: "科幻", platform: "剧场版", q: "" }, expect.any(AbortSignal), expect.any(Function)));
    expect(screen.getByRole("button", { name: "科幻" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "剧场版" })).toHaveAttribute("aria-pressed", "true");
    const url = new URLSearchParams(screen.getByLabelText("当前搜索网址").textContent ?? "");
    expect(url.get("tag")).toBe("科幻");
    expect(url.get("platform")).toBe("剧场版");
    expect(searchAnimeMock).not.toHaveBeenCalled();
  });

  it("combines the typed keyword with filters and preserves sorting when clearing them", async () => {
    searchAnimeMock.mockResolvedValue([]);
    render(<MemoryRouter initialEntries={["/search?sort=score&order=asc"]}><SearchPage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("搜索番剧"), { target: { value: " 芙莉莲 " } });
    fireEvent.click(screen.getByRole("button", { name: "奇幻" }));
    fireEvent.click(screen.getByRole("button", { name: "TV" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "score", order: "asc", tag: "奇幻", platform: "TV", q: "芙莉莲" }, expect.any(AbortSignal), expect.any(Function)));
    fireEvent.click(within(screen.getByRole("group", { name: "题材类型" })).getByRole("button", { name: "全部" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "score", order: "asc", tag: "", platform: "TV", q: "芙莉莲" }, expect.any(AbortSignal), expect.any(Function)));
    fireEvent.click(screen.getByRole("button", { name: "重置筛选" }));
    await waitFor(() => expect(searchAnimeMock).toHaveBeenLastCalledWith("芙莉莲", "score", "asc"));
    expect(screen.getByLabelText("搜索番剧")).toHaveValue("芙莉莲");
  });

  it("restores combined filters from links and browser history", async () => {
    render(<MemoryRouter initialEntries={["/search?tag=日常&platform=WEB&q=测试&sort=score&order=asc"]}>
      <SearchPage /><SearchHistory /></MemoryRouter>);
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "score", order: "asc", tag: "日常", platform: "WEB", q: "测试" }, expect.any(AbortSignal), expect.any(Function)));
    fireEvent.click(screen.getByRole("button", { name: "OVA" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "score", order: "asc", tag: "日常", platform: "OVA", q: "测试" }, expect.any(AbortSignal), expect.any(Function)));
    fireEvent.click(screen.getByRole("button", { name: "后退" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "WEB" })).toHaveAttribute("aria-pressed", "true"));
    fireEvent.click(screen.getByRole("button", { name: "前进" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "OVA" })).toHaveAttribute("aria-pressed", "true"));
    fireEvent.click(screen.getByRole("button", { name: "清除播放类型 OVA" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "score", order: "asc", tag: "日常", platform: "", q: "测试" }, expect.any(AbortSignal), expect.any(Function)));
  });

  it("keeps arbitrary subject tags compatible with platform filtering", async () => {
    render(<MemoryRouter initialEntries={["/search?tag=漫画改&platform=TV"]}><SearchPage /></MemoryRouter>);
    expect(screen.getByText("已选标签：漫画改")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "清除标签 漫画改" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "heat", order: "desc", tag: "", platform: "TV", q: "" }, expect.any(AbortSignal), expect.any(Function)));
  });

  it("expands more genres and keeps the selected genre visible when collapsed", async () => {
    render(<MemoryRouter><SearchPage /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: "美食" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "更多题材" }));
    fireEvent.click(screen.getByRole("button", { name: "美食" }));
    await waitFor(() => expect(catalogMock).toHaveBeenLastCalledWith(
      { sort: "heat", order: "desc", tag: "美食", platform: "", q: "" }, expect.any(AbortSignal), expect.any(Function)));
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
    expect(screen.getByText(/输入番名，点击搜索或按回车/)).toBeInTheDocument();
  });
});
