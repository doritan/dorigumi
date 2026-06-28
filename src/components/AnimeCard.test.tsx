import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Location, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AnimeCard } from "./AnimeCard";

function SubjectStateProbe() {
  const location = useLocation();
  const backgroundLocation = (location.state as { backgroundLocation?: Location } | null)?.backgroundLocation;

  return <p>{backgroundLocation ? `${backgroundLocation.pathname}${backgroundLocation.search}` : "no background"}</p>;
}

describe("AnimeCard", () => {
  it("carries the current page location when opening a subject", () => {
    render(
      <MemoryRouter initialEntries={["/schedule?weekday=2"]}>
        <Routes>
          <Route
            path="/schedule"
            element={
              <AnimeCard
                anime={{
                  id: 42,
                  title: "测试番剧",
                  originalTitle: "Test",
                  cover: "",
                  score: 8,
                  heat: 100,
                  tags: []
                }}
              />
            }
          />
          <Route path="/subject/:id" element={<SubjectStateProbe />} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("link", { name: /测试番剧/ }));

    expect(screen.getByText("/schedule?weekday=2")).toBeInTheDocument();
  });
});
