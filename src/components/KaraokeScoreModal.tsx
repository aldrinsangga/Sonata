import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Star, Trophy, Music, X, Sparkles } from 'lucide-react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAppStore } from '../store';

interface CompletedPerformance {
  id: string;
  queueItemId: string;
  singerUserId: string;
  singerName: string;
  songTitle: string;
  score: number;
  timestamp: number;
}

export function getPerformanceMetadata(score: number) {
  if (score >= 95) {
    return {
      stars: 5,
      badge: "Legendary Icon! 👑",
      color: "text-amber-500",
      description: "Absolutely stunning! You have perfect pitch and outstanding expression!"
    };
  } else if (score >= 90) {
    return {
      stars: 5,
      badge: "Outstanding Performance! 🌟",
      color: "text-emerald-500",
      description: "Incredible vocal control and timing. You owned the stage!"
    };
  } else if (score >= 85) {
    return {
      stars: 4,
      badge: "Professional Soloist ✨",
      color: "text-blue-500",
      description: "Great stability and rhythm. Outstanding delivery!"
    };
  } else if (score >= 78) {
    return {
      stars: 4,
      badge: "Rising Star 🎸",
      color: "text-purple-500",
      description: "Wonderful performance! Keep practicing to reach the peak."
    };
  } else {
    return {
      stars: 3,
      badge: "Energetic Performer 🎤",
      color: "text-zinc-500",
      description: "Terrific energy and presence! Your passion is infectious."
    };
  }
}

function playFanfareSound() {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const startTime = ctx.currentTime;

    // A detailed, triumphant 3-part fanfare in C-major!
    // Part 1: Triumphant ascending arpeggio (C4, E4, G4, C5, E5, G5, C6)
    const arpeggio = [261.63, 329.63, 392.00, 523.25, 659.25, 783.99, 1046.50];
    arpeggio.forEach((freq, index) => {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();

      // Alternate waveforms for a rich, brassy/cheer style brass instrument simulation
      osc.type = index % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, startTime + (index * 0.12));

      const noteDelay = index * 0.12;
      const attackTime = 0.03;
      const decayTime = 0.8;

      gainNode.gain.setValueAtTime(0, startTime + noteDelay);
      gainNode.gain.linearRampToValueAtTime(0.12, startTime + noteDelay + attackTime);
      gainNode.gain.exponentialRampToValueAtTime(0.001, startTime + noteDelay + attackTime + decayTime);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc.start(startTime + noteDelay);
      osc.stop(startTime + noteDelay + attackTime + decayTime);
    });

    // Part 2: Ascending major chords sequence overlayed (C Major chord followed by F Major, then G Major and peak dynamic C Major triad)
    const chords = [
      { time: 0.5, notes: [329.63, 392.00, 523.25] }, // C Maj (E4, G4, C5)
      { time: 0.8, notes: [349.23, 440.00, 523.25] }, // F Maj (F4, A4, C5)
      { time: 1.1, notes: [392.00, 493.88, 587.33] }, // G Maj (G4, B4, D5)
      { time: 1.4, notes: [523.25, 659.25, 783.99, 1046.50] } // C Maj High (C5, E5, G5, C6)
    ];

    chords.forEach((chord) => {
      chord.notes.forEach((freq) => {
        const osc = ctx.createOscillator();
        const gainNode = ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, startTime + chord.time);

        const attackTime = 0.05;
        const decayTime = 1.2;

        gainNode.gain.setValueAtTime(0, startTime + chord.time);
        gainNode.gain.linearRampToValueAtTime(0.1, startTime + chord.time + attackTime);
        gainNode.gain.exponentialRampToValueAtTime(0.001, startTime + chord.time + attackTime + decayTime);

        osc.connect(gainNode);
        gainNode.connect(ctx.destination);

        osc.start(startTime + chord.time);
        osc.stop(startTime + chord.time + attackTime + decayTime);
      });
    });

    // Part 3: Sparkling magic shimmer runs starting at the peak
    setTimeout(() => {
      const shimmerCtx = new AudioContextClass();
      const peakTime = shimmerCtx.currentTime;
      
      const shimmerNotes = [1046.50, 1174.66, 1318.51, 1567.98, 1760.00, 2093.00]; // C6 up to C7
      shimmerNotes.forEach((f, idx) => {
        const osc = shimmerCtx.createOscillator();
        const gain = shimmerCtx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, peakTime + (idx * 0.06));

        gain.gain.setValueAtTime(0, peakTime + (idx * 0.06));
        gain.gain.linearRampToValueAtTime(0.06, peakTime + (idx * 0.06) + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, peakTime + (idx * 0.06) + 0.6);

        osc.connect(gain);
        gain.connect(shimmerCtx.destination);

        osc.start(peakTime + (idx * 0.06));
        osc.stop(peakTime + (idx * 0.06) + 0.7);
      });
    }, 1400);

  } catch (error) {
    console.error("Audio context sound play failed:", error);
  }
}

export const KaraokeScoreModal: React.FC<{ roomId: string | null }> = ({ roomId }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [performance, setPerformance] = useState<CompletedPerformance | null>(null);
  const [portalTarget, setPortalTarget] = useState<HTMLElement>(() => document.body);
  const { userId } = useAppStore();
  const autoCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isInitialSnapshotRef = useRef(true);
  const lastShownIdRef = useRef<string | null>(null);
  const lastShownTimestampRef = useRef<number>(0);

  useEffect(() => {
    const updatePortalTarget = () => {
      const fsEl = document.fullscreenElement || (document as any).webkitFullscreenElement;
      setPortalTarget(fsEl instanceof HTMLElement ? fsEl : document.body);
    };
    updatePortalTarget();
    document.addEventListener('fullscreenchange', updatePortalTarget);
    document.addEventListener('webkitfullscreenchange', updatePortalTarget);
    return () => {
      document.removeEventListener('fullscreenchange', updatePortalTarget);
      document.removeEventListener('webkitfullscreenchange', updatePortalTarget);
    };
  }, []);

  useEffect(() => {
    if (!roomId) return;
    isInitialSnapshotRef.current = true;
    lastShownIdRef.current = null;
    lastShownTimestampRef.current = 0;

    const unsub = onSnapshot(doc(db, `rooms/${roomId}/completedPerformance`, 'latest'), (docSnap) => {
      const isInitial = isInitialSnapshotRef.current;
      isInitialSnapshotRef.current = false;

      if (!docSnap.exists()) return;
      const data = docSnap.data() as CompletedPerformance;
      const dataTimestamp = data.timestamp || 0;
      const dataId = data.id || null;

      let shouldShow = false;
      if (isInitial) {
        shouldShow = dataTimestamp > 0 && Math.abs(Date.now() - dataTimestamp) < 25000;
      } else {
        shouldShow =
          (dataId !== null && dataId !== lastShownIdRef.current) ||
          (dataTimestamp > 0 && dataTimestamp !== lastShownTimestampRef.current);
      }

      if (shouldShow) {
        lastShownIdRef.current = dataId;
        lastShownTimestampRef.current = dataTimestamp;
        setPerformance(data);
        setIsOpen(true);

        if (autoCloseTimerRef.current) {
          clearTimeout(autoCloseTimerRef.current);
        }
        autoCloseTimerRef.current = setTimeout(() => {
          setIsOpen(false);
        }, 10000);
      } else if (isInitial) {
        lastShownIdRef.current = dataId;
        lastShownTimestampRef.current = dataTimestamp;
      }
    }, (error) => {
      console.log("[ScoreModal] Completed performance snapshot info:", error.message || error);
    });

    return () => {
      unsub();
      if (autoCloseTimerRef.current) {
        clearTimeout(autoCloseTimerRef.current);
        autoCloseTimerRef.current = null;
      }
    };
  }, [roomId]);

  // Handle playing sound whenever a new score modal opens
  useEffect(() => {
    if (isOpen && performance) {
      playFanfareSound();
    }
  }, [isOpen, performance?.id]);

  const sparkles = useMemo(
    () =>
      Array.from({ length: 25 }).map((_, i) => ({
        id: i,
        x: Math.random() * 80 - 40,
        y: Math.random() * -80 - 40,
        size: Math.random() * 6 + 4,
        color: ['bg-amber-400', 'bg-blue-400', 'bg-emerald-400', 'bg-pink-400', 'bg-indigo-400'][Math.floor(Math.random() * 5)],
        delay: Math.random() * 0.4,
      })),
    [],
  );

  if (!performance) return null;

  const meta = getPerformanceMetadata(performance.score);
  const isMine = performance.singerUserId === userId;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div key="karaoke-score-modal-wrapper" className="fixed inset-0 z-[999999] flex items-center justify-center p-4">
          {/* Backdrop with blur and dark shading - clickable to close */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setIsOpen(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-md cursor-pointer"
          />

          {/* Confetti Celebration */}
          <div className="absolute inset-0 pointer-events-none overflow-hidden flex items-center justify-center">
            {sparkles.map((sp) => (
              <motion.div
                key={`sparkle-${sp.id}`}
                initial={{ opacity: 0, scale: 0, x: 0, y: 0 }}
                animate={{ 
                  opacity: [0, 1, 1, 0], 
                  scale: [0.6, 1.2, 1, 0.4], 
                  x: sp.x * 6, 
                  y: sp.y * 4 
                }}
                transition={{ 
                  duration: 2.2, 
                  delay: sp.delay, 
                  ease: "easeOut",
                  repeat: Infinity,
                  repeatDelay: 1.2
                }}
                className={`absolute w-3 h-3 rounded-full ${sp.color}`}
                style={{ width: sp.size, height: sp.size }}
              />
            ))}
          </div>

          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 30 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 30 }}
            transition={{ type: "spring", damping: 25, stiffness: 200 }}
            className="relative w-full max-w-sm bg-white text-gray-900 rounded-[2.5rem] overflow-hidden shadow-2xl border-4 border-amber-300 p-7 flex flex-col items-center select-none animate-in fade-in zoom-in duration-300 z-10"
          >
            {/* Top Close Button */}
            <button
              onClick={() => setIsOpen(false)}
              className="absolute top-5 right-5 p-2.5 bg-gray-100 hover:bg-gray-200 active:scale-95 rounded-full transition-all text-gray-600 cursor-pointer shadow-xs"
              title="Close"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Icon */}
            <motion.div 
              animate={{ rotate: [0, -4, 4, -4, 4, 0], scale: [1, 1.05, 1] }}
              transition={{ repeat: Infinity, duration: 4, ease: "easeInOut" }}
              className="w-16 h-16 bg-gradient-to-br from-amber-400 to-yellow-500 rounded-2xl flex items-center justify-center mb-4 text-white shadow-lg shadow-amber-400/30"
            >
              <Trophy className="w-8 h-8" />
            </motion.div>

            {/* Singer Name */}
            <h2 className="text-2xl font-black text-center tracking-tight leading-none mb-1 text-gray-900">
              {performance.singerName}
            </h2>
            
            {/* Song Title details */}
            <p className="text-xs text-gray-500 mb-3 flex items-center gap-1">
              <Music className="w-3 h-3 shrink-0 text-amber-500" />
              <span className="font-medium truncate max-w-[200px]">{performance.songTitle}</span>
            </p>

            {/* Star Rating */}
            <div className="flex gap-1 mb-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <motion.div
                  key={`star-${i}`}
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ delay: 0.08 * i, type: "spring" }}
                >
                  <Star 
                    className={`w-6 h-6 ${
                      i < meta.stars 
                        ? 'text-yellow-400 fill-yellow-400 drop-shadow-sm' 
                        : 'text-gray-200'
                    }`} 
                  />
                </motion.div>
              ))}
            </div>

            {/* Final Score (Very Big!) */}
            <div className="text-center mb-4">
              <span className="text-7xl font-black tracking-tighter text-transparent bg-clip-text bg-gradient-to-b from-yellow-400 via-amber-500 to-amber-600 leading-none">
                {performance.score}
              </span>
              <span className="text-2xl font-black text-gray-400 leading-none tracking-tight ml-1">/ 100</span>
              <div className="text-[10px] uppercase tracking-widest text-[#d97706] font-bold mt-1.5 flex items-center justify-center gap-1">
                <Sparkles className="w-3 h-3 text-amber-500 animate-pulse" />
                {meta.badge}
              </div>
            </div>

            {/* Short Description */}
            <p className="text-xs text-gray-600 text-center leading-relaxed max-w-xs bg-amber-50/50 border border-amber-100 rounded-2xl p-3.5 font-medium mb-4">
              {isMine ? meta.description : `${performance.singerName} crushed this song with outstanding vocals!`}
            </p>

            {/* Bottom Action / Close Button for Easy Tap on Mobile */}
            <button
              onClick={() => setIsOpen(false)}
              className="w-full py-3 bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-600 hover:to-yellow-600 active:scale-98 text-white font-black text-xs uppercase tracking-wider rounded-2xl transition-all shadow-md cursor-pointer"
            >
              Close
            </button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    portalTarget
  );
};

