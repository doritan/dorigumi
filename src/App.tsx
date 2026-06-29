import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { Location } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { FollowingPage } from "./pages/FollowingPage";
import { HomePage } from "./pages/HomePage";
import { SchedulePage } from "./pages/SchedulePage";
import { SearchPage } from "./pages/SearchPage";
import { SubjectPage } from "./pages/SubjectPage";
import { UserPage } from "./pages/UserPage";
import { WatchPage } from "./pages/WatchPage";

type BackgroundRouteState = {
  backgroundLocation?: Location;
};

export default function App() {
  const location = useLocation();
  const backgroundLocation = (location.state as BackgroundRouteState | null)?.backgroundLocation;

  return (
    <>
      <Routes location={backgroundLocation ?? location}>
        <Route element={<AppShell />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/schedule" element={<SchedulePage />} />
          <Route path="/following" element={<FollowingPage />} />
          <Route path="/user" element={<UserPage />} />
          <Route path="/subject/:id" element={<SubjectPage />} />
          <Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {backgroundLocation ? (
        <div className="subject-overlay">
          <Routes>
            <Route path="/subject/:id" element={<SubjectPage />} />
          </Routes>
        </div>
      ) : null}
    </>
  );
}
