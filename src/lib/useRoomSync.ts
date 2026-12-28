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
    setIsHost,
    setIsOnline,
    addToast
  } = useAppStore();

  // Listen for online/offline internet events globally
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      addToast("Connection restored. Back online!", "success");
      // Dispatch custom event for components to auto-retry
      window.dispatchEvent(new CustomEvent('app_online'));
    };

    const handleOffline = () => {
      setIsOnline(false);
      addToast("Waiting for connection...", "error");
    };

    // Set initial status
    setIsOnline(navigator.onLine);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [setIsOnline, addToast]);

  useEffect(() => {
    if (!roomId) return;

    // Sync Room Date
    const roomUnsub = onSnapshot(doc(db, 'rooms', roomId), (docSnap) => {
      if (docSnap.exists()) {
        const roomData = docSnap.data() as Room;
        setCurrentRoom(roomData);
        if (roomData.hostId === userId) {
          setIsHost(true);
        }
      } else {
        setCurrentRoom(null);
      }
    }, (error) => {
      console.log("[Sync] Room snapshot info (operating in offline/reconnect state):", error.message || error);
    });

    // Sync Participants
    let partsInitial = true;
    const partUnsub = onSnapshot(collection(db, `rooms/${roomId}/participants`), (snapshot) => {
      const parts: Participant[] = [];
      snapshot.forEach(d => parts.push({ id: d.id, ...d.data() } as Participant));
      setParticipants(parts);

      if (!partsInitial) {
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const part = { id: change.doc.id, ...change.doc.data() } as Participant;
            // Only toast if it's someone else joining recently
            if (part.id !== userId && Date.now() - (part.joinedAt || 0) < 10000) {
              useAppStore.getState().addToast(`${part.nickname} joined the room`, 'info');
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
      
      // Sort client-side chronologically by addedAt
      q.sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));

      // Find the currently playing song (if any)
      const playingSong = q.find(item => item.status === 'playing');

      // Filter out all pending items from q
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

      // Include played songs so that history is populated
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
             // Show toast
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

    // Update lastSeen for current user periodically if they are in the participants list
    let interval: NodeJS.Timeout | null = null;
    const storeState = useAppStore.getState();
    const { nickname, isHost, avatarUrl } = storeState;
    if (userId && nickname) {
       // Silently ensure we are in the room if we have a nickname
       const userRef = doc(db, `rooms/${roomId}/participants`, userId);
       import('firebase/firestore').then(({ setDoc }) => {
           setDoc(userRef, { 
              id: userId,
              nickname,
              isHost,
              role: isHost ? 'host' : 'guest',
              avatarUrl: avatarUrl || '',
              lastSeen: Date.now()
           }, { merge: true }).catch(() => {});
        });

        upsertUserProfile({
          userId,
          nickname,
          role: isHost ? 'host' : 'guest',
          avatarUrl: avatarUrl || '',
          roomId,
        });

       interval = setInterval(() => {
         import('firebase/firestore').then(({ updateDoc }) => {
           updateDoc(userRef, { lastSeen: Date.now() }).catch(() => {});
         });
       }, 30000); // 30s is enough to be "active" while reducing writes
    }

    return () => {
      roomUnsub();
      partUnsub();
      queueUnsub();
      playUnsub();
      if (interval) clearInterval(interval);
    };
  }, [roomId, setCurrentRoom, setParticipants, setQueue, setPlaybackState, userId, setIsHost]);
}
