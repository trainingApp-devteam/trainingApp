import React from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import Home from "./pages/Home";
import RecordEntry from "./pages/RecordEntry";
import SelectRecordMode from "./pages/SelectRecordMode";
import SelectMenu from "./pages/SelectMenu";
import History from "./pages/History";
import HistoryDetail from "./pages/HistoryDetail";
import Body from "./pages/Body";
import Menu from "./pages/Menu";
import Account from "./pages/Account";
import Progress from "./pages/Progress";
import Admin from "./pages/Admin";
import Calendar from "./pages/Calendar";
import Header from "./components/Header";
import BottomTabBar from "./components/BottomTabBar";
import ServerWakeupBanner from "./components/ServerWakeupBanner";
import OfflineStatus from "./components/OfflineStatus";
import RequireAuth from "./components/RequireAuth";
import HealthAutoSync from "./components/HealthAutoSync";
import { AuthProvider } from "./auth/AuthContext";

export default function App(): JSX.Element {
  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-900 via-gray-800 to-gray-900 text-white">
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
        <AuthProvider>
          <HealthAutoSync />
          <Header />
          <ServerWakeupBanner />
          <OfflineStatus />
          <main className="pt-6">
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/account" element={<Account />} />
              <Route path="/record" element={<RequireAuth><RecordEntry /></RequireAuth>} />
              <Route path="/record/select" element={<RequireAuth><SelectRecordMode /></RequireAuth>} />
              <Route path="/record/select-menu" element={<RequireAuth><SelectMenu /></RequireAuth>} />
              <Route path="/history" element={<RequireAuth><History /></RequireAuth>} />
              <Route path="/history/:id" element={<RequireAuth><HistoryDetail /></RequireAuth>} />
              <Route path="/calendar" element={<RequireAuth><Calendar /></RequireAuth>} />
              <Route path="/body" element={<RequireAuth><Body /></RequireAuth>} />
              <Route path="/menu" element={<RequireAuth><Menu /></RequireAuth>} />
              <Route path="/progress" element={<RequireAuth><Progress /></RequireAuth>} />
              <Route path="/admin" element={<RequireAuth><Admin /></RequireAuth>} />
            </Routes>
          </main>
          <BottomTabBar />
        </AuthProvider>
      </BrowserRouter>
    </div>
  );
}