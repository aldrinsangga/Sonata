import React from 'react';
import { useAppStore } from '../store';
import { Trophy, Crown, Medal } from 'lucide-react';

export default function ParticipantList() {
  const { participants } = useAppStore();

  const activeParticipants = participants.filter(p => {
    // consider active if seen in the last 120 seconds (tolerates throttled mobile tabs and clock skew)
    return Math.abs(Date.now() - (p.lastSeen || 0)) < 120000;
  });

  const sortedParticipants = [...activeParticipants].sort((a, b) => {
    return (b.score || 0) - (a.score || 0) || (a.joinedAt || 0) - (b.joinedAt || 0);
  });

  return (
    <div className="flex flex-col bg-white">
      <div className="px-4 py-2 bg-gray-50/50 shrink-0 border-b border-gray-200 flex justify-between items-center">
        <span className="text-xs font-bold uppercase tracking-widest text-[#ff0000]">
          {`LEADERBOARD / PEOPLE (${activeParticipants.length})`}
        </span>
      </div>
      <div className="p-4 flex flex-col gap-2">
        {sortedParticipants.length === 0 ? (
          <p className="text-xs text-gray-400 text-center py-4">No active participants in the room.</p>
        ) : (
          sortedParticipants.map((p, index) => {
            const rank = index + 1;
            const isTop1 = rank === 1;
            const isTop2 = rank === 2;
            const isTop3 = rank === 3;
            
            return (
              <div 
                key={`participant-${p.id}-${index}`} 
                className={`flex items-center justify-between p-3 rounded-2xl border transition-all ${
                  isTop1 
                    ? 'bg-amber-50/60 border-amber-200 shadow-sm' 
                    : isTop2 
                    ? 'bg-slate-50/60 border-slate-200' 
                    : isTop3 
                    ? 'bg-orange-50/40 border-orange-200' 
                    : 'bg-white border-gray-100 hover:bg-gray-50/50'
                }`}
              >
                <div className="flex items-center gap-3">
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
                  <div className="flex items-center gap-2">
                    <div className="relative shrink-0">
                      {p.avatarUrl ? (
                        <img 
                          src={p.avatarUrl} 
                          alt={p.nickname} 
                          referrerPolicy="no-referrer"
                          className="w-7 h-7 rounded-full object-cover border border-gray-200"
                        />
                      ) : p.role === 'host' ? (
                        <div className="px-1.5 py-0.5 bg-[#ff0000] rounded text-[8px] text-white font-bold tracking-widest uppercase scale-90">H</div>
                      ) : (
                        <div className="w-7 h-7 rounded-full bg-gray-150 border border-gray-200 flex items-center justify-center text-[10px] font-bold text-gray-500 uppercase">
                          {p.nickname.slice(0, 2)}
                        </div>
                      )}
                      {p.role !== 'host' && (
                        <div className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-green-500 border-2 border-white rounded-full"></div>
                      )}
                    </div>
                    <span className="text-xs font-black text-black leading-tight">
                      {p.nickname} {p.role === 'host' && '(Host)'}
                    </span>
                  </div>
                </div>
                {/* Score badge */}
                <div className="flex items-center gap-1.5">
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
