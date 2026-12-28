export interface Room {
  id: string; // Document ID
  roomCode: string;
  hostId: string; // The ID of the host (generated locally and stored in localStorage)
  roomName: string;
  createdAt: number;
  status: 'active' | 'closed';
  isPremium?: boolean;
  songsCompleted?: number;
  settings: {
    autoPlayNext: boolean;
    loopQueue: boolean;
    queueLimit: number;
    allowGuestsToAdd: boolean;
    allowDuplicates: boolean;
    lockRoom: boolean;
    searchKaraokeOnly: boolean;
    maxPendingPerUser: number;
    maxConsecutivePerUser: number;
    gaplessEnabled?: boolean;
    gaplessTransitionDuration?: number;
    freeSongsPosition?: number;
  };
  pendingDisplayRequests?: Array<{
    userId: string;
    nickname: string;
    timestamp: number;
  }>;
  notifyUserId?: string;
  notifyTimestamp?: number;
}

export interface Participant {
  id: string;
  nickname: string;
  avatarUrl?: string;
  role: 'host' | 'guest';
  joinedAt: number;
  lastSeen: number;
  score?: number;
  isOnline?: boolean;
  status?: 'online' | 'idle' | 'offline';
}

export interface QueueItem {
  id: string;
  videoId: string;
  title: string;
  thumbnail: string;
  channel: string;
  duration: string;
  seconds: number;
  addedBy: string;
  addedByUserId?: string;
  artist?: string;
  trackName?: string;
  coverArt?: string;
  status: 'pending' | 'playing' | 'played';
  createdAt: number;
  addedAt?: number;
  timestamp?: number;
  playedAt?: number;
  isPlaceholder?: boolean;
  queuePosition?: number;
  addedAtSongsCompleted?: number;
}

export interface PlaybackState {
  currentVideoId: string | null;
  currentQueueItemId?: string | null;
  currentPlaybackTime: number;
  isPlaying: boolean;
  updatedAt: number;
}

export interface LiveComment {
  id: string;
  senderId?: string;
  userId?: string;
  senderName: string;
  text: string;
  createdAt: number;
  role: 'host' | 'guest';
  avatarUrl?: string;
  type?: 'comment' | 'reaction' | string;
  reactionType?: string;
  reactions?: Record<string, string>;
}

export interface LiveReaction {
  id: string;
  type: string; // e.g. "love" | "fire" | "like" | "party" | "whoa" | "oops"
  senderName: string;
  createdAt: number;
  xOffset: number; // 0-100 percentage
}

export interface UserSubscription {
  planType: 'none' | 'day' | 'weekly' | 'monthly';
  purchaseDate: number;
  expirationDate: number;
  status: 'free_trial' | 'premium_active' | 'expired';
}

export interface UserProfile {
  userId: string;
  nickname: string;
  trialStartedAt: number;
  trialExpiresAt: number;
  subscription: UserSubscription;
  createdAt: number;
  ipAddresses?: string[];
}

export interface PaymentLog {
  id: string;
  userId: string;
  nickname: string;
  amount: number;
  referenceNo: string;
  screenshotTimestamp: string;
  planType: 'day' | 'weekly' | 'monthly';
  approvedAt: number;
  status: 'approved' | 'declined';
  reason: string;
  createdAt: number;
}

