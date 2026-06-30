import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "../contexts/AuthContext";
import { AppShell } from "./AppShell";

vi.mock("../contexts/AuthContext", () => ({
  useAuth: vi.fn()
}));

const useAuthMock = vi.mocked(useAuth);

describe("AppShell", () => {
  beforeEach(() => {
    useAuthMock.mockReturnValue({
      status: "authenticated",
      user: { id: "user-1" },
      profile: null,
      client: {},
      signIn: vi.fn(),
      register: vi.fn(),
      resetPassword: vi.fn(),
      signOut: vi.fn(),
      refreshProfile: vi.fn()
    } as unknown as ReturnType<typeof useAuth>);
  });

  it("shows the configured circular profile image for authenticated users", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<p>Home</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );

    const avatar = screen.getByRole("img", { name: "用户头像" });
    expect(avatar).toHaveAttribute("src", "/profilepic.jpg");
    expect(screen.getByRole("button", { name: "用户已登录" })).toContainElement(avatar);
  });

  it("keeps the header on playback pages while hiding search and user actions", () => {
    render(
      <MemoryRouter initialEntries={["/watch/42/1"]}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/watch/:subjectId/:episodeId" element={<p>Watch</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByRole("button", { name: "返回推荐页" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "搜索番剧" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "用户已登录" })).not.toBeInTheDocument();
  });
});
