import { useEffect } from 'react';
import { doc, onSnapshot, collection, query, orderBy, getDocs, updateDoc, deleteDoc } from 'firebase/firestore';
import { db } from './firebase';
import { useAppStore } from '../store';
import { Room, Participant, QueueItem, PlaybackState } from './types';
import { upsertUserProfile } from './roomService';

export function useRoomSync(roomId: string | undefined) {
  const { 
    setCurrentRoom, 
    setParticipants, 
    setQueue, 
    setPlaybackState,
    userId,
    nickname,
    isHost,
    avatarUrl,
    setIsHost,
    setIsOnline,
    addToast
  } = useAppStore();

  // Listen for online/offline internet events globally
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      addToast("Connection restored. Back online!", "success");
      window.dispatchEvent(new CustomEvent('app_online'));
    };

    const handleOffline = () => {
      setIsOnline(false);
      addToast("Waiting for connection...", "error");
    };

    setIsOnline(navigator.onLine);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [setIsOnline, addToast]);

  // Real-time Firestore room subscriptions
  useEffect(() => {
    if (!roomId) return;

    // Sync Room Data
    const roomUnsub = onSnapshot(doc(db, 'rooms', roomId), (docSnap) => {
      if (docSnap.exists()) {
        const roomData = docSnap.data() as Room;
        setCurrentRoom(roomData);
        if (roomData.hostId) {
          setIsHost(roomData.hostId === userId);
        }
      } else {
        setCurrentRoom(null);
      }
    }, (error) => {
      console.log("[Sync] Room snapshot info (operating in offline/reconnect state):", error.message || error);
    });

    // Sync Participants (all real users in room)
    let partsInitial = true;
    const partUnsub = onSnapshot(collection(db, `rooms/${roomId}/participants`), (snapshot) => {
      const parts: Participant[] = [];
      snapshot.forEach(d => {
        const data = d.data() as Partial<Participant>;
        parts.push({
          ...data,
          id: d.id,
          nickname: data.nickname || 'Guest',
          role: data.role === 'host' ? 'host' : 'guest',
          joinedAt: data.joinedAt || 0,
          lastSeen: data.lastSeen || 0,
        });
      });
      setParticipants(parts);

      if (!partsInitial) {
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const part = { id: change.doc.id, ...change.doc.data() } as Participant;
            if (part.id !== userId && Date.now() - (part.joinedAt || 0) < 10000) {
              useAppStore.getState().addToast(`${part.nickname || 'Guest'} joined the room`, 'info');
            }
          }
        });
      }
      partsInitial = false;
    }, (error) => {
      console.log("[Sync] Participants snapshot info:", error.message || error);
    });

    // Sync Queue
    let queueInitial = true;
    const qQuery = query(collection(db, `rooms/${roomId}/queue`));
    const queueUnsub = onSnapshot(qQuery, (snapshot) => {
      const q: QueueItem[] = [];
      snapshot.forEach(d => {
        const item = { id: d.id, ...d.data() } as QueueItem;
        const title = (item.title || item.trackName || '').toLowerCase();
        const artist = (item.artist || '').toLowerCase();
        const isStaleTonight = title.includes('tonight') && (title.includes('fm static') || artist.includes('fm static'));
        if (isStaleTonight && item.id) {
          updateDoc(doc(db, `rooms/${roomId}/queue`, item.id), { status: 'played', playedAt: Date.now() }).catch(() => {});
        } else {
          q.push(item);
        }
      });
      
      q.sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));

      const playingSong = q.find(item => item.status === 'playing');
      const pendingSongs = q.filter(item => item.status === 'pending');

      const sortedQueue: QueueItem[] = [];
      const basePlayingOffset = playingSong ? 2 : 1;

      if (playingSong) {
        sortedQueue.push({ ...playingSong, queuePosition: 1 });
      }

      pendingSongs.forEach((item, index) => {
        sortedQueue.push({
          ...item,
          queuePosition: basePlayingOffset + index
        });
      });

      const playedSongs = q.filter(item => item.status === 'played');
      playedSongs.forEach((item) => {
        sortedQueue.push({
          ...item,
          queuePosition: -1
        });
      });

      setQueue(sortedQueue);

      if (!queueInitial) {
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const data = { id: change.doc.id, ...change.doc.data() } as QueueItem;
            if (data.addedByUserId !== useAppStore.getState().userId) {
              useAppStore.getState().addToast(`${data.addedBy} added "${data.title}"`, 'success');
            }
          }
        });
      }
      queueInitial = false;
    }, (error) => {
      console.log("[Sync] Queue snapshot info:", error.message || error);
    });

    // Sync Playback State
    const playUnsub = onSnapshot(doc(db, `rooms/${roomId}/playbackState`, 'current'), (docSnap) => {
      if (docSnap.exists()) {
        setPlaybackState(docSnap.data() as PlaybackState);
      }
    }, (error) => {
      console.log("[Sync] Playback snapshot info:", error.message || error);
    });

    return () => {
      roomUnsub();
      partUnsub();
      queueUnsub();
      playUnsub();
    };
  }, [roomId, setCurrentRoom, setParticipants, setQueue, setPlaybackState, userId, setIsHost]);

  // Dedicated real-time presence effect (runs once user has a nickname, including right after NicknameModal)
  useEffect(() => {
    if (!roomId || !userId || !nickname) return;

    const userRef = doc(db, `rooms/${roomId}/participants`, userId);
    const IDLE_TIMEOUT_MS = 90000;
    const HEARTBEAT_MS = 30000;

    let active = true;
    let isIdle = false;
    let lastStatus: 'online' | 'idle' | 'offline' | null = null;
    let lastWriteAt = 0;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;

    const getCurrentStatus = (): 'online' | 'idle' | 'offline' => {
      if (!navigator.onLine) return 'offline';
      if (document.visibilityState === 'hidden' || !document.hasFocus()) return 'idle';
      if (isIdle) return 'idle';
      return 'online';
    };

    const writePresence = (status: 'online' | 'idle' | 'offline', force = false) => {
      if (!active && status !== 'offline') return;
      const now = Date.now();
      if (!force && status === lastStatus && now - lastWriteAt < 20000) return;
      lastStatus = status;
      lastWriteAt = now;
      updateDoc(userRef, {
        status,
        isOnline: status === 'online',
        lastSeen: now,
      }).catch(() => {});
    };

    const initialStatus = getCurrentStatus();
    lastStatus = initialStatus;
    lastWriteAt = Date.now();

    // Ensure participant doc exists on mount / room rejoin without overwriting existing joinedAt or score
    import('firebase/firestore').then(({ setDoc }) => {
      if (!active) return;
      setDoc(userRef, {
        id: userId,
        nickname,
        isHost,
        role: isHost ? 'host' : 'guest',
        avatarUrl: avatarUrl || '',
        status: initialStatus,
        isOnline: initialStatus === 'online',
        lastSeen: Date.now(),
      }, { merge: true }).catch(() => {});
    });

    upsertUserProfile({
      userId,
      nickname,
      role: isHost ? 'host' : 'guest',
      avatarUrl: avatarUrl || '',
      roomId,
    });

    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        isIdle = true;
        writePresence('idle', true);
      }, IDLE_TIMEOUT_MS);
    };

    const handleActivity = () => {
      const wasIdle = isIdle;
      isIdle = false;
      resetIdleTimer();
      if (wasIdle) {
        const nextStatus = getCurrentStatus();
        writePresence(nextStatus, true);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        writePresence('idle', true);
      } else {
        isIdle = false;
        resetIdleTimer();
        writePresence(getCurrentStatus(), true);
      }
    };

    const handleFocus = () => {
      isIdle = false;
      resetIdleTimer();
      writePresence(getCurrentStatus(), true);
    };

    const handleBlur = () => {
      writePresence('idle', true);
    };

    const handleOnline = () => {
      writePresence(getCurrentStatus(), true);
    };

    const handleOffline = () => {
      writePresence('offline', true);
    };

    const handlePageHide = () => {
      writePresence('offline', true);
    };

    resetIdleTimer();

    const heartbeat = setInterval(() => {
      const nextStatus = getCurrentStatus();
      if (nextStatus === 'online') {
        writePresence('online', true);
      } else if (lastStatus !== nextStatus) {
        writePresence(nextStatus, true);
      }
    }, HEARTBEAT_MS);

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pointerdown', handleActivity, { passive: true });
    window.addEventListener('keydown', handleActivity, { passive: true });
    window.addEventListener('touchstart', handleActivity, { passive: true });

    return () => {
      active = false;
      clearInterval(heartbeat);
      if (idleTimer) clearTimeout(idleTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pointerdown', handleActivity);
      window.removeEventListener('keydown', handleActivity);
      window.removeEventListener('touchstart', handleActivity);
    };
  }, [roomId, userId, nickname, isHost, avatarUrl]);
}
