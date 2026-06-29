import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "../contexts/AuthContext";
import { UserPage } from "./UserPage";

vi.mock("../contexts/AuthContext", () => ({
  useAuth: vi.fn()
}));

const useAuthMock = vi.mocked(useAuth);

function createAuthMock() {
  return {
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
}

function renderUserPage() {
  const auth = createAuthMock();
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
});
