import { useState, type FormEvent } from "react";
import { useAuth } from "../contexts/AuthContext";
import { isInviteCodeValid, validatePassword } from "../lib/auth/credentials";

type AuthTab = "login" | "register" | "reset";

type FieldProps = {
  id: string;
  label: string;
  type?: string;
  value: string;
  autoComplete?: string;
  onChange: (value: string) => void;
};

const tabs: Array<{ id: AuthTab; label: string }> = [
  { id: "login", label: "登录" },
  { id: "register", label: "注册账号" },
  { id: "reset", label: "忘记密码" }
];

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return "操作失败，请稍后重试";
}

function Field({ id, label, type = "text", value, autoComplete, onChange }: FieldProps) {
  return (
    <label className="form-field" htmlFor={id}>
      <span>{label}</span>
      <input
        id={id}
        type={type}
        autoComplete={autoComplete}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

export function UserPage() {
  const auth = useAuth();
  const [activeTab, setActiveTab] = useState<AuthTab>("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  function switchTab(tab: AuthTab) {
    setActiveTab(tab);
    setMessage("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setSubmitting(true);

    try {
      if (activeTab === "login") {
        await auth.signIn({ username, password, rememberMe });
        setMessage("登录成功");
      } else if (activeTab === "register") {
        if (password !== confirmPassword) throw new Error("两次输入的密码不一致");
        const passwordResult = validatePassword(password);
        if (!passwordResult.ok) throw new Error(passwordResult.message);
        if (!isInviteCodeValid(inviteCode)) throw new Error("邀请码不正确");

        await auth.register({
          username,
          password,
          confirmPassword,
          inviteCode,
          rememberMe: true
        });
        setMessage("注册成功");
      } else {
        if (password !== confirmPassword) throw new Error("两次输入的密码不一致");
        await auth.resetPassword({ username, password, confirmPassword, inviteCode });
        setMessage("密码已重置，请登录");
        setActiveTab("login");
      }
    } catch (caughtError) {
      setMessage(getErrorMessage(caughtError));
    } finally {
      setSubmitting(false);
    }
  }

  async function signOut() {
    setMessage("");
    setSubmitting(true);
    try {
      await auth.signOut();
    } catch (caughtError) {
      setMessage(getErrorMessage(caughtError));
    } finally {
      setSubmitting(false);
    }
  }

  if (auth.status === "authenticated") {
    return (
      <main className="page-stack account-page">
        <header className="page-heading">
          <h1>用户</h1>
          <p>{auth.profile?.username ? `当前登录：${auth.profile.username}` : "已登录"}</p>
        </header>
        {message ? (
          <p className="form-message" role="alert">
            {message}
          </p>
        ) : null}
        <button type="button" className="primary-action" disabled={submitting} onClick={() => void signOut()}>
          退出登录
        </button>
      </main>
    );
  }

  return (
    <main className="page-stack account-page">
      <header className="page-heading">
        <h1>用户</h1>
        <p>登录后同步追番和已看集数</p>
      </header>

      <div className="account-tabs" role="tablist" aria-label="账号操作">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={activeTab === tab.id ? "active" : ""}
            onClick={() => switchTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <form className="account-form" onSubmit={submit}>
        <Field id={`${activeTab}-username`} label="用户名" autoComplete="username" value={username} onChange={setUsername} />
        <Field
          id={`${activeTab}-password`}
          label={activeTab === "reset" ? "新密码" : "密码"}
          type="password"
          autoComplete={activeTab === "login" ? "current-password" : "new-password"}
          value={password}
          onChange={setPassword}
        />
        {activeTab !== "login" ? (
          <Field
            id={`${activeTab}-confirm-password`}
            label={activeTab === "reset" ? "确认新密码" : "确认密码"}
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={setConfirmPassword}
          />
        ) : null}
        {activeTab !== "login" ? (
          <Field id={`${activeTab}-invite-code`} label="邀请码" value={inviteCode} onChange={setInviteCode} />
        ) : null}
        {activeTab === "login" ? (
          <label className="check-row">
            <input type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} />
            <span>记住我</span>
          </label>
        ) : null}
        {message ? (
          <p className="form-message" role="alert">
            {message}
          </p>
        ) : null}
        <button type="submit" className="primary-action" disabled={submitting}>
          {activeTab === "login" ? "登录" : activeTab === "register" ? "注册" : "重置密码"}
        </button>
      </form>
    </main>
  );
}
