import { CalendarDays, Search, User, Tv } from "lucide-react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";

const profileAvatarSrc = "/profilepic.jpg?v=20260630-square";

export function AppShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const auth = useAuth();
  const isAuthenticated = auth.status === "authenticated";
  const isPlaybackPage = location.pathname.startsWith("/watch/");

  return (
    <div className="app-shell">
      <header className="top-bar">
        <button type="button" className="logo-button" onClick={() => navigate("/")} aria-label="返回推荐页">
          <img src="/dorilogo.png" alt="Dorigumi" className="site-logo" />
        </button>
        {!isPlaybackPage ? (
          <nav className="top-actions" aria-label="顶部操作">
            <button type="button" className="icon-button" onClick={() => navigate("/search")} aria-label="搜索番剧">
              <Search size={22} />
            </button>
            <button
              type="button"
              className={`icon-button${isAuthenticated ? " active" : ""}`}
              onClick={() => navigate("/user")}
              aria-label={isAuthenticated ? "用户已登录" : "用户"}
            >
              {isAuthenticated ? <img src={profileAvatarSrc} alt="用户头像" className="profile-avatar" /> : <User size={22} />}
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
        <NavLink to="/following">
          <User size={20} />
          <span>追番</span>
        </NavLink>
      </nav>
    </div>
  );
}
