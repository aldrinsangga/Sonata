import React, { useEffect, useState } from 'react';
import { useAppStore } from '../store';
import { Trophy, Crown, Medal } from 'lucide-react';
import { Participant } from '../lib/types';

const ONLINE_STALE_MS = 75000;

export default function ParticipantList() {
  const { participants, currentRoom } = useAppStore();
  const [now, setNow] = useState(() => Date.now());

  // Re-evaluate online/offline badges locally without extra Firestore reads
  useEffect(() => {
    const tick = setInterval(() => {
      setNow(Date.now());
    }, 15000);
    return () => clearInterval(tick);
  }, []);

  const isParticipantOnline = (p: Participant) => {
    if (p.status === 'idle' || p.status === 'offline' || p.isOnline === false) {
      return false;
    }
    return Math.abs(now - (p.lastSeen || 0)) < ONLINE_STALE_MS;
  };

  // Deduplicate by user id and keep ALL users in the room visible (online, idle, or offline)
  const uniqueParticipants = Array.from(
    new Map(participants.map((p) => [p.id, p])).values()
  );

  const sortedParticipants = [...uniqueParticipants].sort((a, b) => {
    const scoreDiff = (b.score || 0) - (a.score || 0);
    if (scoreDiff !== 0) return scoreDiff;
    const onlineDiff = Number(isParticipantOnline(b)) - Number(isParticipantOnline(a));
    if (onlineDiff !== 0) return onlineDiff;
    return (a.joinedAt || 0) - (b.joinedAt || 0);
  });

  const onlineCount = sortedParticipants.filter(isParticipantOnline).length;

  return (
    <div className="flex flex-col bg-white">
      <div className="px-4 py-2 bg-gray-50/50 shrink-0 border-b border-gray-200 flex justify-between items-center gap-2">
        <span className="text-xs font-bold uppercase tracking-widest text-[#ff0000]">
          {`LEADERBOARD / PEOPLE (${sortedParticipants.length})`}
        </span>
        {sortedParticipants.length > 0 && (
          <span className="text-[10px] font-bold text-gray-500 flex items-center gap-1.5 shrink-0">
            <span className="w-2 h-2 rounded-full bg-green-500 inline-block" />
            {onlineCount} online
          </span>
        )}
      </div>
      <div className="p-4 flex flex-col gap-2">
        {sortedParticipants.length === 0 ? (
          <p className="text-xs text-gray-400 text-center py-4">No participants in the room yet.</p>
        ) : (
          sortedParticipants.map((p, index) => {
            const rank = index + 1;
            const isTop1 = rank === 1;
            const isTop2 = rank === 2;
            const isTop3 = rank === 3;
            const online = isParticipantOnline(p);
            const isHostUser = p.role === 'host' || (Boolean(currentRoom?.hostId) && p.id === currentRoom?.hostId);
            const displayName = p.nickname?.trim() || 'Guest';

            return (
              <div 
                key={`participant-${p.id}`} 
                className={`flex items-center justify-between p-3 rounded-2xl border transition-all ${
                  isTop1 
                    ? 'bg-amber-50/60 border-amber-200 shadow-sm' 
                    : isTop2 
                    ? 'bg-slate-50/60 border-slate-200' 
                    : isTop3 
                    ? 'bg-orange-50/40 border-orange-200' 
                    : 'bg-white border-gray-100 hover:bg-gray-50/50'
                } ${!online ? 'opacity-80' : ''}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {/* Rank Badge/Icon */}
                  <div className="w-6 h-6 flex items-center justify-center shrink-0">
                    {isTop1 ? (
                      <Crown className="w-5 h-5 text-amber-500 fill-amber-300 animate-pulse" />
                    ) : isTop2 ? (
                      <Trophy className="w-4 h-4 text-slate-400" />
                    ) : isTop3 ? (
                      <Medal className="w-4 h-4 text-orange-600" />
                    ) : (
                      <span className="text-[11px] font-bold text-gray-400">{`#${rank}`}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="relative shrink-0">
                      {p.avatarUrl ? (
                        <img 
                          src={p.avatarUrl} 
                          alt={displayName} 
                          referrerPolicy="no-referrer"
                          className={`w-7 h-7 rounded-full object-cover border border-gray-200 ${!online ? 'grayscale opacity-75' : ''}`}
                        />
                      ) : isHostUser ? (
                        <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] text-white font-bold tracking-widest uppercase ${online ? 'bg-[#ff0000]' : 'bg-gray-400'}`}>H</div>
                      ) : (
                        <div className={`w-7 h-7 rounded-full border border-gray-200 flex items-center justify-center text-[10px] font-bold uppercase ${online ? 'bg-gray-100 text-gray-600' : 'bg-gray-100 text-gray-400'}`}>
                          {displayName.slice(0, 2)}
                        </div>
                      )}
                      <span
                        title={online ? 'Online' : 'Offline / Idle'}
                        className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 border-2 border-white rounded-full transition-colors ${
                          online ? 'bg-green-500' : 'bg-gray-400'
                        }`}
                      />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className={`text-xs font-black leading-tight truncate ${online ? 'text-black' : 'text-gray-500'}`}>
                        {displayName} {isHostUser && '(Host)'}
                      </span>
                      <span className={`text-[9px] font-bold uppercase tracking-wider leading-tight ${online ? 'text-green-600' : 'text-gray-400'}`}>
                        {online ? 'Online' : 'Offline'}
                      </span>
                    </div>
                  </div>
                </div>
                {/* Score badge */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10px] font-black uppercase text-gray-400 tracking-wider">Score:</span>
                  <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                    isTop1 
                      ? 'bg-amber-200/50 text-amber-800' 
                      : 'bg-gray-100 text-gray-700'
                  }`}>
                    {p.score || 0}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
