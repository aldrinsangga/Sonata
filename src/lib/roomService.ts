import { collection, doc, query, where, getDocs, setDoc, updateDoc, getDoc, deleteDoc } from 'firebase/firestore';
import { db } from './firebase';
import { Room, Participant, PlaybackState } from './types';
import { generateRoomCode } from './utils';

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: null,
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function upsertUserProfile(params: {
  userId: string;
  nickname?: string;
  role?: 'host' | 'guest';
  avatarUrl?: string;
  roomId?: string;
  forceRole?: boolean;
}) {
  const { userId, nickname, role, avatarUrl, roomId, forceRole } = params;
  if (!userId) return;

  const userRef = doc(db, 'users', userId);
  const now = Date.now();
  const cleanNickname = nickname?.trim();

  try {
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      const newProfile: Record<string, any> = {
        userId,
        nickname: cleanNickname || 'Guest',
        role: role || 'guest',
        avatarUrl: avatarUrl || '',
        lastRoomId: roomId || '',
        trialStartedAt: now,
        trialExpiresAt: now + 30 * 60 * 1000,
        lastTrialResetDate: new Date(now).toISOString().split('T')[0],
        subscription: {
          planType: 'none',
          purchaseDate: 0,
          expirationDate: 0,
          status: 'free_trial',
        },
        createdAt: now,
        lastSeen: now,
        updatedAt: now,
      };
      await setDoc(userRef, newProfile, { merge: true });
    } else {
      const existing = userSnap.data() || {};
      const updates: Record<string, any> = {
        userId,
        lastSeen: now,
        updatedAt: now,
      };

      if (cleanNickname) {
        updates.nickname = cleanNickname;
      } else if (!existing.nickname) {
        updates.nickname = 'Guest';
      }

      if (role) {
        if (forceRole || role === 'host' || !existing.role) {
          updates.role = role;
        }
      } else if (!existing.role) {
        updates.role = 'guest';
      }

      if (avatarUrl) {
        updates.avatarUrl = avatarUrl;
      }

      if (roomId) {
        updates.lastRoomId = roomId;
      }

      if (!existing.createdAt) {
        updates.createdAt = now;
      }

      if (!existing.subscription || !existing.subscription.status) {
        updates.subscription = {
          planType: existing.subscription?.planType || 'none',
          purchaseDate: existing.subscription?.purchaseDate || 0,
          expirationDate: existing.subscription?.expirationDate || 0,
          status: existing.subscription?.status || 'free_trial',
        };
      }

      await setDoc(userRef, updates, { merge: true });
    }
  } catch (err) {
    console.warn('Unable to sync user profile to users collection:', err);
  }
}

export async function createRoom(hostId: string): Promise<string> {
  let roomCode = generateRoomCode();
  
  // Basic collision check
  let isUnique = false;
  let attempts = 0;
  while (!isUnique && attempts < 3) {
    attempts++;
    try {
      const q = query(collection(db, 'rooms'), where('roomCode', '==', roomCode));
      const snapshot = await getDocs(q);
      if (snapshot.empty) {
        isUnique = true;
      } else {
        roomCode = generateRoomCode();
      }
    } catch (error) {
      console.warn("Firestore query collision check warning (offline fallback applied):", error);
      isUnique = true; // Fall back to proceed offline without locking/crashing the user
    }
  }

  // Check if the host has an active premium subscription
  let hostIsPremium = false;
  try {
    const userSnap = await getDoc(doc(db, "users", hostId));
    if (userSnap.exists()) {
      const userData = userSnap.data();
      if (userData?.subscription?.status === "premium_active") {
        hostIsPremium = true;
      }
    }
  } catch (err) {
    console.warn("Unable to fetch host profile due to offline state, defaulting to free tier:", err);
  }

  const roomRef = doc(collection(db, 'rooms'));
  const newRoom: Room = {
    id: roomRef.id,
    roomCode,
    hostId,
    roomName: `Karaoke Room ${roomCode}`,
    createdAt: Date.now(),
    status: 'active',
    isPremium: hostIsPremium,
    settings: {
      autoPlayNext: true,
      loopQueue: false,
      queueLimit: hostIsPremium ? 200 : 50,
      allowGuestsToAdd: true,
      allowDuplicates: false,
      lockRoom: false,
      searchKaraokeOnly: true,
      maxPendingPerUser: 3,
      maxConsecutivePerUser: 4,
      gaplessEnabled: false,
      gaplessTransitionDuration: 3,
      freeSongsPosition: 10,
    }
  };

  try {
    await setDoc(roomRef, newRoom);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `rooms/${roomRef.id}`);
  }

  // Initialize playback state
  const playbackRef = doc(db, `rooms/${roomRef.id}/playbackState`, 'current');
  const initialPlayback: PlaybackState = {
    currentVideoId: null,
    currentQueueItemId: null,
    currentPlaybackTime: 0,
    isPlaying: false,
    updatedAt: Date.now()
  };
  try {
    await setDoc(playbackRef, initialPlayback);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `rooms/${roomRef.id}/playbackState/current`);
  }

  await upsertUserProfile({
    userId: hostId,
    role: 'host',
    roomId: roomRef.id,
    forceRole: true,
  });

  return roomRef.id;
}

export async function getRoomByCode(code: string): Promise<Room | null> {
  try {
    const q = query(collection(db, 'rooms'), where('roomCode', '==', code), where('status', '==', 'active'));
    const snapshot = await getDocs(q);
    if (snapshot.empty) return null;
    return snapshot.docs[0].data() as Room;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'rooms');
    return null;
  }
}

export async function joinRoomParticipant(roomId: string, userId: string, nickname: string, isHost: boolean, avatarUrl?: string) {
  const participantRef = doc(db, `rooms/${roomId}/participants`, userId);
  try {
    const existingSnap = await getDoc(participantRef);
    const existingData = existingSnap.exists() ? existingSnap.data() : null;

    const participant: any = {
      id: userId,
      nickname,
      avatarUrl: avatarUrl || existingData?.avatarUrl || '',
      role: isHost ? 'host' : 'guest',
      joinedAt: existingData?.joinedAt || Date.now(),
      lastSeen: Date.now(),
      isOnline: true,
      status: 'online',
    };
    await setDoc(participantRef, participant, { merge: true });
    await upsertUserProfile({
      userId,
      nickname,
      role: isHost ? 'host' : 'guest',
      avatarUrl: participant.avatarUrl,
      roomId,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `rooms/${roomId}/participants/${userId}`);
  }
}

export async function leaveRoomSafely(roomId: string, userId: string, isHost: boolean) {
  if (isHost) {
    try {
      const roomRef = doc(db, 'rooms', roomId);
      const partsSnapshot = await getDocs(collection(db, `rooms/${roomId}/participants`));
      const parts = partsSnapshot.docs.map(d => d.data() as Participant);
      const otherParts = parts.filter(p => p.id !== userId && Date.now() - (p.lastSeen || 0) < 60000);
      
      if (otherParts.length > 0) {
        // Pick random participant to be the new host
        const newHost = otherParts[Math.floor(Math.random() * otherParts.length)];
        await updateDoc(doc(db, `rooms/${roomId}/participants`, newHost.id), {
          role: 'host',
          isHost: true
        });

        // Check if the new host has active premium
        let newHostIsPremium = false;
        try {
          const userSnap = await getDoc(doc(db, "users", newHost.id));
          if (userSnap.exists()) {
            const userData = userSnap.data();
            if (userData?.subscription?.status === "premium_active") {
              newHostIsPremium = true;
            }
          }
        } catch (e) {
          console.error("Error checking new host premium status inside leaveRoomSafely:", e);
        }

        await updateDoc(roomRef, {
          hostId: newHost.id,
          isPremium: newHostIsPremium,
          "settings.queueLimit": newHostIsPremium ? 200 : 50
        });
        await upsertUserProfile({
          userId: newHost.id,
          nickname: newHost.nickname,
          role: 'host',
          roomId,
          forceRole: true,
        });
      }
    } catch (err) {
      console.error("Failed to assign new host:", err);
    }
  }

  try {
    await deleteDoc(doc(db, `rooms/${roomId}/participants`, userId));
  } catch (err) {
    console.error("Failed to delete participant:", err);
  }
}

export async function clearRoomQueueAndPlayback(roomId: string) {
  try {
    const playbackRef = doc(db, `rooms/${roomId}/playbackState`, 'current');
    await updateDoc(playbackRef, {
      currentVideoId: null,
      currentPlaybackTime: 0,
      isPlaying: false,
      updatedAt: Date.now()
    });

    const queueRef = collection(db, `rooms/${roomId}/queue`);
    const snapshot = await getDocs(queueRef);
    const deletePromises = snapshot.docs.map(docSnap => deleteDoc(doc(db, `rooms/${roomId}/queue`, docSnap.id)));
    await Promise.all(deletePromises);
  } catch (err) {
    console.error("Error clearing room queue and playback on login:", err);
  }
}

