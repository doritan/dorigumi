import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSubject } from "../api/client";
import { SubjectPage } from "./SubjectPage";

vi.mock("../api/client", () => ({
  getSubject: vi.fn()
}));

const getSubjectMock = vi.mocked(getSubject);

function subjectFixture() {
  return {
    id: 42,
    title: "测试番剧",
    originalTitle: "Test Anime",
    cover: "",
    score: 8.2,
    rank: 12,
    heat: 300,
    summary: "简介",
    tags: [],
    totalEpisodes: 12,
    episodes: [
      { id: 1, sort: 1, name: "Episode 1", nameCn: "第一集" },
      { id: 2, sort: 2, name: "Episode 2", nameCn: "第二集" }
    ],
    characters: []
  };
}

describe("SubjectPage", () => {
  beforeEach(() => {
    getSubjectMock.mockReset();
  });

  it("shows the total episode count above episode buttons", async () => {
    getSubjectMock.mockResolvedValue(subjectFixture());

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("测试番剧")).toBeInTheDocument();
    expect(screen.getByText("目前共有 12 集")).toBeInTheDocument();
  });

  it("returns to the previous page from the subject page button", async () => {
    getSubjectMock.mockResolvedValue({ ...subjectFixture(), episodes: [], totalEpisodes: 0 });

    render(
      <MemoryRouter
        initialEntries={[
          "/schedule?weekday=2",
          {
            pathname: "/subject/42",
            state: {
              backgroundLocation: {
                pathname: "/schedule",
                search: "?weekday=2",
                hash: "",
                state: null,
                key: "schedule"
              }
            }
          }
        ]}
        initialIndex={1}
      >
        <Routes>
          <Route path="/schedule" element={<p>时间表状态仍在</p>} />
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("测试番剧")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "返回" }));

    expect(screen.getByText("时间表状态仍在")).toBeInTheDocument();
  });
});
