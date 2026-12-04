import { CalendarDays, Download, Heart, Search, User, Tv, X } from "lucide-react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { TodayBroadcast } from "./TodayBroadcast";

const profileAvatarSrc = "/profilepic.jpg?v=20260630-square";

export function AppShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const auth = useAuth();
  const isAuthenticated = auth.status === "authenticated";
  const isPlaybackPage = location.pathname.startsWith("/watch/");
  const isUserPage = location.pathname === "/user";

  function handleUserAction() {
    if (!isUserPage) {
      navigate("/user");
      return;
    }

    if (location.key !== "default") {
      navigate(-1);
      return;
    }

    navigate("/", { replace: true });
  }

  return (
    <div className={`app-shell${isPlaybackPage ? " playback-shell" : ""}`}>
      <header className="top-bar">
        {!isPlaybackPage ? <TodayBroadcast key={`${location.key}:${auth.user?.id ?? "anonymous"}`} /> : null}
        <button type="button" className="logo-button" onClick={() => navigate("/")} aria-label="返回推荐页">
          <img src="/dorilogo-small.webp" alt="Dorigumi" className="site-logo" width={486} height={185} />
        </button>
        {!isPlaybackPage ? (
          <nav className="top-actions" aria-label="顶部操作">
            <button type="button" className="icon-button" onClick={() => navigate("/search")} aria-label="搜索番剧">
              <Search size={22} />
            </button>
            <button
              type="button"
              className={`icon-button${isAuthenticated && !isUserPage ? " active" : ""}`}
              onClick={handleUserAction}
              aria-label={isUserPage ? "关闭用户界面" : isAuthenticated ? "用户已登录" : "用户"}
            >
              {isUserPage ? (
                <X size={22} aria-hidden="true" />
              ) : isAuthenticated ? (
                <img src={profileAvatarSrc} alt="用户头像" className="profile-avatar" />
              ) : (
                <User size={22} />
              )}
            </button>
          </nav>
        ) : null}
      </header>
      <div className="page-frame">
        <Outlet />
      </div>
      <nav className="bottom-nav" aria-label="主导航">
        <NavLink to="/" end>
          <Tv size={20} />
          <span>推荐</span>
        </NavLink>
        <NavLink to="/schedule">
          <CalendarDays size={20} />
          <span>时间表</span>
        </NavLink>
        <NavLink to="/downloads">
          <Download size={20} />
          <span>下载</span>
        </NavLink>
        <NavLink to="/following">
          <Heart size={20} />
          <span>追番中</span>
        </NavLink>
      </nav>
    </div>
  );
}
