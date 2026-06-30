import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { User } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppSupabaseClient } from "../lib/supabase/client";
import { createBrowserSupabaseClient } from "../lib/supabase/client";
import { AuthProvider, useAuth } from "./AuthContext";

vi.mock("../lib/supabase/client", () => ({
  createBrowserSupabaseClient: vi.fn()
}));

const createBrowserSupabaseClientMock = vi.mocked(createBrowserSupabaseClient);

type MockProfile = {
  user_id: string;
  username: string;
  is_admin: boolean;
};

function createSupabaseClientMock(options: {
  sessionUser?: User | null;
  profile?: MockProfile | null;
}) {
  const unsubscribe = vi.fn();
  const getSession = vi.fn().mockResolvedValue({
    data: {
      session: options.sessionUser ? { user: options.sessionUser } : null
    },
    error: null
  });
  const getUser = vi.fn().mockResolvedValue({
    data: { user: options.sessionUser ?? null },
    error: null
  });
  const signOut = vi.fn().mockResolvedValue({ error: null });
  const onAuthStateChange = vi.fn().mockReturnValue({
    data: { subscription: { unsubscribe } }
  });
  const maybeSingle = vi.fn().mockResolvedValue({
    data: options.profile ?? null,
    error: null
  });
  const eq = vi.fn().mockReturnValue({ maybeSingle });
  const select = vi.fn().mockReturnValue({ eq });
  const from = vi.fn().mockReturnValue({ select });

  return {
    client: {
      auth: {
        getSession,
        getUser,
        signOut,
        onAuthStateChange
      },
      from
    } as unknown as AppSupabaseClient,
    getSession,
    signOut,
    from,
    select,
    eq,
    maybeSingle,
    unsubscribe
  };
}

function AuthProbe() {
  const auth = useAuth();

  return (
    <>
      <p data-testid="status">{auth.status}</p>
      <p data-testid="user">{auth.user?.id ?? "no user"}</p>
      <p data-testid="profile">{auth.profile?.username ?? "no profile"}</p>
      <button type="button" onClick={() => void auth.signOut()}>
        Sign out
      </button>
    </>
  );
}

describe("AuthProvider", () => {
  beforeEach(() => {
    createBrowserSupabaseClientMock.mockReset();
  });

  it("initializes to anonymous when getSession returns no session", async () => {
    const supabase = createSupabaseClientMock({ sessionUser: null });
    createBrowserSupabaseClientMock.mockReturnValue(supabase.client);

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("status")).toHaveTextContent("anonymous");
    });
    expect(screen.getByTestId("user")).toHaveTextContent("no user");
    expect(screen.getByTestId("profile")).toHaveTextContent("no profile");
    expect(createBrowserSupabaseClientMock).toHaveBeenCalledWith(true);
    expect(supabase.getSession).toHaveBeenCalledOnce();
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("keeps rendering as anonymous when Supabase client configuration is unavailable", async () => {
    createBrowserSupabaseClientMock.mockImplementation(() => {
      throw new Error("Supabase environment variables are not configured");
    });

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("status")).toHaveTextContent("anonymous");
    });
    expect(screen.getByTestId("user")).toHaveTextContent("no user");
    expect(screen.getByTestId("profile")).toHaveTextContent("no profile");
  });

  it("signOut calls Supabase auth.signOut and sets anonymous state", async () => {
    const user = { id: "user-123" } as User;
    const supabase = createSupabaseClientMock({
      sessionUser: user,
      profile: { user_id: "user-123", username: "tester", is_admin: false }
    });
    createBrowserSupabaseClientMock.mockReturnValue(supabase.client);

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("status")).toHaveTextContent("authenticated");
    });
    expect(screen.getByTestId("user")).toHaveTextContent("user-123");
    expect(screen.getByTestId("profile")).toHaveTextContent("tester");
    expect(supabase.from).toHaveBeenCalledWith("profiles");
    expect(supabase.select).toHaveBeenCalledWith("user_id, username, is_admin");
    expect(supabase.eq).toHaveBeenCalledWith("user_id", "user-123");

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    await waitFor(() => {
      expect(supabase.signOut).toHaveBeenCalledOnce();
      expect(screen.getByTestId("status")).toHaveTextContent("anonymous");
    });
    expect(screen.getByTestId("user")).toHaveTextContent("no user");
    expect(screen.getByTestId("profile")).toHaveTextContent("no profile");
  });
});
