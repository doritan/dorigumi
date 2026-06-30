import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from "react";
import type { User } from "@supabase/supabase-js";
import {
  loginWithUsername,
  registerWithUsername,
  resetPasswordWithInvite,
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput
} from "../lib/auth/authService";
import {
  createBrowserSupabaseClient,
  type AppSupabaseClient
} from "../lib/supabase/client";

export type Profile = {
  user_id: string;
  username: string;
  is_admin: boolean;
};

export type AuthStatus = "loading" | "authenticated" | "anonymous";

export type SignInInput = LoginInput & {
  rememberMe: boolean;
};

export type RegisterWithRememberInput = RegisterInput & {
  rememberMe?: boolean;
};

type ResolvedAuthState = {
  status: AuthStatus;
  user: User | null;
  profile: Profile | null;
};

type AuthContextValue = ResolvedAuthState & {
  client: AppSupabaseClient;
  signIn: (input: SignInInput) => Promise<void>;
  register: (input: RegisterWithRememberInput) => Promise<void>;
  resetPassword: (input: ResetPasswordInput) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

async function loadProfile(client: AppSupabaseClient, userId: string): Promise<Profile | null> {
  const { data, error } = await client
    .from("profiles")
    .select("user_id, username, is_admin")
    .eq("user_id", userId)
    .maybeSingle<Profile>();

  if (error) {
    throw error;
  }

  return data;
}

async function loadProfileOrNull(client: AppSupabaseClient, userId: string): Promise<Profile | null> {
  try {
    return await loadProfile(client, userId);
  } catch {
    return null;
  }
}

async function resolveAuthState(client: AppSupabaseClient, nextUser: User | null): Promise<ResolvedAuthState> {
  if (!nextUser) {
    return {
      status: "anonymous",
      user: null,
      profile: null
    };
  }

  return {
    status: "authenticated",
    user: nextUser,
    profile: await loadProfileOrNull(client, nextUser.id)
  };
}

function createAnonymousSupabaseClient(): AppSupabaseClient {
  return {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      getUser: async () => ({ data: { user: null }, error: null }),
      onAuthStateChange: () => ({
        data: {
          subscription: {
            unsubscribe: () => undefined
          }
        }
      }),
      signOut: async () => ({ error: null })
    },
    from: () => {
      throw new Error("Supabase 环境变量未配置");
    }
  } as unknown as AppSupabaseClient;
}

function createInitialSupabaseClient(): AppSupabaseClient {
  try {
    return createBrowserSupabaseClient(true);
  } catch {
    return createAnonymousSupabaseClient();
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [client, setClient] = useState(createInitialSupabaseClient);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  const applyAuthState = useCallback((nextState: ResolvedAuthState) => {
    setStatus(nextState.status);
    setUser(nextState.user);
    setProfile(nextState.profile);
  }, []);

  useEffect(() => {
    let active = true;

    async function initializeAuthState() {
      setStatus("loading");
      const { data, error } = await client.auth.getSession();
      if (!active) return;

      const nextState = await resolveAuthState(client, error ? null : data.session?.user ?? null);
      if (active) {
        applyAuthState(nextState);
      }
    }

    const {
      data: { subscription }
    } = client.auth.onAuthStateChange((_event, session) => {
      void (async () => {
        const nextState = await resolveAuthState(client, session?.user ?? null);
        if (active) {
          applyAuthState(nextState);
        }
      })();
    });

    void initializeAuthState();

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [applyAuthState, client]);

  const signIn = useCallback(
    async ({ rememberMe, ...input }: SignInInput) => {
      const nextClient = createBrowserSupabaseClient(rememberMe);
      const authData = await loginWithUsername(nextClient, input);
      const nextUser = authData.user ?? authData.session?.user ?? null;
      setClient(nextClient);
      applyAuthState(await resolveAuthState(nextClient, nextUser));
    },
    [applyAuthState]
  );

  const register = useCallback(
    async ({ rememberMe = true, ...input }: RegisterWithRememberInput) => {
      const nextClient = createBrowserSupabaseClient(rememberMe);
      const nextUser = await registerWithUsername(nextClient, input);
      setClient(nextClient);
      applyAuthState(await resolveAuthState(nextClient, nextUser));
    },
    [applyAuthState]
  );

  const resetPassword = useCallback((input: ResetPasswordInput) => resetPasswordWithInvite(input), []);

  const signOut = useCallback(async () => {
    const { error } = await client.auth.signOut();
    applyAuthState({
      status: "anonymous",
      user: null,
      profile: null
    });

    if (error) {
      throw error;
    }
  }, [applyAuthState, client]);

  const refreshProfile = useCallback(async () => {
    setStatus("loading");
    const { data, error } = await client.auth.getUser();
    applyAuthState(await resolveAuthState(client, error ? null : data.user));
  }, [applyAuthState, client]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      profile,
      client,
      signIn,
      register,
      resetPassword,
      signOut,
      refreshProfile
    }),
    [client, profile, refreshProfile, register, resetPassword, signIn, signOut, status, user]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }

  return context;
}
