import React, { useEffect, useMemo, useRef, useState } from 'react';
import YouTube, { YouTubeProps, YouTubePlayer } from 'react-youtube';
import { useAppStore } from '../store';
import { doc, updateDoc, setDoc, deleteDoc, getDoc, getDocs, collection, query, where, increment, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { createWorkerTimer } from '../lib/workerTimer';
import { PlaybackState } from '../lib/types';
import { Play, Pause, SkipForward, Maximize, Maximize2, Mic2, Music, Sparkles, Bell, Tv, Minimize2, VolumeX, Volume2, ChevronDown, ChevronUp, ThumbsUp, ThumbsDown } from 'lucide-react';
import { SLogo } from './SLogo';
import { generateRoomCode } from '../lib/utils';
import { LivePlayerOverlay } from './LiveInteractions';
import { KaraokeScoreModal } from './KaraokeScoreModal';
import { QRCodeSVG } from 'qrcode.react';
import { motion, AnimatePresence } from 'motion/react';

export default function AppYoutubePlayer({ 
  roomId, 
  isTheater, 
  onToggleTheater,
  subStatus,
  onRequirePremium,
  spotifyStyle
}: { 
  roomId: string; 
  isTheater?: boolean; 
  onToggleTheater?: () => void;
  subStatus?: 'free_trial' | 'premium_active' | 'expired';
  onRequirePremium?: () => void;
  spotifyStyle?: boolean;
}) {
  const { isHost, playbackState, queue, isDisplayDevice, nickname, currentRoom, userId, autoKaraoke } = useAppStore();
  const videoContainerRef = useRef<HTMLDivElement>(null);
  const [lastPlayedSong, setLastPlayedSong] = useState<any>(() => {
    try {
      const saved = localStorage.getItem(`last_played_${roomId}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        const title = (parsed?.title || parsed?.trackName || '').toLowerCase();
        const artist = (parsed?.artist || '').toLowerCase();
        if (title.includes('tonight') && (title.includes('fm static') || artist.includes('fm static'))) {
          localStorage.removeItem(`last_played_${roomId}`);
          return null;
        }
        return parsed;
      }
      return null;
    } catch (e) {
      return null;
    }
  });

  const [localPlaying, setLocalPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(100);
  const skipTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());
  const [isMobilePlayerExpanded, setIsMobilePlayerExpanded] = useState(false);

  const playingSongInQueue = queue.find(q => q.status === 'playing');
  const currentVideoId = playbackState?.currentVideoId || playingSongInQueue?.videoId || null;
  const currentQueueItem = (playbackState?.currentQueueItemId ? queue.find(q => q.id === playbackState.currentQueueItemId) : null) ||
                           playingSongInQueue ||
                           (currentVideoId ? (queue.find(q => q.videoId === currentVideoId && q.status !== 'played') || queue.find(q => q.videoId === currentVideoId)) : null);
  const isSongOwner = Boolean(
    currentQueueItem && (
      (currentQueueItem.addedByUserId && userId && currentQueueItem.addedByUserId === userId) ||
      (!currentQueueItem.addedByUserId && currentQueueItem.addedBy && nickname && currentQueueItem.addedBy.toLowerCase() === nickname.toLowerCase())
    )
  );

  const [likes, setLikes] = useState<string[]>([]);
  const [dislikes, setDislikes] = useState<string[]>([]);
  const [isLiking, setIsLiking] = useState(false);
  const [isDisliking, setIsDisliking] = useState(false);

  useEffect(() => {
    if (!roomId || !currentVideoId) {
      setLikes([]);
      setDislikes([]);
      return;
    }

    const ratingRef = doc(db, `global_ratings`, currentVideoId);
    const unsub = onSnapshot(ratingRef, (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setLikes(data.likes || []);
        setDislikes(data.dislikes || []);
      } else {
        setLikes([]);
        setDislikes([]);
      }
    }, (error) => {
      console.error("Error watching song ratings:", error);
    });

    return () => unsub();
  }, [roomId, currentVideoId]);

  const handleVote = async (isLike: boolean) => {
    if (!roomId || !currentVideoId) return;
    
    if (isLike) setIsLiking(true);
    else setIsDisliking(true);

    try {
      const ratingRef = doc(db, `global_ratings`, currentVideoId);
      const docSnap = await getDoc(ratingRef);
      const targetSong = currentQueueItem || lastPlayedSong;

      if (!docSnap.exists()) {
        await setDoc(ratingRef, {
          videoId: currentVideoId,
          title: targetSong?.title || (targetSong?.trackName ? `${targetSong.trackName} - ${targetSong.artist}` : 'Song'),
          thumbnail: (targetSong?.coverArt || targetSong?.thumbnail) || '',
          channel: targetSong?.channel || targetSong?.artist || '',
          duration: targetSong?.duration || '',
          seconds: targetSong?.seconds || 0,
          likes: isLike ? [userId] : [],
          dislikes: !isLike ? [userId] : [],
          score: isLike ? 1 : -1,
          updatedAt: Date.now()
        });
      } else {
        const data = docSnap.data();
        const currentLikes = data.likes || [];
        const currentDislikes = data.dislikes || [];
        
        let newLikes = [...currentLikes];
        let newDislikes = [...currentDislikes];

        if (isLike) {
          if (newLikes.includes(userId)) {
            newLikes = newLikes.filter((id: string) => id !== userId);
          } else {
            newLikes.push(userId);
            newDislikes = newDislikes.filter((id: string) => id !== userId);
          }
        } else {
          if (newDislikes.includes(userId)) {
            newDislikes = newDislikes.filter((id: string) => id !== userId);
          } else {
            newDislikes.push(userId);
            newLikes = newLikes.filter((id: string) => id !== userId);
          }
        }

        await updateDoc(ratingRef, {
          likes: newLikes,
          dislikes: newDislikes,
          score: newLikes.length - newDislikes.length,
          updatedAt: Date.now()
        });
      }
    } catch (err) {
      console.error("Error submitting rating vote:", err);
    } finally {
      setIsLiking(false);
      setIsDisliking(false);
    }
  };

  const hasLiked = likes.includes(userId);
  const hasDisliked = dislikes.includes(userId);

  useEffect(() => {
    const song = currentQueueItem || (currentVideoId ? queue.find(q => q.videoId === currentVideoId) : null) || queue.find(q => q.status === 'playing');
    if (song) {
      setLastPlayedSong(song);
      try {
        localStorage.setItem(`last_played_${roomId}`, JSON.stringify(song));
      } catch (e) {
        console.warn(e);
      }
    }
  }, [currentQueueItem, queue, currentVideoId, roomId]);

  const playerRef = useRef<YouTubePlayer | null>(null);
  
  // Gapless Playback state & refs to avoid stale interval closures
  const hasTriggeredGaplessRef = useRef(false);
  const isFadingRef = useRef(false);
  const fadeIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const userVolumeRef = useRef<number>(100);
  const currentRoomRef = useRef(currentRoom);
  const isHostRef = useRef(isHost);
  const localUpdateRef = useRef({ serverUpdatedAt: 0, localReceivedAt: Date.now() });
  const maxPlaybackTimeRef = useRef(0);
  const lastScoredQueueItemIdRef = useRef<string | null>(null);
  
  useEffect(() => {
    if (!isFadingRef.current) {
      userVolumeRef.current = volume;
    }
  }, [volume]);

  useEffect(() => {
    currentRoomRef.current = currentRoom;
  }, [currentRoom]);

  useEffect(() => {
    isHostRef.current = isHost;
  }, [isHost]);

  useEffect(() => {
    hasTriggeredGaplessRef.current = false;
    isFadingRef.current = false;
    if (fadeIntervalRef.current) {
      clearInterval(fadeIntervalRef.current);
      fadeIntervalRef.current = null;
    }
    // Restore volume when new song loads
    const player = getSafePlayer();
    if (player && typeof player.setVolume === 'function') {
      player.setVolume(userVolumeRef.current || 100);
    }
  }, [currentVideoId]);

  useEffect(() => {
    maxPlaybackTimeRef.current = 0;
  }, [currentVideoId, playbackState?.currentQueueItemId]);

  useEffect(() => {
    const timer = createWorkerTimer(() => {
      const player = getSafePlayer();
      if (player && typeof player.getCurrentTime === 'function') {
        const curr = player.getCurrentTime() || 0;
        const dur = player.getDuration() || 0;
        if (curr > maxPlaybackTimeRef.current) {
          maxPlaybackTimeRef.current = curr;
        }
        setCurrentTime(curr);
        setDuration(dur);
        if (typeof player.getVolume === 'function' && !isFadingRef.current) {
          setVolumeState(player.getVolume() || 0);
        }

        // Gapless playback check with fade-out
        const room = currentRoomRef.current;
        if (room?.settings?.gaplessEnabled && isHostRef.current && dur > 0 && curr > 0) {
          const transitionSec = room.settings.gaplessTransitionDuration ?? 3;
          const timeLeft = dur - curr;
          
          if (timeLeft <= transitionSec && !hasTriggeredGaplessRef.current) {
            console.log(`[Gapless Playback] Triggering fade out transition. Remaining: ${timeLeft.toFixed(1)}s, limit: ${transitionSec}s`);
            hasTriggeredGaplessRef.current = true;
            isFadingRef.current = true;

            const startVol = typeof player.getVolume === 'function' ? player.getVolume() : (userVolumeRef.current || 100);
            const fadeDurationMs = Math.max(500, Math.min(transitionSec * 1000, timeLeft * 1000));
            const fadeIntervalTime = 100; // ms
            const startTime = Date.now();

            if (fadeIntervalRef.current) clearInterval(fadeIntervalRef.current);

            fadeIntervalRef.current = setInterval(() => {
              const elapsed = Date.now() - startTime;
              const factor = Math.max(0, 1 - (elapsed / fadeDurationMs));
              const nextVol = Math.round(startVol * factor);

              const p = getSafePlayer();
              if (p && typeof p.setVolume === 'function') {
                p.setVolume(nextVol);
              }
              
              if (elapsed >= fadeDurationMs) {
                if (fadeIntervalRef.current) {
                  clearInterval(fadeIntervalRef.current);
                  fadeIntervalRef.current = null;
                }
                
                // Immediately restore the player's volume so the main interval doesn't read 0
                const p = getSafePlayer();
                if (p && typeof p.setVolume === 'function') {
                  p.setVolume(userVolumeRef.current || 100);
                }
                
                isFadingRef.current = false;
                // Advance track after fade out completes
                onEnd({} as any);
              }
            }, fadeIntervalTime);
          }
        } else if (isHostRef.current && dur > 0 && curr > 0 && dur - curr <= 1 && !hasTriggeredGaplessRef.current) {
          hasTriggeredGaplessRef.current = true;
          console.warn("[Background Fallback] Triggering onEnd manually");
          onEnd({} as any);
        }
      }
    }, 1000);
    return () => {
      timer.clear();
      if (fadeIntervalRef.current) {
        clearInterval(fadeIntervalRef.current);
      }
    };
  }, []);

  const getSafePlayer = () => {
    const player = playerRef.current;
    if (!player) return null;
    if (typeof player.getPlayerState !== 'function') return null;
    if (typeof player.getIframe !== 'function') return null;
    try {
      const iframe = player.getIframe();
      if (!iframe || !document.body.contains(iframe)) return null;
      return player;
    } catch (e) {
      return null;
    }
  };


  const advanceToNextSong = async (reason: 'ended' | 'skip' | 'error' = 'ended') => {
    if (!roomId) return;
    const store = useAppStore.getState();
    const { queue, isHost, isDisplayDevice, playbackState, userId: currentUserId, nickname: currentNickname } = store;

    const activeVideoId = playbackState?.currentVideoId || currentVideoId;
    const activeQueueItemId = playbackState?.currentQueueItemId;

    // Identify currently playing / active items in queue
    const currentPlayingItems = queue.filter(q => 
      (activeQueueItemId && q.id === activeQueueItemId) ||
      (q.status === 'playing') ||
      (activeVideoId && q.videoId === activeVideoId && q.status !== 'played')
    );

    const isOwnerOfCurrent = currentPlayingItems.some(q =>
      (q.addedByUserId && currentUserId && q.addedByUserId === currentUserId) ||
      (!q.addedByUserId && q.addedBy && currentNickname && q.addedBy.toLowerCase() === currentNickname.toLowerCase())
    );

    if (!isHost && !isDisplayDevice && !(reason === 'skip' && isOwnerOfCurrent)) {
      store.addToast('Only the host or the user who added this song can skip it.', 'info');
      return;
    }

    try {
      const player = getSafePlayer();
      let playerCurrentTime = 0;
      if (player && typeof player.getCurrentTime === 'function') {
        try {
          playerCurrentTime = player.getCurrentTime() || 0;
        } catch (e) {
          playerCurrentTime = 0;
        }
      }

      let hasScoredThisAdvance = false;

      // Mark all current active items as 'played' in Firestore
      for (const item of currentPlayingItems) {
        if (item.id) {
          const sameItemPlaybackTime =
            playbackState?.currentQueueItemId === item.id &&
            typeof playbackState?.currentPlaybackTime === 'number'
              ? playbackState.currentPlaybackTime +
                (playbackState.isPlaying && localUpdateRef.current.serverUpdatedAt > 0
                  ? Math.max(0, (Date.now() - localUpdateRef.current.localReceivedAt) / 1000)
                  : 0)
              : 0;
          const elapsedSeconds = Math.max(
            playerCurrentTime,
            maxPlaybackTimeRef.current,
            sameItemPlaybackTime
          );

          if (
            reason !== 'error' &&
            elapsedSeconds > 60 &&
            !hasScoredThisAdvance &&
            lastScoredQueueItemIdRef.current !== item.id
          ) {
            hasScoredThisAdvance = true;
            lastScoredQueueItemIdRef.current = item.id;
            try {
              const finalScore = Math.floor(Math.random() * 21) + 80;
              await setDoc(doc(db, `rooms/${roomId}/completedPerformance`, 'latest'), {
                id: `${item.id}_complete`,
                queueItemId: item.id,
                singerUserId: item.addedByUserId || '',
                singerName: item.addedBy || 'Singer',
                songTitle: item.title || 'Karaoke Song',
                score: finalScore,
                timestamp: Date.now()
              });
              if (item.addedByUserId) {
                const partRef = doc(db, `rooms/${roomId}/participants`, item.addedByUserId);
                const partSnap = await getDoc(partRef);
                if (partSnap.exists()) {
                  await updateDoc(partRef, { score: (partSnap.data().score || 0) + finalScore });
                }
              }
            } catch (e) {
              console.error("Score error:", e);
            }
          }

          await setDoc(doc(db, `rooms/${roomId}/queue`, item.id), { 
            status: 'played', 
            playedAt: Date.now() 
          }, { merge: true }).catch(console.error);
        }
      }

      // Find remaining pending items
      const playedIds = new Set(currentPlayingItems.map(i => i.id));
      const pendingQueue = queue.filter(q => 
        !playedIds.has(q.id) &&
        q.id !== activeQueueItemId && 
        q.videoId !== activeVideoId &&
        q.status === 'pending' && 
        !q.isPlaceholder
      );

      pendingQueue.sort((a, b) => (a.addedAt || a.createdAt || 0) - (b.addedAt || b.createdAt || 0));

      if (pendingQueue.length > 0) {
        const nextVideo = pendingQueue[0];
        
        // Update playback state to next song
        await setDoc(doc(db, `rooms/${roomId}/playbackState`, 'current'), {
          currentVideoId: nextVideo.videoId,
          currentQueueItemId: nextVideo.id,
          currentPlaybackTime: 0,
          isPlaying: true,
          updatedAt: Date.now()
        }, { merge: true });

        // Update song status in queue
        await setDoc(doc(db, `rooms/${roomId}/queue`, nextVideo.id), { status: 'playing' }, { merge: true });
      } else {
        // No pending songs left - clear playback state
        await setDoc(doc(db, `rooms/${roomId}/playbackState`, 'current'), {
          currentVideoId: null,
          currentQueueItemId: null,
          currentPlaybackTime: 0,
          isPlaying: false,
          updatedAt: Date.now()
        }, { merge: true });
      }

      // Clear local storage last played cache if queue is empty
      if (pendingQueue.length === 0) {
        try {
          localStorage.removeItem(`last_played_${roomId}`);
        } catch (e) {}
      }
    } catch (err) {
      console.error("Error advancing to next song:", err);
    }
  };

  const playNext = () => {
    advanceToNextSong('skip');
  };

  const playPrevious = () => {
    const player = getSafePlayer();
    if (player && typeof player.seekTo === 'function') {
      player.seekTo(0);
    }
  };

  const stopStreaming = async () => {
    if (!isHost) return;
    const player = getSafePlayer();
    if (player && typeof player.stopVideo === 'function') {
      player.stopVideo();
    }
    // Delete current queue item
    if (currentQueueItem) {
       const currentRef = doc(db, `rooms/${roomId}/queue`, currentQueueItem.id);
       updateDoc(currentRef, { status: 'played', playedAt: Date.now() }).catch(console.error);
    }
    // clear playback state
    const ref = doc(db, `rooms/${roomId}/playbackState`, 'current');
    await updateDoc(ref, {
      currentVideoId: null,
      currentPlaybackTime: 0,
      isPlaying: false,
      updatedAt: Date.now()
    });
  };

  const seekTo = (seconds: number) => {
    if (!isHost) return;
    const player = getSafePlayer();
    if (player && typeof player.seekTo === 'function') {
      player.seekTo(seconds, true);
    }
  };

  const setVolume = (vol: number) => {
    if (!isHost) return;
    const player = getSafePlayer();
    if (player && typeof player.setVolume === 'function') {
      player.setVolume(vol);
      setVolumeState(vol);
    }
  };

  const formatTime = (timeInSeconds: number) => {
    if (!timeInSeconds || isNaN(timeInSeconds)) return "0:00";
    const m = Math.floor(timeInSeconds / 60);
    const s = Math.floor(timeInSeconds % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const SUGGESTED_SONGS = [
    {
      videoId: "Tiaby1lXiVU",
      title: "Dancing Queen - ABBA (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/Tiaby1lXiVU/mqdefault.jpg",
      channel: "Musisi Karaoke",
      duration: "4:14",
      seconds: 254
    },
    {
      videoId: "TBxAAOOJzL8",
      title: "Sweet Child O' Mine - Guns N' Roses (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/TBxAAOOJzL8/mqdefault.jpg",
      channel: "Musisi Karaoke",
      duration: "6:07",
      seconds: 367
    },
    {
      videoId: "96d9nUfSvkk",
      title: "Bohemian Rhapsody - Queen (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/96d9nUfSvkk/mqdefault.jpg",
      channel: "Musisi Karaoke",
      duration: "6:11",
      seconds: 371
    },
    {
      videoId: "2QXYrut1PLs",
      title: "Can't Help Falling in Love - Elvis Presley (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/2QXYrut1PLs/mqdefault.jpg",
      channel: "Musisi Karaoke",
      duration: "3:06",
      seconds: 186
    },
    {
      videoId: "B3O1OlTWXSA",
      title: "Rolling in The Deep - Adele (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/B3O1OlTWXSA/mqdefault.jpg",
      channel: "Musisi Karaoke",
      duration: "4:22",
      seconds: 262
    },
    {
      videoId: "8Bd6qbR-3BY",
      title: "All Of Me - John Legend (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/8Bd6qbR-3BY/mqdefault.jpg",
      channel: "Musisi Karaoke",
      duration: "5:01",
      seconds: 301
    },
    {
      videoId: "5QBn1B-6cPc",
      title: "Perfect - Ed Sheeran (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/5QBn1B-6cPc/mqdefault.jpg",
      channel: "Musisi Karaoke",
      duration: "4:38",
      seconds: 278
    },
    {
      videoId: "DIC1AzEgnnw",
      title: "Just The Way You Are - Bruno Mars (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/DIC1AzEgnnw/mqdefault.jpg",
      channel: "Musisi Karaoke",
      duration: "3:54",
      seconds: 234
    },
    {
      videoId: "Kq8zlXS2bUg",
      title: "Talking To The Moon - Bruno Mars (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/Kq8zlXS2bUg/mqdefault.jpg",
      channel: "Musisi Karaoke",
      duration: "3:49",
      seconds: 229
    },
    {
      videoId: "xor3sfFCdIk",
      title: "Love Story - Taylor Swift (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/xor3sfFCdIk/mqdefault.jpg",
      channel: "EdKara",
      duration: "3:55",
      seconds: 235
    },
    {
      videoId: "w-bGMo4q-aA",
      title: "Stayin' Alive - Bee Gees (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/w-bGMo4q-aA/mqdefault.jpg",
      channel: "Atomic Karaoke",
      duration: "3:50",
      seconds: 230
    },
    {
      videoId: "k7aQR_2UHL0",
      title: "Hotel California - Eagles (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/k7aQR_2UHL0/mqdefault.jpg",
      channel: "Miditech Karaoke",
      duration: "6:26",
      seconds: 386
    },
    {
      videoId: "NgsfuwjPlCY",
      title: "Careless Whisper - George Michael (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/NgsfuwjPlCY/mqdefault.jpg",
      channel: "Musisi Karaoke",
      duration: "4:55",
      seconds: 295
    },
    {
      videoId: "R9tH0cwgYNA",
      title: "Creep - Radiohead (Piano Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/R9tH0cwgYNA/mqdefault.jpg",
      channel: "KaraoKeysPH",
      duration: "5:13",
      seconds: 313
    },
    {
      videoId: "CSmaRJ5O9nQ",
      title: "Let It Go - Frozen (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/CSmaRJ5O9nQ/mqdefault.jpg",
      channel: "Musisi Karaoke",
      duration: "4:08",
      seconds: 248
    },
    {
      videoId: "RZilucf-3no",
      title: "Hallelujah - Leonard Cohen (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/RZilucf-3no/mqdefault.jpg",
      channel: "PianoNest",
      duration: "3:53",
      seconds: 233
    },
    {
      videoId: "I4RwbQ9zUEU",
      title: "Wonderwall - Oasis (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/I4RwbQ9zUEU/mqdefault.jpg",
      channel: "CC Karaoke",
      duration: "4:21",
      seconds: 261
    },
    {
      videoId: "c7qAHxBt-z4",
      title: "My Way - Frank Sinatra (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/c7qAHxBt-z4/mqdefault.jpg",
      channel: "Atomic Karaoke",
      duration: "4:47",
      seconds: 287
    },
    {
      videoId: "1x1d8WqHU_s",
      title: "Yellow - Coldplay (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/1x1d8WqHU_s/mqdefault.jpg",
      channel: "Agaw Music Karaoke",
      duration: "4:33",
      seconds: 273
    },
    {
      videoId: "RSP_Ld0drEs",
      title: "Yesterday - The Beatles (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/RSP_Ld0drEs/mqdefault.jpg",
      channel: "Acoustic Lounge",
      duration: "2:34",
      seconds: 154
    },
    {
      videoId: "UcWEfvu6F_s",
      title: "Sweet Caroline - Neil Diamond (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/UcWEfvu6F_s/mqdefault.jpg",
      channel: "Atomic Karaoke",
      duration: "3:45",
      seconds: 225
    },
    {
      videoId: "oVAyWQHzHJI",
      title: "Livin' on a Prayer - Bon Jovi (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/oVAyWQHzHJI/mqdefault.jpg",
      channel: "Mihai Doboga",
      duration: "4:26",
      seconds: 266
    },
    {
      videoId: "2HGEFy7aXwc",
      title: "Billie Jean - Michael Jackson (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/2HGEFy7aXwc/mqdefault.jpg",
      channel: "Karaoke Original",
      duration: "6:27",
      seconds: 387
    },
    {
      videoId: "hPp_SbVp8Os",
      title: "Bad Guy - Billie Eilish (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/hPp_SbVp8Os/mqdefault.jpg",
      channel: "anz works",
      duration: "3:32",
      seconds: 212
    },
    {
      videoId: "Zn3hp1BSFV8",
      title: "Africa - Toto (Karaoke Version)",
      thumbnail: "https://i.ytimg.com/vi/Zn3hp1BSFV8/mqdefault.jpg",
      channel: "Chris Jackson Music",
      duration: "5:24",
      seconds: 324
    }
  ];

  const handleAddSuggestion = async (video: typeof SUGGESTED_SONGS[0]) => {
    const isOnline = useAppStore.getState().isOnline;
    if (!isOnline) {
      useAppStore.getState().addToast('Waiting for connection...', 'error');
      return;
    }
    if (addedIds.has(video.videoId)) return;
    
    const queueId = generateRoomCode(10);
    const qDoc = doc(db, `rooms/${roomId}/queue`, queueId);
    await setDoc(qDoc, {
      id: queueId,
      videoId: video.videoId,
      title: video.title,
      thumbnail: video.thumbnail,
      channel: video.channel,
      duration: video.duration,
      seconds: video.seconds,
      addedBy: nickname || 'Guest',
      addedByUserId: userId,
      status: 'pending',
      addedAt: Date.now(),
      addedAtSongsCompleted: useAppStore.getState().currentRoom?.songsCompleted || 0
    });

    setAddedIds(prev => new Set(prev).add(video.videoId));
  };

  // Auto-resolve video ID if it's a placeholder (resolve_..., sp_..., etc.)
  useEffect(() => {
    if (!roomId || !currentVideoId) return;
    const isStandardYtId = currentVideoId.length === 11 && !currentVideoId.startsWith('sp_') && !currentVideoId.startsWith('it_') && !currentVideoId.startsWith('dz_') && !currentVideoId.startsWith('resolve_');
    const needsResolve = !isStandardYtId && (
      currentVideoId.startsWith('resolve_') || 
      currentVideoId.startsWith('sp_') || 
      currentVideoId.startsWith('it_') || 
      currentVideoId.startsWith('dz_')
    );

    if (needsResolve && currentQueueItem) {
      const trackName = currentQueueItem.trackName || currentQueueItem.title || '';
      const artist = currentQueueItem.artist || currentQueueItem.channel || '';

      fetch(`/api/resolve-youtube?trackName=${encodeURIComponent(trackName)}&artist=${encodeURIComponent(artist)}&karaoke=true`)
        .then(res => res.json())
        .then(async (data) => {
          if (data && data.videoId && data.videoId.length === 11) {
            const realVideoId = data.videoId;
            if (currentQueueItem.id) {
              await updateDoc(doc(db, `rooms/${roomId}/queue`, currentQueueItem.id), {
                videoId: realVideoId,
                duration: data.duration || currentQueueItem.duration,
                seconds: data.seconds || currentQueueItem.seconds
              }).catch(console.error);
            }
            await setDoc(doc(db, `rooms/${roomId}/playbackState`, 'current'), {
              currentVideoId: realVideoId,
              currentQueueItemId: currentQueueItem?.id || null,
              isPlaying: true,
              updatedAt: Date.now()
            }, { merge: true }).catch(console.error);
          }
        })
        .catch(err => console.error("Error auto-resolving video ID in player:", err));
    }
  }, [currentVideoId, currentQueueItem?.id, roomId]);

  // Auto-start next video if queue has items and nothing is playing, or auto-repair playbackState
  useEffect(() => {
    if (!roomId) return;
    if (!isHost && !isDisplayDevice) return;

    // Auto-repair: If queue has a song marked as 'playing' but playbackState was missing or cleared
    if (!playbackState?.currentVideoId && playingSongInQueue) {
      const ref = doc(db, `rooms/${roomId}/playbackState`, 'current');
      setDoc(ref, {
        currentVideoId: playingSongInQueue.videoId,
        currentQueueItemId: playingSongInQueue.id,
        currentPlaybackTime: 0,
        isPlaying: true,
        updatedAt: Date.now()
      }, { merge: true }).catch(console.error);
      return;
    }

    if (!currentVideoId || (playbackState && !playbackState.currentVideoId && !playingSongInQueue)) {
      const pendingQueue = queue.filter(q => q.status === 'pending' && !q.isPlaceholder);
      if (pendingQueue.length > 0) {
        const nextVideo = pendingQueue[0];
        
        // Mark next video as playing
        const ref = doc(db, `rooms/${roomId}/playbackState`, 'current');
        setDoc(ref, {
          currentVideoId: nextVideo.videoId,
          currentQueueItemId: nextVideo.id,
          currentPlaybackTime: 0,
          isPlaying: true,
          updatedAt: Date.now()
        }, { merge: true }).catch(console.error);

        // Mark as playing in queue
        const qRef = doc(db, `rooms/${roomId}/queue`, nextVideo.id);
        setDoc(qRef, { status: 'playing' }, { merge: true }).catch(console.error);
      }
    }
  }, [queue, currentVideoId, roomId, playbackState?.currentVideoId, playingSongInQueue, isHost, isDisplayDevice]);

  // Guest periodic synchronization loop with tight drift correction (< 0.4s)
  useEffect(() => {
    if (isHost) return;
    if (!playbackState || !currentVideoId) return;

    // Keep local receive time updated for zero-clock-skew estimation
    if (playbackState.updatedAt !== localUpdateRef.current.serverUpdatedAt) {
      localUpdateRef.current = { serverUpdatedAt: playbackState.updatedAt, localReceivedAt: Date.now() };
    }

    const syncGuest = () => {
      const player = getSafePlayer();
      if (!player) return;

      try {
        const isGuest = !isHost && !isDisplayDevice;
        if (isGuest) {
          try {
            if (typeof player.mute === 'function' && typeof player.isMuted === 'function' && !player.isMuted()) {
              player.mute();
            }
            if (typeof player.setVolume === 'function' && typeof player.getVolume === 'function' && player.getVolume() > 0) {
              player.setVolume(0);
            }
          } catch (e) {}
        }

        // Play/Pause sync
        const state = typeof player.getPlayerState === 'function' ? player.getPlayerState() : -1;
        // 1 is playing, 2 is paused, 3 is buffering
        if (playbackState.isPlaying && state !== 1 && state !== 3) {
          player.playVideo();
        } else if (!playbackState.isPlaying && state === 1) {
          player.pauseVideo();
        }

        // Real-time drift correction for zero-lag lyrics
        const currentTime = typeof player.getCurrentTime === 'function' ? player.getCurrentTime() : null;
        if (typeof currentTime !== 'number' || isNaN(currentTime)) return;

        // Use local receive time instead of system clock comparison to bypass clock drift
        const elapsedSinceUpdate = (Date.now() - localUpdateRef.current.localReceivedAt) / 1000;
        // Network latency heuristic (approx 200ms)
        const expectedTime = playbackState.isPlaying 
          ? playbackState.currentPlaybackTime + elapsedSinceUpdate + 0.2
          : playbackState.currentPlaybackTime;

        const diff = expectedTime - currentTime; // positive if guest is behind, negative if guest is ahead
        const absDrift = Math.abs(diff);
        
        // Proportional dynamic playback rate tuning to catch up smoothly with 0 loading/buffering
        if (absDrift > 4.5 && typeof player.seekTo === 'function') {
          // Emergency seek only for massive latency jump (> 4.5s)
          player.seekTo(expectedTime, true);
          if (typeof player.setPlaybackRate === 'function') player.setPlaybackRate(1.0);
        } else if (typeof player.setPlaybackRate === 'function' && playbackState.isPlaying) {
          if (diff > 0.15) {
            // Guest behind host (e.g. 0.15s to 4.5s delay)
            // MUST use standard YouTube API rates (1.25, 1.5) as custom rates (like 1.18) are ignored!
            let rate = 1.0;
            if (diff > 1.5) rate = 1.5;
            else if (diff > 0.15) rate = 1.25;
            player.setPlaybackRate(rate);
          } else if (diff < -0.15) {
            // Guest ahead of host -> slow down smoothly
            let rate = 1.0;
            if (diff < -1.5) rate = 0.5;
            else if (diff < -0.15) rate = 0.75;
            player.setPlaybackRate(rate);
          } else {
            // Perfectly aligned (within +/- 0.15s) -> normal speed!
            player.setPlaybackRate(1.0);
          }
        }
      } catch (e) {
        // Safe catch
      }
    };

    // Execute immediately on playbackState update
    syncGuest();

    // Run fast sync timer (every 500ms) for real-time smooth playback rate adjustment
    const timer = createWorkerTimer(syncGuest, 500);
    return () => timer.clear();
  }, [playbackState, isHost, isDisplayDevice, currentVideoId]);

  // Host syncing loop with frequent time broadcasts (every 1s or on state/drift change)
  useEffect(() => {
    if (!isHost || !playbackState || !currentVideoId) return;

    const timer = createWorkerTimer(() => {
      const player = getSafePlayer();
      if (!player) return;
      
      try {
        const state = typeof player.getPlayerState === 'function' ? player.getPlayerState() : -1;
        const isPlaying = state === 1;
        const currentTime = typeof player.getCurrentTime === 'function' ? player.getCurrentTime() : null;
        if (typeof currentTime !== 'number' || isNaN(currentTime)) return;

        const timeSinceLastUpdate = Date.now() - playbackState.updatedAt;
        const timeDiff = Math.abs((playbackState.currentPlaybackTime || 0) - currentTime);
        
        if (
          playbackState.isPlaying !== isPlaying || 
          timeSinceLastUpdate > 1000 || 
          timeDiff > 0.6
        ) {
          const ref = doc(db, `rooms/${roomId}/playbackState`, 'current');
          updateDoc(ref, {
            isPlaying,
            currentPlaybackTime: currentTime,
            updatedAt: Date.now()
          }).catch(console.error);
        }
      } catch (e) {
        console.warn("Host sync interval error: ", e);
      }
    }, 800);

    return () => timer.clear();
  }, [isHost, playbackState, roomId, currentVideoId]);

  const stateRef = useRef({ queue, currentVideoId, autoKaraoke, currentRoom, isHost, isDisplayDevice, playbackState });
  useEffect(() => {
    stateRef.current = { queue, currentVideoId, autoKaraoke, currentRoom, isHost, isDisplayDevice, playbackState };
  }, [queue, currentVideoId, autoKaraoke, currentRoom, isHost, isDisplayDevice, playbackState]);

  useEffect(() => {
    if (!currentVideoId && playerRef.current) {
      try {
        if (typeof playerRef.current.pauseVideo === 'function') {
          playerRef.current.pauseVideo();
        }
      } catch (e) {}
    }
  }, [currentVideoId]);

  const onReady: YouTubeProps['onReady'] = (event) => {
    playerRef.current = event.target;
    const isGuest = !stateRef.current.isHost && !isDisplayDevice;
    if (isGuest) {
      try {
        if (typeof event.target.mute === 'function') event.target.mute();
        if (typeof event.target.setVolume === 'function') event.target.setVolume(0);
      } catch (e) {}
    } else {
      try {
        if (typeof event.target.unMute === 'function') event.target.unMute();
        if (typeof event.target.setVolume === 'function') event.target.setVolume(userVolumeRef.current || 100);
      } catch (e) {}
    }
    
    const pState = stateRef.current.playbackState;
    if (stateRef.current.currentVideoId && pState?.isPlaying !== false) {
      try {
        // Compute expected time on ready to eliminate the 1-second lag, ignoring clock skew
        const elapsed = localUpdateRef.current.serverUpdatedAt > 0 ? (Date.now() - localUpdateRef.current.localReceivedAt) / 1000 : 0;
        const targetTime = (pState?.currentPlaybackTime || 0) + (pState?.isPlaying ? elapsed + 0.2 : 0);
        if (targetTime > 0.1 && typeof event.target.seekTo === 'function') {
          event.target.seekTo(targetTime, true);
        }
        event.target.playVideo();
      } catch (e) {
        console.warn("Autoplay onReady failed:", e);
      }
    }
  };

  const onStateChange: YouTubeProps['onStateChange'] = (event) => {
    // 0 is ENDED, 1 is PLAYING, 2 is PAUSED
    if (event.data === 0) {
      setIsTransitioning(true);
      onEnd(event);
      return;
    }

    if (event.data === 1 && subStatus === 'expired') {
      try {
        event.target.pauseVideo();
      } catch (e) {
        console.error("Pause on state change fail:", e);
      }
      setLocalPlaying(false);
      if (onRequirePremium) {
        onRequirePremium();
      }
      return;
    }

    setLocalPlaying(event.data === 1);
    
    if ((stateRef.current.isHost || isDisplayDevice) && stateRef.current.playbackState) {
      const isPlaying = event.data === 1;
      const latestTime = typeof event.target.getCurrentTime === 'function' ? event.target.getCurrentTime() || 0 : 0;
      if (latestTime > maxPlaybackTimeRef.current) {
        maxPlaybackTimeRef.current = latestTime;
      }
      const ref = doc(db, `rooms/${roomId}/playbackState`, 'current');
      updateDoc(ref, {
        isPlaying,
        currentPlaybackTime: latestTime,
        updatedAt: Date.now()
      }).catch(console.error);
    } else if (!stateRef.current.isHost && !isDisplayDevice && stateRef.current.playbackState) {
      // If guest just started playing or buffered, verify alignment
      const pState = stateRef.current.playbackState;
      if (pState.isPlaying && typeof event.target.getCurrentTime === 'function' && typeof event.target.seekTo === 'function') {
        const currentTime = event.target.getCurrentTime();
        if (currentTime > maxPlaybackTimeRef.current) {
          maxPlaybackTimeRef.current = currentTime;
        }
        const elapsed = localUpdateRef.current.serverUpdatedAt > 0 ? (Date.now() - localUpdateRef.current.localReceivedAt) / 1000 : 0;
        const targetTime = pState.currentPlaybackTime + elapsed + 0.2;
        if (Math.abs(currentTime - targetTime) > 5.0) {
          event.target.seekTo(targetTime, true);
        }
      }
    }
  };

  const onEnd: YouTubeProps['onEnd'] = async () => {
    await advanceToNextSong('ended');
  };

  const onError: YouTubeProps['onError'] = (event) => {
     console.error("YouTube Player Error", event.data);
     setErrorMsg("Video restricted or unavailable. Skipping to next song...");
     setTimeout(() => {
       setErrorMsg(null);
       advanceToNextSong('error');
     }, 2000);
  };

  const [isTransitioning, setIsTransitioning] = useState(false);
  const prevVideoRef = useRef(currentVideoId);
  const [isFullscreenNative, setIsFullscreenNative] = useState(false);
  const [fakeFullscreen, setFakeFullscreen] = useState(false);
  const isFullscreen = isFullscreenNative || fakeFullscreen;
  const [isPortrait, setIsPortrait] = useState(() => {
    return typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false;
  });

  useEffect(() => {
    const handleResize = () => {
      setIsPortrait(window.innerHeight > window.innerWidth);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const wasIframeFullscreenRef = useRef(false);

  useEffect(() => {
    const handleFullscreenChange = () => {
      const currentElement = document.fullscreenElement || (document as any).webkitFullscreenElement;
      const isCurrentlyFullscreen = !!currentElement;
      setIsFullscreenNative(isCurrentlyFullscreen);

      const player = getSafePlayer();
      const iframe = player && typeof player.getIframe === 'function' ? player.getIframe() : null;
      const isIframeCurrentlyFullscreen = iframe ? currentElement === iframe : false;

      if (wasIframeFullscreenRef.current && !isIframeCurrentlyFullscreen) {
        // If the user minimized the YouTube native view, automatically minimize the app container as well!
        const exitFn = document.exitFullscreen || (document as any).webkitExitFullscreen;
        if (exitFn && (document.fullscreenElement || (document as any).webkitFullscreenElement)) {
          try {
            const p = exitFn.call(document);
            if (p && typeof p.catch === 'function') {
              p.catch((err: any) => console.error(err));
            }
          } catch (err) {
            console.error("Exit container fullscreen after iframe exit failed:", err);
          }
        }
      }

      wasIframeFullscreenRef.current = isIframeCurrentlyFullscreen;

      if (!isCurrentlyFullscreen) {
         const orientation = (screen as any).orientation || (window.screen as any).orientation;
         if (orientation && typeof orientation.unlock === 'function') {
            try {
               orientation.unlock();
            } catch (e) {}
         }
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    };
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (currentVideoId && currentVideoId !== prevVideoRef.current) {
      setIsTransitioning(true);
      timer = setTimeout(() => setIsTransitioning(false), 3000);
    } else if (!currentVideoId) {
      setIsTransitioning(false);
    }
    prevVideoRef.current = currentVideoId;
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [currentVideoId]);

  useEffect(() => {
    if (!isTransitioning) return;
    const safetyTimer = setTimeout(() => setIsTransitioning(false), 4500);
    return () => clearTimeout(safetyTimer);
  }, [isTransitioning]);

  // Forcibly play the video whenever the video ID changes or isPlaying is active, to guarantee continuous autoplay!
  useEffect(() => {
    const player = getSafePlayer();
    if (player && currentVideoId && playbackState?.isPlaying) {
      try {
        const state = player.getPlayerState();
        if (state !== 1 && state !== 3) { // 1 is playing, 3 is buffering
          player.playVideo();
        }
      } catch (e) {
        console.error("Autoplay trigger failed:", e);
      }
    }
  }, [currentVideoId, playbackState?.isPlaying, playbackState?.updatedAt]);

  const toggleFullScreen = async () => {
    const orientation = (screen as any).orientation || (window.screen as any).orientation;
    if (!isFullscreenNative && !fakeFullscreen) {
      let success = false;
      if (videoContainerRef.current) {
        if (typeof videoContainerRef.current.requestFullscreen === 'function') {
          try {
            await videoContainerRef.current.requestFullscreen();
            success = true;
          } catch (err) {
            console.log("Container fullscreen error:", err);
          }
        } else if (typeof (videoContainerRef.current as any).webkitRequestFullscreen === 'function') {
          try {
            (videoContainerRef.current as any).webkitRequestFullscreen();
            success = true;
          } catch (e) {}
        }
      }

      if (!success) {
        // Try requesting fullscreen on the iframe element if container fails (supported on some iOS / mobile browsers)
        const player = getSafePlayer();
        const iframe = player && typeof player.getIframe === 'function' ? player.getIframe() : null;
        if (iframe) {
          if (typeof iframe.requestFullscreen === 'function') {
            try {
              await iframe.requestFullscreen();
              success = true;
            } catch (err) {}
          } else if (typeof (iframe as any).webkitRequestFullscreen === 'function') {
            try {
              (iframe as any).webkitRequestFullscreen();
              success = true;
            } catch (err) {}
          }
        }
      }

      if (!success) {
        setFakeFullscreen(true);
      }
      if (orientation && typeof orientation.lock === 'function') {
        orientation.lock('landscape').catch(err => {});
      }
    } else {
      if (fakeFullscreen) {
        setFakeFullscreen(false);
      }
      const isNative = !!(document.fullscreenElement || (document as any).webkitFullscreenElement);
      if (isNative) {
        const exitFn = document.exitFullscreen || (document as any).webkitExitFullscreen;
        if (exitFn) {
          try {
            const p = exitFn.call(document);
            if (p && typeof p.catch === 'function') {
              p.catch((err: any) => console.log(err));
            }
          } catch (e) {}
        }
      }
      if (orientation && typeof orientation.unlock === 'function') {
        try {
          orientation.unlock();
        } catch (e) {}
      }
    }
  };

  const handleNotifySinger = async () => {
    if (!roomId || !currentQueueItem?.addedByUserId) return;
    try {
      await updateDoc(doc(db, `rooms/${roomId}`), {
        notifyUserId: currentQueueItem.addedByUserId,
        notifyTimestamp: Date.now()
      });
      useAppStore.getState().addToast('Singer notified!', 'success');
    } catch (err) {
      console.error(err);
    }
  };

  const handleSkip = () => {
    advanceToNextSong('skip');
  };

  const togglePlay = () => {
    const player = getSafePlayer();
    if (!player) return;
    try {
      const state = player.getPlayerState();
      const isCurrentlyPlaying = state === 1;
      const nextPlayingState = !isCurrentlyPlaying;

      if (nextPlayingState) {
        if (subStatus === 'expired') {
          if (onRequirePremium) {
            onRequirePremium();
          }
          return;
        }
        if (typeof player.unMute === 'function') player.unMute();
        if (typeof player.setVolume === 'function') player.setVolume(userVolumeRef.current || 100);
        player.playVideo();
      } else {
        player.pauseVideo();
      }

      setLocalPlaying(nextPlayingState);

      const ref = doc(db, `rooms/${roomId}/playbackState`, 'current');
      setDoc(ref, {
        isPlaying: nextPlayingState,
        currentPlaybackTime: typeof player.getCurrentTime === 'function' ? player.getCurrentTime() : 0,
        updatedAt: Date.now()
      }, { merge: true }).catch(console.error);
    } catch (e) {
      console.warn("togglePlay failed: ", e);
    }
  };

  const isGuest = !isHost && !isDisplayDevice;
  const hasVideoId = Boolean(currentVideoId);
  const opts: YouTubeProps['opts'] = useMemo(() => ({
    height: '100%',
    width: '100%',
    playerVars: {
      autoplay: hasVideoId ? 1 : 0,
      modestbranding: 1,
      rel: 0,
      fs: 0,
      playsinline: 1,
      controls: 0,
      disablekb: 1,
      iv_load_policy: 3,
      mute: isGuest ? 1 : 0,
      origin: window.location.origin,
    },
  }), [hasVideoId, isGuest]);

  const renderEmptyState = () => {
    if (spotifyStyle) return null;
    return (
      <div className="absolute inset-0 z-30 flex flex-col bg-black">
        <div className="flex-1 w-full h-full flex items-center justify-center text-white overflow-hidden group">
          <div className="text-center">
             <SLogo className="w-12 h-12 sm:w-16 sm:h-16 text-[#ff0000] mx-auto mb-4" />
             <p className="text-[#FFFFFF] text-sm sm:text-base uppercase tracking-widest font-bold">Queue is empty</p>
             <p className="text-[#FFFFFF]/30 text-xs sm:text-sm mt-1 mb-6">Add a song to start the party</p>
             
             {!showSuggestions ? (
               <button 
                 onClick={() => setShowSuggestions(true)}
                 className="px-6 py-2.5 bg-[#ff0000] text-white rounded-full font-bold text-xs uppercase tracking-widest hover:bg-[#cc0000] transition-all transform hover:scale-105 shadow-lg shadow-[#ff0000]/20 flex items-center gap-2 mx-auto"
               >
                 <Sparkles className="w-4 h-4" />
                 Suggest Songs
               </button>
             ) : (
               <div className="w-full max-w-5xl mx-auto px-4 absolute inset-0 bg-black/90 z-30 flex flex-col p-6 overflow-hidden">
                  <div className="flex items-center justify-between mb-4 shrink-0">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-5 h-5 text-[#ff0000]" />
                      <span className="text-sm font-bold text-white uppercase tracking-widest">Karaoke Suggestions</span>
                    </div>
                    <button 
                      onClick={() => setShowSuggestions(false)} 
                      className="px-4 py-1.5 bg-white/10 hover:bg-white/20 text-white text-[10px] font-bold uppercase tracking-widest rounded-full transition-colors"
                    >
                      Close
                    </button>
                  </div>
                  <div className="flex-1 overflow-y-auto grid grid-cols-2 xs:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-4 pr-2 custom-scrollbar">
                    {SUGGESTED_SONGS.map((song, idx) => (
                      <div key={`suggested-song-${song.videoId}-${idx}`} className="bg-white/5 rounded-2xl p-2.5 border border-white/10 flex flex-col gap-3 group/song hover:bg-white/10 transition-colors">
                         <div className="relative aspect-video rounded-xl overflow-hidden">
                           <img src={song.thumbnail} className="w-full h-full object-cover transition-transform group-hover/song:scale-110" />
                           <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/song:opacity-100 transition-opacity flex items-center justify-center">
                             <Music className="w-6 h-6 text-[#ff0000]" />
                           </div>
                         </div>
                         <div className="flex-1 flex flex-col gap-1 min-w-0">
                           <p className="text-[11px] font-bold text-white line-clamp-2 text-left leading-tight">{song.title}</p>
                           <p className="text-[9px] text-white/40 text-left font-medium">{song.channel}</p>
                         </div>
                         <button 
                           onClick={() => handleAddSuggestion(song)}
                           disabled={addedIds.has(song.videoId)}
                           className={`w-full py-2 rounded-xl text-[10px] font-black uppercase tracking-tighter transition-all shadow-lg ${
                             addedIds.has(song.videoId) 
                               ? 'bg-green-500 text-white scale-95 opacity-80' 
                               : 'bg-white text-black hover:bg-[#ff0000] hover:text-white transform group-hover/song:translate-y-[-2px]'
                           }`}
                         >
                           {addedIds.has(song.videoId) ? 'Added ✓' : 'Add to queue'}
                         </button>
                      </div>
                    ))}
                  </div>
                </div>
             )}
          </div>

          {/* Centered Floating Bar: Like, Dislike, Theater, Fullscreen */}
          <div className="absolute bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center justify-center gap-1.5 sm:gap-2 bg-black/75 backdrop-blur-md px-3.5 py-1.5 rounded-full border border-white/20 shadow-2xl pointer-events-auto transition-all max-w-[95%] select-none">
            {/* Like */}
            <button
              onClick={(e) => { e.stopPropagation(); handleVote(true); }}
              disabled={isLiking || !currentVideoId}
              className={`px-2.5 sm:px-3 py-1 flex items-center gap-1.5 rounded-full transition-all text-xs font-bold cursor-pointer disabled:opacity-50 ${
                hasLiked ? 'bg-[#ff0000] text-white shadow-sm scale-105' : 'text-white/80 hover:text-white hover:bg-white/20 active:scale-95'
              }`}
              title="Like"
            >
              <ThumbsUp className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${hasLiked ? 'fill-white' : ''}`} />
              <span className="font-black text-xs">{likes.length}</span>
            </button>

            {/* Dislike */}
            <button
              onClick={(e) => { e.stopPropagation(); handleVote(false); }}
              disabled={isDisliking || !currentVideoId}
              className={`px-2.5 sm:px-3 py-1 flex items-center gap-1.5 rounded-full transition-all text-xs font-bold cursor-pointer disabled:opacity-50 ${
                hasDisliked ? 'bg-zinc-700 text-white shadow-sm scale-105' : 'text-white/80 hover:text-white hover:bg-white/20 active:scale-95'
              }`}
              title="Dislike"
            >
              <ThumbsDown className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${hasDisliked ? 'fill-white' : ''}`} />
              <span className="font-black text-xs">{dislikes.length}</span>
            </button>

            {/* Divider */}
            <div className="w-[1px] h-4 bg-white/25 mx-0.5" />

            {/* Theater Mode */}
            {onToggleTheater && (
              <button 
                onClick={(e) => { e.stopPropagation(); onToggleTheater(); }} 
                className={`p-1.5 flex items-center justify-center text-white/80 hover:text-white hover:bg-white/20 rounded-full transition-all cursor-pointer active:scale-95 ${
                  isTheater ? 'text-[#ff0000]' : ''
                }`}
                title={isTheater ? "Exit Theater Mode" : "Theater Mode"}
              >
                <Tv className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
            )}

            {/* Full Screen */}
            <button 
              onClick={(e) => { e.stopPropagation(); toggleFullScreen(); }} 
              className="p-1.5 flex items-center justify-center text-white/80 hover:text-white hover:bg-white/20 rounded-full transition-all cursor-pointer active:scale-95"
              title={isFullscreen ? "Exit Full Screen" : "Full Screen"}
            >
              <Maximize2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          </div>
          {isFullscreen && (
            <button 
              onClick={toggleFullScreen}
              className="absolute top-4 left-4 z-[9999] px-4 py-2 bg-[#ff0000] hover:bg-[#cc0000] text-white rounded-full flex items-center gap-2 font-bold text-xs uppercase shadow-lg transition-all hover:scale-110 pointer-events-auto cursor-pointer animate-fade-in"
            >
              <Minimize2 className="w-4 h-4" />
              <span>Exit Full Screen</span>
            </button>
          )}
          {isTheater && !isFullscreen && onToggleTheater && (
            <button 
              onClick={onToggleTheater}
              className="absolute top-4 left-4 z-[9999] px-4 py-2 bg-[#ff0000] hover:bg-[#cc0000] text-white rounded-full flex items-center gap-2 font-bold text-xs uppercase shadow-lg transition-all hover:scale-110 pointer-events-auto cursor-pointer animate-fade-in"
            >
              <Minimize2 className="w-4 h-4" />
              <span>Exit Theater</span>
            </button>
          )}
          <LivePlayerOverlay roomId={roomId} />
        </div>

        {/* Add custom fullscreen and theater toggle controls on top right or top left so empty state can still be managed */}
        <div className="absolute top-4 left-4 z-[9999] flex gap-2">
          {isFullscreen && (
            <button 
              onClick={toggleFullScreen}
              className="px-4 py-2 bg-[#ff0000] hover:bg-[#cc0000] text-white rounded-full flex items-center gap-2 font-bold text-xs uppercase shadow-lg transition-all hover:scale-110 pointer-events-auto cursor-pointer animate-fade-in"
            >
              <Minimize2 className="w-4 h-4" />
              <span>Exit Full Screen</span>
            </button>
          )}
          {isTheater && !isFullscreen && onToggleTheater && (
            <button 
              onClick={onToggleTheater}
              className="px-4 py-2 bg-[#ff0000] hover:bg-[#cc0000] text-white rounded-full flex items-center gap-2 font-bold text-xs uppercase shadow-lg transition-all hover:scale-110 pointer-events-auto cursor-pointer animate-fade-in"
            >
              <Minimize2 className="w-4 h-4" />
              <span>Exit Theater</span>
            </button>
          )}
        </div>
        
        {/* Floating controls for any user (visible on hover) to ENTER fullscreen on empty state */}
        <div className="absolute bottom-4 right-4 z-20 flex gap-2 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity pointer-events-auto">
          {onToggleTheater && !isTheater && (
            <button 
              onClick={onToggleTheater} 
              className="w-10 h-10 flex items-center justify-center bg-black/60 hover:bg-[#ff0000] text-white rounded-full transition-all shadow-md cursor-pointer hover:scale-110"
              title="Enter Theater Mode"
            >
              <Tv className="w-4 h-4" />
            </button>
          )}
          {!isFullscreen && (
            <button 
              onClick={toggleFullScreen} 
              className="w-10 h-10 flex items-center justify-center bg-black/60 hover:bg-[#ff0000] text-white rounded-full transition-all shadow-md cursor-pointer hover:scale-110"
              title="Lyrics"
            >
              <Mic2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    );
  };

  if (spotifyStyle) {
    const currentSong = (playbackState?.currentQueueItemId ? queue.find(q => q.id === playbackState.currentQueueItemId) : null) ||
                        playingSongInQueue ||
                        (currentVideoId ? (queue.find(q => q.videoId === currentVideoId && q.status !== 'played') || queue.find(q => q.videoId === currentVideoId) || (lastPlayedSong?.videoId === currentVideoId ? lastPlayedSong : null)) : null);
    const displaySong = currentSong || lastPlayedSong;
    return (
      <>
        {/* Hidden or Fullscreen YouTube Player */}
        <div 
          ref={videoContainerRef}
          className={isFullscreen ? "fixed inset-0 z-[9999] bg-black overflow-hidden flex items-center justify-center" : "fixed bottom-0 right-0 w-[1px] h-[1px] opacity-[0.01] pointer-events-none z-[-1] overflow-hidden"}
        >
          <div className="w-full h-full overflow-hidden relative pointer-events-auto">
            {currentVideoId ? (
              <div className="w-full h-full pointer-events-none">
                <YouTube 
                  videoId={currentVideoId}
                  opts={opts}
                  onReady={onReady}
                  onStateChange={onStateChange}
                  onEnd={onEnd}
                  onError={onError}
                  className="w-full h-full pointer-events-none"
                  iframeClassName="w-full h-full pb-[1px] pointer-events-none"
                />
              </div>
            ) : null}
            {/* Block clicks into the YouTube iframe (end-screen cards, logos, links) */}
            <div
              className="absolute inset-0 bg-transparent z-10 pointer-events-auto select-none"
              onClick={(e) => e.stopPropagation()}
              onContextMenu={(e) => e.preventDefault()}
            />
            {isFullscreen && (
              <>
                <KaraokeScoreModal roomId={roomId} />
                <LivePlayerOverlay roomId={roomId} />
                <button 
                  onClick={toggleFullScreen}
                  className="absolute top-4 left-4 z-[9999] px-4 py-2 bg-[#ff0000] hover:bg-[#cc0000] text-white rounded-full flex items-center gap-2 font-bold text-xs uppercase shadow-lg transition-all hover:scale-110 pointer-events-auto cursor-pointer animate-fade-in"
                >
                  <Minimize2 className="w-4 h-4" />
                  <span>Exit Full Screen</span>
                </button>
              </>
            )}
          </div>
        </div>        {/* Sticky Bottom Player (Hidden when expanded) */}
        {!isMobilePlayerExpanded && (
          <div 
            onClick={() => setIsMobilePlayerExpanded(true)}
            className="fixed bottom-0 left-0 right-0 h-24 bg-black border-t border-zinc-800 z-[6500] flex items-center px-4 md:px-6 gap-4 pointer-events-auto text-white cursor-pointer select-none bg-black hover:bg-black opacity-100 shadow-2xl"
            title="Tap anywhere to expand player"
          >
            {/* Left: Thumbnail & Info */}
            <div className="flex items-center gap-4 w-1/2 md:w-1/3 min-w-0">
              {displaySong ? (
                <>
                  <div className="w-14 h-14 md:w-16 md:h-16 bg-black rounded-xl shadow-md overflow-hidden shrink-0 relative group border border-zinc-800">
                    <img src={displaySong.coverArt || displaySong.thumbnail || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=300&q=80'} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    <button onClick={(e) => { e.stopPropagation(); toggleFullScreen(); }} className="absolute inset-0 bg-black/80 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity" title="Full Screen">
                      <Maximize2 className="w-5 h-5 text-white" />
                    </button>
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="font-black text-xs md:text-sm truncate text-white group-hover:text-[#ff0000] transition-colors">{displaySong.title || (displaySong.trackName ? `${displaySong.trackName} - ${displaySong.artist}` : "Song")}</span>
                    <span className="text-xs md:text-sm text-zinc-300 font-bold truncate">{displaySong.channel || displaySong.artist || ""}</span>
                  </div>
                </>
              ) : (
                <div className="text-zinc-400 text-xs md:text-sm font-bold italic">Nothing playing</div>
              )}
            </div>

            {/* Center: Controls */}
            {isHost ? (
              <div className="hidden sm:flex flex-col items-center justify-center flex-1 max-w-2xl gap-2">
                <div className="flex items-center gap-4 md:gap-6">
                  <button onClick={(e) => { e.stopPropagation(); toggleFullScreen(); }} className="text-zinc-400 hover:text-[#ff0000] transition-colors" title="Full Screen">
                    <Maximize2 className="w-5 h-5" />
                  </button>
                  <button onClick={(e) => { e.stopPropagation(); playPrevious(); }} disabled={!isHost} className="text-zinc-400 hover:text-white transition-colors disabled:opacity-50" title="Previous">
                    <SkipForward className="w-5 h-5 rotate-180" />
                  </button>
                  <button onClick={(e) => { e.stopPropagation(); togglePlay(); }} className="w-10 h-10 flex items-center justify-center bg-[#ff0000] hover:bg-red-600 text-white rounded-full hover:scale-105 active:scale-95 transition-all shadow-md">
                    {localPlaying ? <Pause className="w-5 h-5" fill="currentColor" /> : <Play className="w-5 h-5 ml-0.5" fill="currentColor" />}
                  </button>
                  <button onClick={(e) => { e.stopPropagation(); playNext(); }} disabled={!isHost} className="text-zinc-400 hover:text-white transition-colors disabled:opacity-50" title="Next">
                    <SkipForward className="w-5 h-5" />
                  </button>
                </div>
                <div className="w-full max-w-md flex items-center gap-2 text-[10px] text-zinc-400 font-medium font-mono">
                  <span>{formatTime(currentTime)}</span>
                  <div className="flex-1 h-1.5 bg-zinc-800 rounded-full overflow-hidden relative cursor-pointer" onClick={(e) => {
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    const percent = (e.clientX - rect.left) / rect.width;
                    seekTo(percent * duration);
                  }}>
                    <div className="absolute top-0 left-0 bottom-0 bg-[#ff0000] rounded-full" style={{ width: `${duration > 0 ? (currentTime / duration) * 100 : 0}%` }} />
                  </div>
                  <span>{formatTime(duration)}</span>
                </div>
              </div>
            ) : (
               <div className="hidden sm:flex flex-col items-center justify-center flex-1 max-w-2xl gap-2 opacity-50 pointer-events-none">
                 {/* Non-hosts only see the state */}
                 <div className="flex items-center gap-4 md:gap-6">
                  <div className="w-10 h-10 flex items-center justify-center bg-[#ff0000] text-white rounded-full">
                    {localPlaying ? <Pause className="w-5 h-5" fill="currentColor" /> : <Play className="w-5 h-5 ml-0.5" fill="currentColor" />}
                  </div>
                </div>
                <div className="w-full max-w-md flex items-center gap-2 text-[10px] text-zinc-400 font-medium font-mono">
                  <span>{formatTime(currentTime)}</span>
                  <div className="flex-1 h-1.5 bg-zinc-800 rounded-full overflow-hidden relative">
                    <div className="absolute top-0 left-0 bottom-0 bg-[#ff0000] rounded-full" style={{ width: `${duration > 0 ? (currentTime / duration) * 100 : 0}%` }} />
                  </div>
                  <span>{formatTime(duration)}</span>
                </div>
               </div>
            )}

            {/* Quick Mobile Play/Pause & Streaming Toggle Button on Right for small screens */}
            <div className="flex sm:hidden items-center justify-end flex-1 gap-2">
              {isHost && (
                <>
                  <button 
                    onClick={(e) => { e.stopPropagation(); togglePlay(); }} 
                    className="w-10 h-10 flex items-center justify-center bg-[#ff0000] hover:bg-red-600 text-white rounded-full active:scale-95 transition-all shadow-md shrink-0"
                  >
                    {localPlaying ? <Pause className="w-5 h-5" fill="currentColor" /> : <Play className="w-5 h-5 ml-0.5" fill="currentColor" />}
                  </button>
                </>
              )}
            </div>

            {/* Right: Volume & Extras */}
            <div className="hidden sm:flex items-center justify-end gap-3 w-1/3 min-w-0" onClick={(e) => e.stopPropagation()}>
               {isHost && (
                 <div className="flex items-center gap-2 w-32 group">
                   <button onClick={(e) => { e.stopPropagation(); setVolume(volume === 0 ? 100 : 0); }} className="text-zinc-400 hover:text-white transition-colors shrink-0" title={volume === 0 ? "Unmute" : "Mute"}>
                     {volume === 0 ? <VolumeX className="w-5 h-5 text-[#ff0000]" /> : <Volume2 className="w-5 h-5" />} 
                   </button>
                   <div className="flex-1 flex items-center">
                     <input
                       type="range"
                       min="0"
                       max="100"
                       value={volume}
                       onChange={(e) => { e.stopPropagation(); setVolume(Number(e.target.value)); }}
                       onClick={(e) => e.stopPropagation()}
                       className="w-full h-1 bg-zinc-800 rounded-lg cursor-pointer accent-[#ff0000] focus:outline-none"
                     />
                   </div>
                 </div>
               )}
               <button 
                 onClick={(e) => { e.stopPropagation(); setIsMobilePlayerExpanded(true); }}
                 className="w-10 h-10 flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-900 rounded-full transition-colors shrink-0"
                 title="Expand Player"
               >
                 <ChevronUp className="w-6 h-6" />
               </button>
            </div>
          </div>
        )}

        {/* Pop-Out Fullscreen Mobile/Expanded Player Overlay */}
        <AnimatePresence>
          {isMobilePlayerExpanded && (
            <motion.div 
              key="mobile-player"
              initial={{ y: "100%", opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: "100%", opacity: 0 }}
              transition={{ type: "spring", damping: 25, stiffness: 220 }}
              className="fixed inset-0 z-[7000] bg-black flex flex-col justify-between p-6 pb-8 text-white overflow-y-auto overflow-x-hidden max-w-full w-full opacity-100"
            >
              {/* Solid Black Base Background Layer */}
              <div className="absolute inset-0 bg-black pointer-events-none z-0" />

              {/* Background Blur Artwork */}
              {displaySong?.thumbnail && (
                <div 
                  className="absolute inset-0 bg-cover bg-center blur-3xl opacity-20 pointer-events-none scale-110 z-0"
                  style={{ backgroundImage: `url(${displaySong.thumbnail})` }}
                />
              )}

              {/* Top Header with Drop Arrow on Upper Left */}
              <div className="relative z-10 flex items-center justify-between w-full pt-2">
                <button
                  onClick={() => setIsMobilePlayerExpanded(false)}
                  className="p-3 bg-white/10 hover:bg-white/20 active:scale-95 text-white rounded-full transition-all shadow-lg flex items-center justify-center cursor-pointer"
                  title="Minimize Player"
                >
                  <ChevronDown className="w-6 h-6 text-white stroke-[2.5]" />
                </button>
                <div className="text-center">
                  <p className="text-[10px] font-black uppercase tracking-widest text-zinc-400">NOW PLAYING</p>
                  <p className="text-xs font-bold text-white/90 truncate max-w-[180px]">{currentRoom?.roomCode || "Karaoke Room"}</p>
                </div>
                <div className="w-10 h-10" />
              </div>

              {/* Center Content: Album Art, Info & Controls */}
              <div className="relative z-10 my-auto flex flex-col items-center justify-center gap-6 w-full max-w-md mx-auto py-4">
                {/* Album Art / Thumbnail */}
                <div className="w-full aspect-square max-w-[280px] sm:max-w-xs bg-black rounded-3xl shadow-2xl overflow-hidden border border-white/10 relative group">
                  {displaySong?.thumbnail ? (
                    <img 
                      src={displaySong.coverArt || displaySong.thumbnail} 
                      alt={displaySong.trackName ? `${displaySong.trackName} - ${displaySong.artist}` : displaySong.title} 
                      className="w-full h-full object-cover" 
                      referrerPolicy="no-referrer" 
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-zinc-900 text-zinc-600 gap-2">
                      <Music className="w-16 h-16 stroke-1" />
                      <span className="text-xs font-medium">No Song Playing</span>
                    </div>
                  )}
                </div>

                {/* Song Title & Channel */}
                <div className="text-center w-full px-4">
                  <h3 className="text-lg sm:text-xl font-black text-white line-clamp-2 leading-tight">
                    {displaySong?.title || (displaySong?.trackName ? `${displaySong.trackName} - ${displaySong.artist}` : "Nothing Playing")}
                  </h3>
                  <p className="text-xs sm:text-sm font-medium text-zinc-400 mt-1 truncate">
                    {displaySong?.channel || displaySong?.artist || "Select a song from playlist or search"}
                  </p>
                </div>

                {/* Progress Bar */}
                <div className="w-full flex flex-col gap-1.5 px-2">
                  <div 
                    className="w-full h-2 bg-zinc-800 rounded-full overflow-hidden relative cursor-pointer"
                    onClick={(e) => {
                      if (!isHost) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const percent = (e.clientX - rect.left) / rect.width;
                      seekTo(percent * duration);
                    }}
                  >
                    <div 
                      className="absolute top-0 left-0 bottom-0 bg-[#ff0000] rounded-full transition-all" 
                      style={{ width: `${duration > 0 ? (currentTime / duration) * 100 : 0}%` }} 
                    />
                  </div>
                  <div className="flex justify-between text-[11px] font-mono text-zinc-400 font-semibold">
                    <span>{formatTime(currentTime)}</span>
                    <span>{formatTime(duration)}</span>
                  </div>
                </div>

                {/* Playback Controls */}
                {isHost ? (
                  <div className="flex items-center justify-center gap-6 mt-2">
                    <button 
                      onClick={playPrevious} 
                      className="p-3 text-zinc-300 hover:text-white transition-all active:scale-95"
                      title="Previous"
                    >
                      <SkipForward className="w-7 h-7 rotate-180" fill="currentColor" />
                    </button>
                    <button 
                      onClick={togglePlay} 
                      className="w-16 h-16 bg-[#ff0000] hover:bg-red-600 text-white rounded-full flex items-center justify-center transition-all shadow-xl active:scale-95"
                      title={localPlaying ? "Pause" : "Play"}
                    >
                      {localPlaying ? <Pause className="w-8 h-8" fill="currentColor" /> : <Play className="w-8 h-8 ml-1" fill="currentColor" />}
                    </button>
                    <button 
                      onClick={playNext} 
                      className="p-3 text-zinc-300 hover:text-white transition-all active:scale-95"
                      title="Next"
                    >
                      <SkipForward className="w-7 h-7" fill="currentColor" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-center gap-4 mt-2">
                    <div className="w-14 h-14 bg-white/20 text-white rounded-full flex items-center justify-center">
                      {localPlaying ? <Pause className="w-7 h-7" fill="currentColor" /> : <Play className="w-7 h-7" fill="currentColor" />}
                    </div>
                  </div>
                )}

                {/* Volume Bar */}
                {isHost && (
                  <div className="flex items-center gap-3 w-full max-w-xs px-4 mt-2">
                    <button onClick={() => setVolume(volume === 0 ? 100 : 0)} className="text-zinc-400 hover:text-white transition-colors">
                      {volume === 0 ? <VolumeX className="w-5 h-5 text-[#ff0000]" /> : <Volume2 className="w-5 h-5" />}
                    </button>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={volume}
                      onChange={(e) => setVolume(Number(e.target.value))}
                      className="w-full h-1.5 bg-zinc-800 rounded-lg cursor-pointer accent-[#ff0000] focus:outline-none"
                    />
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </>
    );
  }

  const activeSong = (playbackState?.currentQueueItemId ? queue.find(q => q.id === playbackState.currentQueueItemId) : null) ||
                     playingSongInQueue ||
                     (currentVideoId ? (queue.find(q => q.videoId === currentVideoId && q.status !== 'played') || queue.find(q => q.videoId === currentVideoId) || (lastPlayedSong?.videoId === currentVideoId ? lastPlayedSong : null)) : null) ||
                     lastPlayedSong;

  return (
    <div className={`w-full flex flex-col ${isTheater ? 'flex-1 h-full' : 'shrink-0'}`}>
      <div 
        ref={videoContainerRef} 
        className={isFullscreen ? "fixed inset-0 z-[9999] bg-black overflow-hidden flex items-center justify-center" : isTheater ? "flex-1 w-full h-full relative group bg-black" : "aspect-video w-full relative group bg-black shrink-0"}
      >
        <div className="w-full h-full overflow-hidden relative pointer-events-auto">
          {!currentVideoId && renderEmptyState()}
          <div className={!currentVideoId ? "hidden" : "w-full h-full pointer-events-none"}>
            <YouTube 
              videoId={currentVideoId || lastPlayedSong?.videoId || "oVAyWQHzHJI"}
              opts={opts}
              onReady={onReady}
              onStateChange={onStateChange}
              onEnd={onEnd}
              onError={onError}
              className="w-full h-full pointer-events-none"
              iframeClassName="w-full h-full pb-[1px] pointer-events-none" // tiny hack to hide youtube timeline & block embed clicks
            />
          </div>
          
          {/* Unmute / Play overlay if video is paused or blocked by browser autoplay (Host only) */}
          {currentVideoId && !localPlaying && isHost && (
            <div 
              onClick={togglePlay}
              className="absolute inset-0 z-20 bg-black/60 backdrop-blur-[2px] flex flex-col items-center justify-center cursor-pointer transition-all hover:bg-black/50 group"
            >
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#ff0000] text-white flex items-center justify-center shadow-2xl group-hover:scale-110 transition-transform">
                <Play className="w-8 h-8 sm:w-10 sm:h-10 ml-1" fill="currentColor" />
              </div>
              <p className="mt-3 text-white font-black text-xs sm:text-sm uppercase tracking-widest bg-black/80 px-4 py-1.5 rounded-full border border-white/20 shadow-lg">
                Click / Tap to Play Audio
              </p>
            </div>
          )}

          {/* Always-on shield for host & guests to prevent clicking YouTube end-screen suggestions or redirecting to YouTube */}
          <div
            className="absolute inset-0 bg-transparent z-10 pointer-events-auto select-none"
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
          />

          {errorMsg && (
            <div className="absolute inset-0 bg-black/80 flex items-center justify-center z-20">
              <p className="text-white text-lg font-bold bg-[#ff0000] px-4 py-2 rounded">{errorMsg}</p>
            </div>
          )}

          <AnimatePresence>
            {isTransitioning && (
              <motion.div 
                key="transition-overlay"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 z-30 bg-[#ff0000] flex flex-col items-center justify-center"
              >
                <div className="animate-spin mb-4">
                  <SLogo className="w-16 h-16 text-white" />
                </div>
                <p className="text-white text-lg font-bold tracking-widest uppercase">Loading next song...</p>
              </motion.div>
            )}
          </AnimatePresence>

          <LivePlayerOverlay roomId={roomId} />
        </div>
        {isFullscreen && (
          <button 
            onClick={toggleFullScreen}
            className="absolute top-4 left-4 z-[9999] px-4 py-2 bg-[#ff0000] hover:bg-[#cc0000] text-white rounded-full flex items-center gap-2 font-bold text-xs uppercase shadow-lg transition-all hover:scale-110 pointer-events-auto cursor-pointer animate-fade-in"
          >
            <Minimize2 className="w-4 h-4" />
            <span>Exit Full Screen</span>
          </button>
        )}
        {isTheater && !isFullscreen && onToggleTheater && (
          <button 
            onClick={onToggleTheater}
            className="absolute top-4 left-4 z-[9999] px-4 py-2 bg-[#ff0000] hover:bg-[#cc0000] text-white rounded-full flex items-center gap-2 font-bold text-xs uppercase shadow-lg transition-all hover:scale-110 pointer-events-auto cursor-pointer animate-fade-in"
          >
            <Minimize2 className="w-4 h-4" />
            <span>Exit Theater</span>
          </button>
        )}
      </div>

      {/* Guest Controls below the video (Like, Dislike, Skip for owner, Theater, Fullscreen) */}
      {!isHost && (
        <div className="w-full mt-3 px-2 flex flex-wrap items-center justify-center gap-2 sm:gap-4 bg-white py-2">
          {/* Like */}
          <button
            onClick={(e) => { e.stopPropagation(); handleVote(true); }}
            disabled={isLiking || !currentVideoId}
            className={`px-4 py-2 flex items-center gap-2 rounded-full transition-all text-sm font-bold cursor-pointer disabled:opacity-50 ${
              hasLiked ? 'bg-[#ff0000] text-white shadow-md scale-105' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 active:scale-95'
            }`}
            title="Like"
          >
            <ThumbsUp className={`w-4 h-4 sm:w-5 sm:h-5 ${hasLiked ? 'fill-white' : ''}`} />
            <span className="font-black">{likes.length}</span>
          </button>

          {/* Dislike */}
          <button
            onClick={(e) => { e.stopPropagation(); handleVote(false); }}
            disabled={isDisliking || !currentVideoId}
            className={`px-4 py-2 flex items-center gap-2 rounded-full transition-all text-sm font-bold cursor-pointer disabled:opacity-50 ${
              hasDisliked ? 'bg-zinc-700 text-white shadow-md scale-105' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 active:scale-95'
            }`}
            title="Dislike"
          >
            <ThumbsDown className={`w-4 h-4 sm:w-5 sm:h-5 ${hasDisliked ? 'fill-white' : ''}`} />
            <span className="font-black">{dislikes.length}</span>
          </button>

          {/* Skip button for the user who added the current song */}
          {isSongOwner && currentVideoId && (
            <button
              onClick={(e) => { e.stopPropagation(); handleSkip(); }}
              className="px-4 py-2 flex items-center gap-1.5 rounded-full bg-[#ff0000] hover:bg-[#cc0000] text-white transition-all text-sm font-bold shadow-md active:scale-95 cursor-pointer"
              title="Skip your song"
            >
              <SkipForward className="w-4 h-4 sm:w-5 sm:h-5" fill="currentColor" />
              <span className="font-black">Skip</span>
            </button>
          )}

          {/* Divider */}
          <div className="w-[1px] h-6 bg-gray-300 mx-1" />

          {/* Theater Mode */}
          {onToggleTheater && (
            <button 
              onClick={(e) => { e.stopPropagation(); onToggleTheater(); }} 
              className={`p-2 sm:p-2.5 flex items-center justify-center bg-gray-100 rounded-full transition-all cursor-pointer active:scale-95 ${
                isTheater ? 'text-[#ff0000] bg-red-50' : 'text-gray-700 hover:bg-gray-200'
              }`}
              title={isTheater ? "Exit Theater Mode" : "Theater Mode"}
            >
              <Tv className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          )}

          {/* Full Screen */}
          <button 
            onClick={(e) => { e.stopPropagation(); toggleFullScreen(); }} 
            className="p-2 sm:p-2.5 flex items-center justify-center bg-gray-100 text-gray-700 hover:bg-gray-200 rounded-full transition-all cursor-pointer active:scale-95"
            title={isFullscreen ? "Exit Full Screen" : "Full Screen"}
          >
            <Maximize2 className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>
      )}

      {/* Controls Overlay from Design HTML */}
      {isHost && (
        <div className="w-full px-4 pb-4 pt-10 mt-2 bg-white flex flex-nowrap sm:flex-wrap items-center justify-center gap-2 sm:gap-8 border-b border-gray-200 shrink-0 overflow-x-auto custom-scrollbar">
          <div className="group relative flex justify-center shrink-0">
            <button onClick={toggleFullScreen} className="w-10 h-10 sm:w-12 sm:h-12 flex items-center justify-center bg-[#ff0000] text-white rounded-full hover:bg-[#cc0000] hover:scale-110 transition-all shadow-md cursor-pointer" title="Full Screen">
              <Maximize2 className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
            <div className="absolute bottom-full mb-2 hidden group-hover:block bg-black/95 text-white text-[10px] font-bold py-1 px-3 rounded shadow-lg whitespace-nowrap pointer-events-none z-50 uppercase tracking-widest border border-white/10">
              Full Screen
            </div>
          </div>
          
          <div className="group relative flex justify-center shrink-0">
            <button onClick={onToggleTheater} className="w-10 h-10 sm:w-12 sm:h-12 flex items-center justify-center bg-[#ff0000] text-white rounded-full hover:bg-[#cc0000] hover:scale-110 transition-all shadow-md">
              <Tv className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
            <div className="absolute bottom-full mb-2 hidden group-hover:block bg-black/95 text-white text-[10px] font-bold py-1 px-3 rounded shadow-lg whitespace-nowrap pointer-events-none z-50 uppercase tracking-widest border border-white/10">
              {isTheater ? 'Exit Theater' : 'Theater Mode'}
            </div>
          </div>
          
          <div className="group relative flex justify-center shrink-0">
            <button id="host-play-button" onClick={togglePlay} className="w-12 h-12 sm:w-16 sm:h-16 flex items-center justify-center bg-[#ff0000] text-white rounded-full hover:bg-[#cc0000] hover:scale-110 transition-all shadow-lg">
              {localPlaying ? <Pause className="w-6 h-6 sm:w-8 sm:h-8" fill="currentColor" /> : <Play className="w-6 h-6 sm:w-8 sm:h-8" fill="currentColor" />}
            </button>
            <div className="absolute bottom-full mb-2 hidden group-hover:block bg-black/95 text-white text-[10px] font-bold py-1 px-3 rounded shadow-lg whitespace-nowrap pointer-events-none z-50 uppercase tracking-widest border border-white/10">
              {localPlaying ? 'Pause' : 'Play'}
            </div>
          </div>
          
          <div className="group relative flex justify-center shrink-0">
            <button onClick={handleSkip} className="w-10 h-10 sm:w-12 sm:h-12 flex items-center justify-center bg-[#ff0000] text-white rounded-full hover:bg-[#cc0000] hover:scale-110 transition-all shadow-md">
              <SkipForward className="w-4 h-4 sm:w-5 sm:h-5" fill="currentColor" />
            </button>
            <div className="absolute bottom-full mb-2 hidden group-hover:block bg-black/95 text-white text-[10px] font-bold py-1 px-3 rounded shadow-lg whitespace-nowrap pointer-events-none z-50 uppercase tracking-widest border border-white/10">
              Skip Song
            </div>
          </div>
          
          <div className="group relative flex justify-center shrink-0">
            <button onClick={handleNotifySinger} className="w-10 h-10 sm:w-12 sm:h-12 flex items-center justify-center bg-blue-500 text-white rounded-full hover:bg-blue-600 hover:scale-110 transition-all shadow-md">
              <Bell className="w-4 h-4 sm:w-5 sm:h-5" fill="currentColor" />
            </button>
            <div className="absolute bottom-full mb-2 hidden group-hover:block bg-black/95 text-white text-[10px] font-bold py-1 px-3 rounded shadow-lg whitespace-nowrap pointer-events-none z-50 uppercase tracking-widest border border-white/10">
              Notify Singer
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
