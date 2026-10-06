import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { searchAnime } from "../api/client";
import { SearchPage } from "./SearchPage";

vi.mock("../api/client", () => ({
  searchAnime: vi.fn(),
  searchAnimeImage: vi.fn(),
}));

const searchAnimeMock = vi.mocked(searchAnime);

describe("SearchPage", () => {
  beforeEach(() => {
    searchAnimeMock.mockReset();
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
      expect(searchAnimeMock).toHaveBeenCalledWith("芙莉莲", "match");
    });
    expect(await screen.findByText("暂无结果")).toBeInTheDocument();
  });

  it("searches from the visible submit button", async () => {
    searchAnimeMock.mockResolvedValue([]);

    render(<MemoryRouter><SearchPage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("搜索番剧"), { target: { value: "芙莉莲" } });
    fireEvent.click(screen.getByRole("button", { name: "搜索" }));

    await waitFor(() => expect(searchAnimeMock).toHaveBeenCalledWith("芙莉莲", "match"));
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
    expect(screen.getByText("输入番名，点击搜索或按回车")).toBeInTheDocument();
  });
});
