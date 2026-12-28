import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LineChart,
  Line,
} from 'recharts';

interface AdminKaraokeRoomsProps {
  rooms: any[];
  participants: any[];
  playedSongs: any[];
}

export const AdminKaraokeRooms: React.FC<AdminKaraokeRoomsProps> = ({ rooms = [], participants = [], playedSongs = [] }) => {
  const [activeSubTab, setActiveSubTab] = useState<'overview' | 'roomsList' | 'usersList'>('overview');
  const [timeRange, setTimeRange] = useState<'today' | '7days' | '30days' | '90days' | 'all'>('all');

  const filteredData = useMemo(() => {
    const now = Date.now();
    let cutoff = 0;
    
    if (timeRange === 'today') cutoff = now - 24 * 60 * 60 * 1000;
    else if (timeRange === '7days') cutoff = now - 7 * 24 * 60 * 60 * 1000;
    else if (timeRange === '30days') cutoff = now - 30 * 24 * 60 * 60 * 1000;
    else if (timeRange === '90days') cutoff = now - 90 * 24 * 60 * 60 * 1000;

    return {
      rooms: rooms.filter(r => (r.createdAt || 0) >= cutoff),
      participants: participants.filter(p => (p.joinedAt || 0) >= cutoff),
      playedSongs: playedSongs.filter(s => (s.playedAt || s.createdAt || 0) >= cutoff)
    };
  }, [rooms, participants, playedSongs, timeRange]);

  const totalRooms = filteredData.rooms.length;
  const totalUsers = filteredData.participants.length;
  const uniqueUsers = new Set(filteredData.participants.map(p => p.id)).size;
  const totalSongs = filteredData.playedSongs.length;

  // Calculate room duration distribution
  const roomDurationData = useMemo(() => {
    const buckets = {
      '< 1h': 0,
      '1-3h': 0,
      '3-6h': 0,
      '6-12h': 0,
      '> 12h': 0,
    };
    const now = Date.now();
    filteredData.rooms.forEach(r => {
      const durationMs = (now - (r.createdAt || now));
      const hours = durationMs / (1000 * 60 * 60);
      if (hours < 1) buckets['< 1h']++;
      else if (hours < 3) buckets['1-3h']++;
      else if (hours < 6) buckets['3-6h']++;
      else if (hours < 12) buckets['6-12h']++;
      else buckets['> 12h']++;
    });
    return Object.entries(buckets).map(([name, count]) => ({ name, count }));
  }, [filteredData.rooms]);

  // Calculate participant duration distribution
  const userDurationData = useMemo(() => {
    const buckets = {
      '< 15m': 0,
      '15-30m': 0,
      '30-60m': 0,
      '1-3h': 0,
      '> 3h': 0,
    };
    filteredData.participants.forEach(p => {
      const start = p.joinedAt || Date.now();
      const end = p.lastSeen || Date.now();
      const durationMins = Math.max(0, (end - start) / (1000 * 60));
      if (durationMins < 15) buckets['< 15m']++;
      else if (durationMins < 30) buckets['15-30m']++;
      else if (durationMins < 60) buckets['30-60m']++;
      else if (durationMins < 180) buckets['1-3h']++;
      else buckets['> 3h']++;
    });
    return Object.entries(buckets).map(([name, count]) => ({ name, count }));
  }, [filteredData.participants]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-gray-200 pb-4">
        <div className="flex gap-2">
          <button
            onClick={() => setActiveSubTab('overview')}
            className={`px-4 py-2 text-sm font-bold rounded-lg ${activeSubTab === 'overview' ? 'bg-black text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
          >
            Overview & Charts
          </button>
          <button
            onClick={() => setActiveSubTab('roomsList')}
            className={`px-4 py-2 text-sm font-bold rounded-lg ${activeSubTab === 'roomsList' ? 'bg-black text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
          >
            Room Details
          </button>
          <button
            onClick={() => setActiveSubTab('usersList')}
            className={`px-4 py-2 text-sm font-bold rounded-lg ${activeSubTab === 'usersList' ? 'bg-black text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
          >
            User Details
          </button>
        </div>

        <select 
          value={timeRange} 
          onChange={(e) => setTimeRange(e.target.value as any)}
          className="border-gray-200 border rounded-lg px-3 py-2 text-sm font-medium bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-black cursor-pointer"
        >
          <option value="today">Today</option>
          <option value="7days">Last 7 Days</option>
          <option value="30days">Last 30 Days</option>
          <option value="90days">Last 90 Days</option>
          <option value="all">All Time</option>
        </select>
      </div>

      {activeSubTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
              <span className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Total Rooms Created</span>
              <p className="text-xs text-gray-500 mb-3">Number of individual karaoke rooms hosted.</p>
              <span className="text-4xl font-black text-gray-900 tracking-tighter">{totalRooms}</span>
            </div>
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
              <span className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Total Room Joins</span>
              <p className="text-xs text-gray-500 mb-3">Every time anyone connects to a room.</p>
              <span className="text-4xl font-black text-gray-900 tracking-tighter">{totalUsers}</span>
            </div>
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
              <span className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Unique Guests</span>
              <p className="text-xs text-gray-500 mb-3">Number of distinct individuals participating.</p>
              <span className="text-4xl font-black text-gray-900 tracking-tighter">{uniqueUsers}</span>
            </div>
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
              <span className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Total Songs Played</span>
              <p className="text-xs text-gray-500 mb-3">Total songs that finished playing across rooms.</p>
              <span className="text-4xl font-black text-gray-900 tracking-tighter">{totalSongs}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
              <h3 className="text-sm font-bold text-gray-900 mb-1">How Long Rooms Stay Active</h3>
              <p className="text-xs text-gray-500 mb-4">Distribution of the total lifespan of hosted rooms.</p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={roomDurationData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#6b7280' }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#6b7280' }} />
                    <Tooltip cursor={{ fill: '#f9fafb' }} />
                    <Bar dataKey="count" fill="#111827" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
              <h3 className="text-sm font-bold text-gray-900 mb-1">User Session Duration</h3>
              <p className="text-xs text-gray-500 mb-4">How long guests typically stay joined inside a room.</p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={userDurationData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#6b7280' }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#6b7280' }} />
                    <Tooltip cursor={{ fill: '#f9fafb' }} />
                    <Line type="monotone" dataKey="count" stroke="#3b82f6" strokeWidth={3} dot={{ r: 4, strokeWidth: 2 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeSubTab === 'roomsList' && (
        <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm">
          <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-[10px] uppercase font-black tracking-widest text-gray-500 border-b border-gray-200 sticky top-0">
                <tr>
                  <th className="px-6 py-4">Room Name</th>
                  <th className="px-6 py-4">Room Code</th>
                  <th className="px-6 py-4">Host ID</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4">Created At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredData.rooms.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).map((r, idx) => (
                  <tr key={`room-list-${r.id || idx}`} className="hover:bg-gray-50 transition-colors">
                    <td className="px-6 py-4 font-bold text-gray-900">{r.roomName || 'Unnamed Room'}</td>
                    <td className="px-6 py-4 font-mono text-gray-600">{r.roomCode}</td>
                    <td className="px-6 py-4 text-xs font-mono text-gray-500">{r.hostId}</td>
                    <td className="px-6 py-4 font-bold text-gray-700 capitalize">{r.status || 'unknown'}</td>
                    <td className="px-6 py-4 text-gray-600 font-medium">{r.createdAt ? new Date(r.createdAt).toLocaleString() : 'N/A'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeSubTab === 'usersList' && (
        <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm">
          <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-[10px] uppercase font-black tracking-widest text-gray-500 border-b border-gray-200 sticky top-0">
                <tr>
                  <th className="px-6 py-4">Nickname</th>
                  <th className="px-6 py-4">Role</th>
                  <th className="px-6 py-4">Room ID</th>
                  <th className="px-6 py-4">Joined At</th>
                  <th className="px-6 py-4">Duration (Mins)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredData.participants.sort((a, b) => (b.joinedAt || 0) - (a.joinedAt || 0)).map((p, idx) => {
                  const durationMins = Math.max(0, ((p.lastSeen || Date.now()) - (p.joinedAt || Date.now())) / (1000 * 60));
                  return (
                    <tr key={`user-list-${p.id || idx}-${idx}`} className="hover:bg-gray-50 transition-colors">
                      <td className="px-6 py-4 font-bold text-gray-900">{p.nickname || 'Guest'}</td>
                      <td className="px-6 py-4 font-bold text-gray-700 capitalize">{p.role || 'guest'}</td>
                      <td className="px-6 py-4 text-xs font-mono text-gray-500">{p.roomId}</td>
                      <td className="px-6 py-4 text-gray-600 font-medium">{p.joinedAt ? new Date(p.joinedAt).toLocaleString() : 'N/A'}</td>
                      <td className="px-6 py-4 text-gray-600 font-medium">{durationMins.toFixed(1)} m</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
