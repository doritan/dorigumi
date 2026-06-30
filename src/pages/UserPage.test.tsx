import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "../contexts/AuthContext";
import { UserPage } from "./UserPage";

vi.mock("../contexts/AuthContext", () => ({
  useAuth: vi.fn()
}));

const useAuthMock = vi.mocked(useAuth);

function createAuthMock(overrides: Partial<ReturnType<typeof useAuth>> = {}) {
  const auth = {
    status: "anonymous" as const,
    user: null,
    profile: null,
    client: {},
    signIn: vi.fn().mockResolvedValue(undefined),
    register: vi.fn().mockResolvedValue(undefined),
    resetPassword: vi.fn().mockResolvedValue(undefined),
    signOut: vi.fn().mockResolvedValue(undefined),
    refreshProfile: vi.fn().mockResolvedValue(undefined)
  } as unknown as ReturnType<typeof useAuth>;

  return { ...auth, ...overrides } as ReturnType<typeof useAuth>;
}

function renderUserPage(overrides: Partial<ReturnType<typeof useAuth>> = {}) {
  const auth = createAuthMock(overrides);
  useAuthMock.mockReturnValue(auth);

  render(
    <MemoryRouter>
      <UserPage />
    </MemoryRouter>
  );

  return auth;
}

describe("UserPage", () => {
  beforeEach(() => {
    useAuthMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("submits login credentials with rememberMe after clicking remember me", async () => {
    const auth = renderUserPage();

    fireEvent.change(screen.getByLabelText("用户名"), { target: { value: "tester" } });
    fireEvent.change(screen.getByLabelText("密码"), { target: { value: "password123" } });
    fireEvent.click(screen.getByLabelText("记住我"));
    fireEvent.click(screen.getByRole("button", { name: "登录" }));

    await waitFor(() => {
      expect(auth.signIn).toHaveBeenCalledWith({
        username: "tester",
        password: "password123",
        rememberMe: true
      });
    });
  });

  it("shows username and password requirements in the auth form", () => {
    renderUserPage();

    expect(screen.getByText("用户名仅支持英文、数字、下划线和短横线；密码至少 8 位")).toBeInTheDocument();
  });

  it("prevents registration with mismatched passwords", async () => {
    const auth = renderUserPage();

    fireEvent.click(screen.getByRole("tab", { name: "注册账号" }));
    fireEvent.change(screen.getByLabelText("用户名"), { target: { value: "tester" } });
    fireEvent.change(screen.getByLabelText("密码"), { target: { value: "password123" } });
    fireEvent.change(screen.getByLabelText("确认密码"), { target: { value: "password456" } });
    fireEvent.change(screen.getByLabelText("邀请码"), { target: { value: "1145141919810" } });
    fireEvent.click(screen.getByRole("button", { name: "注册" }));

    expect(auth.register).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("两次输入的密码不一致");
  });

  it("submits registration with a dynamic invite code", async () => {
    const auth = renderUserPage();

    fireEvent.click(screen.getByRole("tab", { name: "注册账号" }));
    fireEvent.change(screen.getByLabelText("用户名"), { target: { value: "tester" } });
    fireEvent.change(screen.getByLabelText("密码"), { target: { value: "password123" } });
    fireEvent.change(screen.getByLabelText("确认密码"), { target: { value: "password123" } });
    fireEvent.change(screen.getByLabelText("邀请码"), { target: { value: "invite-code-123" } });
    fireEvent.click(screen.getByRole("button", { name: "注册" }));

    await waitFor(() => {
      expect(auth.register).toHaveBeenCalledWith({
        username: "tester",
        password: "password123",
        confirmPassword: "password123",
        inviteCode: "invite-code-123",
        rememberMe: true
      });
    });
  });

  it("submits reset password input from the reset tab", async () => {
    const auth = renderUserPage();

    fireEvent.click(screen.getByRole("tab", { name: "忘记密码" }));
    fireEvent.change(screen.getByLabelText("用户名"), { target: { value: "tester" } });
    fireEvent.change(screen.getByLabelText("邀请码"), { target: { value: "1145141919810" } });
    fireEvent.change(screen.getByLabelText("新密码"), { target: { value: "newpassword123" } });
    fireEvent.change(screen.getByLabelText("确认新密码"), { target: { value: "newpassword123" } });
    fireEvent.click(screen.getByRole("button", { name: "重置密码" }));

    await waitFor(() => {
      expect(auth.resetPassword).toHaveBeenCalledWith({
        username: "tester",
        inviteCode: "1145141919810",
        password: "newpassword123",
        confirmPassword: "newpassword123"
      });
    });
  });

  it("lets an admin generate and copy a new invite code", async () => {
    const getSession = vi.fn().mockResolvedValue({
      data: { session: { access_token: "session-token" } },
      error: null
    });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: { code: "invite-code-123", expiresAt: "2026-07-01T12:00:00.000Z" } }), {
        status: 200
      })
    );
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("fetch", fetchMock);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    renderUserPage({
      status: "authenticated",
      user: { id: "admin-user" } as ReturnType<typeof useAuth>["user"],
      profile: { user_id: "admin-user", username: "doritan", is_admin: true },
      client: { auth: { getSession } } as unknown as ReturnType<typeof useAuth>["client"]
    });

    fireEvent.click(screen.getByRole("button", { name: "生成邀请码" }));

    await waitFor(() => {
      expect(screen.getByText("invite-code-123")).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/invite-codes", {
      method: "POST",
      headers: {
        authorization: "Bearer session-token",
        "content-type": "application/json"
      }
    });

    fireEvent.click(screen.getByRole("button", { name: "复制邀请码" }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("invite-code-123");
    });
  });

  it("does not show invite generation to non-admin users", () => {
    renderUserPage({
      status: "authenticated",
      user: { id: "normal-user" } as ReturnType<typeof useAuth>["user"],
      profile: { user_id: "normal-user", username: "tester", is_admin: false }
    });

    expect(screen.queryByRole("button", { name: "生成邀请码" })).not.toBeInTheDocument();
  });
});
