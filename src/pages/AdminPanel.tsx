import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAppStore } from "../store";
import { AdminKaraokeRooms } from "../components/admin/AdminKaraokeRooms";

interface DashboardStats {
  karaokeRooms: any[];
  karaokeParticipants: any[];
  karaokePlayedSongs: any[];
  customers: any[];
  supportTickets: any[];
  stats: {
    totalRooms: number;
    totalParticipants: number;
    totalSongsPlayed: number;
    totalCustomers: number;
    openTickets: number;
  };
}

export default function AdminPanel() {
  const navigate = useNavigate();
  const { addToast } = useAppStore();

  const tabs = [
    { id: "overview", label: "Overview Stats" },
    { id: "karaokeRooms", label: "Karaoke Room Data" },
    { id: "customers", label: "Users Data" },
    { id: "supportTickets", label: "Support Tickets" },
  ];

  const [activeTab, setActiveTab] = useState<
    | "overview"
    | "karaokeRooms"
    | "customers"
    | "supportTickets"
  >("overview");

  const [dashboardData, setDashboardData] = useState<DashboardStats | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(true);

  // Secure admin credentials login states
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    return !!localStorage.getItem("admin_token");
  });
  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const getHeaders = () => {
    const token = localStorage.getItem("admin_token");
    return {
      "Content-Type": "application/json",
      Authorization: token ? `Basic ${token}` : "",
    };
  };

  const handleLogout = () => {
    localStorage.removeItem("admin_token");
    setIsAuthenticated(false);
    setDashboardData(null);
    addToast("Logged out successfully", "success");
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginUsername.trim() || !loginPassword.trim()) {
      addToast("Please fill in all fields", "error");
      return;
    }
    setIsLoggingIn(true);
    try {
      const token = btoa(`${loginUsername}:${loginPassword}`);
      const res = await fetch("/api/admin/verify", {
        headers: {
          Authorization: `Basic ${token}`,
        },
      });
      if (res.ok) {
        localStorage.setItem("admin_token", token);
        setIsAuthenticated(true);
        addToast("Welcome back, Administrator!", "success");
        setLoginUsername("");
        setLoginPassword("");
        fetchDashboardData();
      } else {
        addToast("Invalid administrator credentials", "error");
      }
    } catch (err) {
      console.error(err);
      addToast("Failed to connect to authentication service", "error");
    } finally {
      setIsLoggingIn(false);
    }
  };

  const fetchDashboardData = async () => {
    if (!localStorage.getItem("admin_token")) {
      setIsAuthenticated(false);
      return;
    }
    setIsLoading(true);
    try {
      const res = await fetch("/api/admin/dashboard-stats", {
        headers: getHeaders(),
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      if (res.ok) {
        const json = await res.json();
        setDashboardData(json.data);
      }
    } catch (err) {
      console.error("Failed to fetch dashboard data", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      fetchDashboardData();
    }
  }, [isAuthenticated]);

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4 font-sans">
        <div className="bg-white p-10 w-full max-w-sm rounded-xl shadow-lg border border-gray-100">
          <div className="text-center mb-8">
            <h1 className="text-2xl font-black text-gray-900 tracking-tight">
              Admin Gateway
            </h1>
            <p className="text-sm text-gray-500 mt-2">
              Sign in to access the control panel
            </p>
          </div>
          <form onSubmit={handleLoginSubmit} className="space-y-5">
            <div>
              <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                Username
              </label>
              <input
                type="text"
                value={loginUsername}
                onChange={(e) => setLoginUsername(e.target.value)}
                className="w-full bg-gray-50 border border-gray-200 rounded-lg px-4 py-3 text-sm font-medium focus:ring-2 focus:ring-gray-200 outline-none transition-all"
                placeholder="Admin Username"
                autoFocus
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                Password
              </label>
              <input
                type="password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                className="w-full bg-gray-50 border border-gray-200 rounded-lg px-4 py-3 text-sm font-medium focus:ring-2 focus:ring-gray-200 outline-none transition-all"
                placeholder="••••••••"
              />
            </div>
            <button
              type="submit"
              disabled={isLoggingIn}
              className="w-full bg-black text-white rounded-lg px-4 py-3 text-sm font-bold shadow-md hover:bg-gray-900 active:scale-[0.98] transition-all disabled:opacity-50 mt-4"
            >
              {isLoggingIn ? "Authenticating..." : "Sign In"}
            </button>
            <div className="pt-4 text-center border-t border-gray-100">
              <button
                type="button"
                onClick={() => navigate("/")}
                className="text-xs text-gray-500 hover:text-gray-900 font-medium"
              >
                Return to Application
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col font-sans">
      <header className="bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between shrink-0 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-4">
          <button
            onClick={() => navigate("/")}
            className="text-xs font-bold text-gray-500 hover:text-black transition-colors bg-gray-100 px-3 py-1.5 rounded-full"
          >
            Back to App
          </button>
          <h1 className="text-lg font-black tracking-tight text-gray-900">
            Sonata Admin Panel
          </h1>
        </div>
        <div className="flex items-center gap-4">
          <button
            onClick={fetchDashboardData}
            className="text-xs font-bold text-blue-600 hover:text-blue-800 transition-colors"
          >
            Refresh Data
          </button>
          <button
            onClick={handleLogout}
            className="text-xs font-bold text-red-600 hover:text-red-800 transition-colors"
          >
            Logout
          </button>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        {/* Sidebar */}
        <div className="w-64 bg-white border-r border-gray-200 flex flex-col overflow-y-auto shrink-0 shadow-[4px_0_24px_rgba(0,0,0,0.02)] relative z-0 hidden md:flex">
          <div className="p-6">
            <h2 className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-4">
              Dashboard
            </h2>
            <nav className="flex flex-col gap-1.5">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`w-full text-left px-4 py-3 rounded-xl text-sm font-bold transition-all duration-200 ${
                    activeTab === tab.id
                      ? "bg-black text-white shadow-md"
                      : "text-gray-600 hover:bg-gray-100"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
          </div>
        </div>

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <div className="md:hidden bg-white border-b border-gray-200 flex overflow-x-auto shrink-0 custom-scrollbar z-10 sticky top-0 shadow-sm">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`shrink-0 px-4 py-3 text-xs font-bold uppercase tracking-wider transition-colors ${
                  activeTab === tab.id
                    ? "text-black border-b-2 border-black"
                    : "text-gray-400 hover:text-gray-900"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-4 md:p-8 relative">
            {isLoading ? (
              <div className="h-full flex items-center justify-center">
                <span className="text-sm font-bold text-gray-500 animate-pulse">
                  Loading dashboard...
                </span>
              </div>
            ) : !dashboardData ? (
              <div className="h-full flex items-center justify-center">
                <span className="text-sm font-bold text-red-500">
                  Failed to load data.
                </span>
              </div>
            ) : (
              <div className="max-w-6xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
                {/* HEADER SECTION */}
                <div className="border-b border-gray-200 pb-6 mb-8">
                  <h2 className="text-2xl font-black text-gray-900 tracking-tight capitalize">
                    {activeTab.replace(/([A-Z])/g, " $1").trim()}
                  </h2>
                  <p className="text-sm text-gray-500 mt-1 font-medium">
                    {activeTab === "overview" &&
                      "High-level karaoke room metrics and platform performance."}
                    {activeTab === "karaokeRooms" &&
                      "Analytics and detailed list of all karaoke rooms and active participants."}
                    {activeTab === "customers" &&
                      "View all user profiles and history."}
                    {activeTab === "supportTickets" &&
                      "View and manage user support inquiries."}
                  </p>
                </div>

                {activeTab === "overview" && (
                  <div className="space-y-8">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                      <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex flex-col justify-between">
                        <span className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">
                          Total Karaoke Rooms
                        </span>
                        <span className="text-4xl font-black text-gray-900 tracking-tighter">
                          {dashboardData.stats.totalRooms}
                        </span>
                        <span className="text-xs text-gray-500 mt-2 font-medium">
                          Created Rooms
                        </span>
                      </div>
                      <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex flex-col justify-between">
                        <span className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">
                          Total Participants
                        </span>
                        <span className="text-4xl font-black text-gray-900 tracking-tighter">
                          {dashboardData.stats.totalParticipants}
                        </span>
                        <span className="text-xs text-gray-500 mt-2 font-medium">
                          Joined Singers
                        </span>
                      </div>
                      <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex flex-col justify-between">
                        <span className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">
                          Songs Played
                        </span>
                        <span className="text-4xl font-black text-gray-900 tracking-tighter">
                          {dashboardData.stats.totalSongsPlayed}
                        </span>
                        <span className="text-xs text-gray-500 mt-2 font-medium">
                          Completed Performances
                        </span>
                      </div>
                      <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex flex-col justify-between">
                        <span className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">
                          Total Users
                        </span>
                        <span className="text-4xl font-black text-gray-900 tracking-tighter">
                          {dashboardData.stats.totalCustomers}
                        </span>
                        <span className="text-xs text-gray-500 mt-2 font-medium">
                          Registered Users
                        </span>
                      </div>
                      <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex flex-col justify-between">
                        <span className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">
                          Open Support Tickets
                        </span>
                        <span className="text-4xl font-black text-gray-900 tracking-tighter">
                          {dashboardData.stats.openTickets}
                        </span>
                        <span className="text-xs text-gray-500 mt-2 font-medium">
                          Pending Inquiries
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === "customers" && (
                  <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-gray-50 text-[10px] uppercase font-black tracking-widest text-gray-500 border-b border-gray-200">
                          <tr>
                            <th className="px-6 py-4">Nickname</th>
                            <th className="px-6 py-4">User ID</th>
                            <th className="px-6 py-4">Role</th>
                            <th className="px-6 py-4">Sub Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {dashboardData.customers.map((c, idx) => (
                            <tr
                              key={`cust-row-${c.userId || c.id || idx}-${idx}`}
                              className="hover:bg-gray-50 transition-colors"
                            >
                              <td className="px-6 py-4 font-bold text-gray-900">
                                {c.nickname || "Guest"}
                              </td>
                              <td className="px-6 py-4 text-xs font-mono text-gray-500">
                                {c.userId || c.id}
                              </td>
                              <td className="px-6 py-4 font-bold text-gray-700 capitalize">
                                {c.role || "guest"}
                              </td>
                              <td className="px-6 py-4 text-gray-600 font-medium">
                                {c.subscription?.status ? (
                                  <span
                                    className={`px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-wider ${
                                      c.subscription.status === "premium_active"
                                        ? "bg-green-100 text-green-700"
                                        : c.subscription.status === "free_trial"
                                          ? "bg-blue-100 text-blue-700"
                                          : "bg-red-100 text-red-700"
                                    }`}
                                  >
                                    {c.subscription.status.replace(/_/g, " ")}
                                  </span>
                                ) : (
                                  <span className="px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-wider bg-blue-100 text-blue-700">
                                    free trial
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                          {dashboardData.customers.length === 0 && (
                            <tr>
                              <td
                                colSpan={4}
                                className="px-6 py-8 text-center text-gray-500 font-medium"
                              >
                                No customers found.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {activeTab === "karaokeRooms" && (
                  <AdminKaraokeRooms 
                    rooms={dashboardData.karaokeRooms || []} 
                    participants={dashboardData.karaokeParticipants || []}
                    playedSongs={dashboardData.karaokePlayedSongs || []}
                  />
                )}
                {activeTab === "supportTickets" && (
                  <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-gray-50 text-[10px] uppercase font-black tracking-widest text-gray-500 border-b border-gray-200">
                          <tr>
                            <th className="px-6 py-4">Status</th>
                            <th className="px-6 py-4">Sender</th>
                            <th className="px-6 py-4">Topic</th>
                            <th className="px-6 py-4">Message</th>
                            <th className="px-6 py-4">Date</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {dashboardData.supportTickets?.map((t: any, idx: number) => (
                            <tr
                              key={`ticket-row-${t.id || idx}-${idx}`}
                              className="hover:bg-gray-50 transition-colors"
                            >
                              <td className="px-6 py-4">
                                <span
                                  className={`px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-wider ${
                                    t.status === "open"
                                      ? "bg-red-100 text-red-700"
                                      : t.status === "in_progress"
                                        ? "bg-yellow-100 text-yellow-700"
                                        : "bg-green-100 text-green-700"
                                  }`}
                                >
                                  {t.status || "open"}
                                </span>
                              </td>
                              <td className="px-6 py-4">
                                <div className="font-bold text-gray-900">{t.name}</div>
                                <div className="text-xs text-gray-500">{t.email}</div>
                              </td>
                              <td className="px-6 py-4 font-bold text-gray-700 uppercase tracking-widest text-[10px]">
                                {t.topic}
                              </td>
                              <td className="px-6 py-4 text-gray-600 font-medium max-w-xs truncate" title={t.message}>
                                {t.message}
                              </td>
                              <td className="px-6 py-4 text-gray-500 font-medium">
                                {t.createdAt
                                  ? new Date(t.createdAt).toLocaleString()
                                  : "N/A"}
                              </td>
                            </tr>
                          ))}
                          {(!dashboardData.supportTickets ||
                            dashboardData.supportTickets.length === 0) && (
                            <tr>
                              <td
                                colSpan={5}
                                className="px-6 py-8 text-center text-gray-500 font-medium"
                              >
                                No support tickets found.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
