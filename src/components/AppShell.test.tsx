import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "../contexts/AuthContext";
import { AppShell } from "./AppShell";

vi.mock("../contexts/AuthContext", () => ({
  useAuth: vi.fn()
}));

const useAuthMock = vi.mocked(useAuth);

function readJpegSize(path: string): { width: number; height: number } {
  const data = readFileSync(path);
  let offset = 2;

  while (offset < data.length) {
    if (data[offset] !== 0xff) break;

    const marker = data[offset + 1];
    const segmentLength = data.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return {
        height: data.readUInt16BE(offset + 5),
        width: data.readUInt16BE(offset + 7)
      };
    }

    offset += 2 + segmentLength;
  }

  throw new Error("JPEG dimensions not found");
}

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
    expect(avatar).toHaveAttribute("src", "/profilepic.jpg?v=20260630-square");
    expect(screen.getByRole("button", { name: "用户已登录" })).toContainElement(avatar);
  });

  it("shows downloads between schedule and following in the main navigation", () => {
    render(
      <MemoryRouter initialEntries={["/downloads"]}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/downloads" element={<p>Downloads view</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );
    const links = screen.getByRole("navigation", { name: "主导航" }).querySelectorAll("a");
    expect(Array.from(links, (link) => link.textContent)).toEqual(["推荐", "时间表", "下载", "追番中"]);
    expect(screen.getByRole("link", { name: "下载" })).toHaveClass("active");
    expect(screen.getByText("Downloads view")).toBeInTheDocument();
  });

  it("uses a square profile image asset so the circular avatar is not distorted", () => {
    const size = readJpegSize(resolve(process.cwd(), "public/profilepic.jpg"));

    expect(size.width).toBe(size.height);
  });

  it("closes the user interface back to the page that opened it", () => {
    render(
      <MemoryRouter initialEntries={["/schedule"]}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/schedule" element={<p>Schedule</p>} />
            <Route path="/user" element={<p>User interface</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: "用户已登录" }));
    expect(screen.getByText("User interface")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "关闭用户界面" }));
    expect(screen.getByText("Schedule")).toBeInTheDocument();
  });

  it("closes a directly opened user interface to the recommendation page", () => {
    render(
      <MemoryRouter initialEntries={["/user"]}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<p>Recommendations</p>} />
            <Route path="/user" element={<p>User interface</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: "关闭用户界面" }));
    expect(screen.getByText("Recommendations")).toBeInTheDocument();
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
    expect(screen.getByText("Watch").closest(".app-shell")).toHaveClass("playback-shell");
    expect(screen.queryByRole("button", { name: "搜索番剧" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "用户已登录" })).not.toBeInTheDocument();
  });
});
