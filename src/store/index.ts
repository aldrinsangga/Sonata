import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { Room, Participant, QueueItem, PlaybackState } from '../lib/types';

export const ANIMAL_AVATARS = [
  "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🦊</text></svg>",
  "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🐼</text></svg>",
  "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🐻</text></svg>",
  "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🐨</text></svg>",
  "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🐰</text></svg>",
  "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🐯</text></svg>",
  "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🦁</text></svg>",
  "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🐧</text></svg>",
];

export interface ToastMessage {
  id: string;
  message: string;
  type?: 'success' | 'info' | 'error';
}

interface AppState {
  userId: string;
  setUserId: (id: string) => void;
  nickname: string;
  setNickname: (name: string) => void;
  avatarUrl: string;
  setAvatarUrl: (url: string) => void;
  isHost: boolean;
  setIsHost: (isHost: boolean) => void;

  // Settings
  isDisplayDevice: boolean;
  setIsDisplayDevice: (val: boolean) => void;
  autoKaraoke: boolean;
  setAutoKaraoke: (val: boolean) => void;
  joinedRooms: string[];
  addJoinedRoom: (id: string) => void;

  // Realtime state synced from Firebase
  currentRoom: Room | null;
  setCurrentRoom: (room: Room | null) => void;
  
  participants: Participant[];
  setParticipants: (p: Participant[]) => void;
  
  queue: QueueItem[];
  setQueue: (q: QueueItem[]) => void;
  
  playbackState: PlaybackState | null;
  setPlaybackState: (p: PlaybackState | null) => void;

  // Network State
  isOnline: boolean;
  setIsOnline: (status: boolean) => void;

  // UI state
  toasts: ToastMessage[];
  addToast: (message: string, type?: 'success' | 'info' | 'error') => void;
  removeToast: (id: string) => void;
  showContactModal: boolean;
  setShowContactModal: (val: boolean) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      userId: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15),
      setUserId: (id) => set({ userId: id }),
      nickname: '',
      setNickname: (name) => set({ nickname: name }),
      avatarUrl: '',
      setAvatarUrl: (url) => set({ avatarUrl: url }),
      isHost: false,
      setIsHost: (isHost) => set({ isHost }),

      isDisplayDevice: false,
      setIsDisplayDevice: (val) => set({ isDisplayDevice: val }),
      autoKaraoke: true,
      setAutoKaraoke: (val) => set({ autoKaraoke: val }),
      joinedRooms: [],
      addJoinedRoom: (id) => set((state) => ({ joinedRooms: [...new Set([...state.joinedRooms, id])] })),

      currentRoom: null,
      setCurrentRoom: (room) => set({ currentRoom: room }),

      participants: [],
      setParticipants: (participants) => set({ participants }),

      queue: [],
      setQueue: (queue) => set({ queue }),

      playbackState: null,
      setPlaybackState: (playbackState) => set({ playbackState }),

      isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
      setIsOnline: (isOnline) => set({ isOnline }),

      toasts: [],
      addToast: (message, type = 'success') => {
        const id = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15);
        set((state) => { if (state.toasts.some(t => t.message === message)) return state; return { toasts: [...state.toasts, { id, message, type }] }; });
        setTimeout(() => {
          set((state) => ({ toasts: state.toasts.filter(t => t.id !== id) }));
        }, 4000); // clear after 4s
      },
      removeToast: (id) => set((state) => ({ toasts: state.toasts.filter(t => t.id !== id) })),
      showContactModal: false,
      setShowContactModal: (val) => set({ showContactModal: val }),
    }),
    {
      name: 'sonata-storage-v1',
      partialize: (state) => ({ 
        userId: state.userId, 
        nickname: state.nickname,
        avatarUrl: state.avatarUrl,
        isDisplayDevice: state.isDisplayDevice,
        autoKaraoke: state.autoKaraoke,
        joinedRooms: state.joinedRooms
      }),
    }
  )
);
