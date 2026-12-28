import express from "express";
import path from "path";
import yts from "yt-search";
import cors from "cors";
import { GoogleGenAI, Type } from "@google/genai";
import fs from "fs";
import { initializeApp } from "firebase/app";
import { 
  getFirestore, 
  doc, 
  getDoc, 
  setDoc, 
  updateDoc, 
  deleteDoc,
  collection, 
  getDocs, 
  query, 
  where, 
  orderBy, 
  limit,
  getCountFromServer,
  collectionGroup
} from "firebase/firestore";

// Read Firebase Config
const firebaseConfig = JSON.parse(fs.readFileSync("./firebase-applet-config.json", "utf-8"));
const firebaseApp = initializeApp(firebaseConfig);
import { initializeFirestore } from "firebase/firestore";
const db = initializeFirestore(firebaseApp, {
  experimentalForceLongPolling: true
}, firebaseConfig.firestoreDatabaseId || "(default)");

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json({ limit: "15mb" })); // Increase JSON limit for payment screenshots

app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

let aiClient: GoogleGenAI | null = null;
let isGeminiKeyDisabled = false;

function getAIClient() {
  if (isGeminiKeyDisabled) return null;
  if (!aiClient && process.env.GEMINI_API_KEY) {
    aiClient = new GoogleGenAI({ 
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
  }
  return aiClient;
}

function handleGeminiError(err: any) {
  const errMsg = String(err?.message || err || '').toLowerCase();
  if (
    errMsg.includes('403') ||
    errMsg.includes('402') ||
    errMsg.includes('resource_exhausted') ||
    errMsg.includes('depleted') ||
    errMsg.includes('prepayment') ||
    errMsg.includes('quota') ||
    errMsg.includes('leaked') ||
    errMsg.includes('permission_denied') ||
    errMsg.includes('unauthorized')
  ) {
    console.warn("[Gemini API] Key unavailable or quota depleted. Switching to heuristic fallback mode.");
    isGeminiKeyDisabled = true;
    aiClient = null;
  }
}

// Durable model executor with failover to gemini-3.1-flash-lite 
async function generateQueriesWithGemini(ai: GoogleGenAI, cleaned: string, isRefresh: boolean = false): Promise<string[]> {
  const salt = isRefresh ? ` Make sure to provide a COMPLETELY DIFFERENT set of queries than usual, maybe focusing on deep cuts, live versions, or highly specific similar artists (Random Salt: ${Math.random()}).` : '';
  const prompt = `Give me 8 to 10 diverse YouTube search queries for karaoke songs related to the ARTIST of the track "${cleaned}". Ensure you focus heavily on this specific artist's discography, their greatest hits, and their direct musical contemporaries.${salt} Do not suggest the exact same song. Return the queries as a JSON array of strings with "Karaoke" included. Example: ["Artist Name Karaoke", "Artist Name greatest hits Karaoke", "Similar Artist Karaoke", "Artist Name deep cuts Karaoke"]`;

  const modelsToTry = ["gemini-2.5-flash", "gemini-3.1-flash-lite"];

  for (const modelName of modelsToTry) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.STRING
            }
          }
        }
      });

      const text = response.text || "[]";
      const parsed = JSON.parse(text);
      if (parsed && Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    } catch (error) {
      handleGeminiError(error);
      if (isGeminiKeyDisabled) break;
    }
  }

  throw new Error("All Gemini models exhausted or unavailable");
}

// Helper to identify creators and channels that systematically disable 3rd-party iframe embedding
function isBlockedChannel(author: string): boolean {
  if (!author) return false;
  const a = author.toLowerCase();
  return (
    a.includes("sing king") ||
    a.includes("singking") ||
    a.includes("stingray") ||
    a.includes("karafun") ||
    a.includes("easy karaoke") ||
    a.includes("easykaraoke") ||
    a.includes("sunfly") ||
    a.includes("vevo")
  );
}

function isBlockedTitle(title: string): boolean {
  if (!title) return false;
  const t = title.toLowerCase();
  return (
    t.includes("sing king") ||
    t.includes("singking") ||
    t.includes("karafun") ||
    t.includes("stingray karaoke")
  );
}

function isBlockedChannelOrTitle(str: string): boolean {
  if (!str) return false;
  return isBlockedChannel(str) || isBlockedTitle(str);
}

// Known embeddable karaoke creators that are verified safe for iframe playback
function isKnownEmbeddableChannel(author: string): boolean {
  if (!author) return false;
  const a = author.toLowerCase();
  return (
    a.includes("karaoke original") ||
    a.includes("karaking") ||
    a.includes("atomic karaoke") ||
    a.includes("party tyme") ||
    a.includes("starlight") ||
    a.includes("musisi") ||
    a.includes("edkara") ||
    a.includes("bellysings") ||
    a.includes("coversph") ||
    a.includes("anz works") ||
    a.includes("karaokestudio") ||
    a.includes("megahits karaoke") ||
    a.includes("sing2piano") ||
    a.includes("sing2guitar") ||
    a.includes("acoustic lounge")
  );
}

// Helper to filter non-karaoke and blocked videos
function isKaraokeVideo(v: any): boolean {
  const title = (v.title || "").toLowerCase();
  const author = (v.author?.name || v.channel || "").toLowerCase();
  
  // 0. Explicitly block copyright-restricted creators that disable third-party embedding
  if (isBlockedChannel(author) || isBlockedTitle(title)) {
    return false;
  }

  // 1. Exclude typical blocked/non-karaoke files immediately
  const isOfficialTrack = title.includes("official music video") ||
                          title.includes("official video") ||
                          title.includes("official audio") ||
                          title.includes("lyric video") ||
                          title.includes("live performance") ||
                          title.includes("tour video") ||
                          title.includes("music video") ||
                          title.includes("concert version") ||
                          title.includes("behind the scenes") ||
                          title.includes("making of");

  // If indeed it's an official track but does not explicitly contain "karaoke" or "instrumental", block it
  if (isOfficialTrack && !title.includes("karaoke") && !title.includes("instrumental") && !title.includes("sing along")) {
    return false;
  }

  // 2. Must contain key karaoke/instrumental terms in title or author
  const hasKaraokeKeyword = title.includes("karaoke") || 
                            title.includes("instrumental") || 
                            title.includes("sing along") ||
                            author.includes("karaoke") || 
                            author.includes("instrumentaltv");
  
  if (!hasKaraokeKeyword) {
    return false;
  }

  // 3. Exclude non-videos (e.g. playlists, channels, live streams, shorts)
  if (v.type && v.type !== "video") {
    return false;
  }

  // 4. Exclude extremely short or extremely long loops
  if (v.seconds && (v.seconds < 45 || v.seconds > 660)) {
    return false;
  }

  return true;
}

// Simple in-memory cache to guarantee high-performance, prevent network timeouts, and bypass rate limits
interface CacheEntry<T> {
  data: T;
  expiry: number;
}

const searchCache = new Map<string, CacheEntry<any[]>>();
const oembedCache = new Map<string, CacheEntry<boolean>>();
const geminiRecCache = new Map<string, CacheEntry<string[]>>();
const apiRecommendationsCache = new Map<string, CacheEntry<any>>();
const spotifyMatchesMemoryCache = new Map<string, CacheEntry<any>>();
const spotifyEnrichMemoryCache = new Map<string, CacheEntry<{ trackName: string; artist: string; coverArt: string }>>();
const musicTracksMemoryCache = new Map<string, CacheEntry<Array<{ id: string; trackName: string; artist: string; coverArt: string }>>>();
const trackContextCache = new Map<string, CacheEntry<{ trackName: string; artist: string; genre: string }>>();
let crowdFavoritesCache: CacheEntry<any[]> | null = null;

const CACHE_DURATION_SEARCH = 30 * 60 * 1000; // 30 minutes
const CACHE_DURATION_OEMBED = 60 * 60 * 1000; // 1 hour
const CACHE_DURATION_GEMINI_REC = 24 * 60 * 60 * 1000; // 24 hours
const CACHE_DURATION_API_RECS = 30 * 60 * 1000; // 30 minutes
const CACHE_DURATION_MUSIC_TRACKS = 15 * 60 * 1000; // 15 minutes
const CACHE_DURATION_TRACK_CONTEXT = 24 * 60 * 60 * 1000; // 24 hours
const CACHE_DURATION_CROWD = 5 * 60 * 1000; // 5 minutes
const MAX_CACHE_SIZE = 1000;

function setCache<T>(cache: Map<string, CacheEntry<T>>, key: string, value: T, duration: number) {
  if (cache.size >= MAX_CACHE_SIZE) {
    const firstKey = cache.keys().next().value;
    if (firstKey !== undefined) cache.delete(firstKey);
  }
  cache.set(key, { data: value, expiry: Date.now() + duration });
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timeoutId: any;
  const timeoutPromise = new Promise<T>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(message)), ms);
  });
  const wrappedPromise = promise.finally(() => clearTimeout(timeoutId));
  wrappedPromise.catch(() => {});
  return Promise.race([
    wrappedPromise,
    timeoutPromise
  ]);
}

// Check with parallel batching & aggressive caching for fast verification
async function checkEmbeddableWithFallback(videoPool: any[], maxPool: number = 16): Promise<any[]> {
  const UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
  const pool = videoPool.slice(0, maxPool);

  const results = await Promise.all(
    pool.map(async (v) => {
      if (!v || !v.videoId) return null;

      const title = (v.title || "").toLowerCase();
      const author = (v.author?.name || v.channel || "").toLowerCase();

      if (isBlockedChannel(author) || isBlockedTitle(title)) {
        setCache(oembedCache, v.videoId, false, CACHE_DURATION_OEMBED);
        return null;
      }

      if (isKnownEmbeddableChannel(author)) {
        setCache(oembedCache, v.videoId, true, CACHE_DURATION_OEMBED);
        return v;
      }

      const cached = oembedCache.get(v.videoId);
      if (cached && cached.expiry > Date.now()) {
        return cached.data ? v : null;
      }

      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 900);

        const oembedRes = await fetch(
          `https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${v.videoId}`,
          {
            headers: { "User-Agent": UserAgent },
            signal: controller.signal
          }
        );
        clearTimeout(timeout);

        if (oembedRes.status === 200) {
          setCache(oembedCache, v.videoId, true, CACHE_DURATION_OEMBED);
          return v;
        } else if (oembedRes.status === 401 || oembedRes.status === 403 || oembedRes.status === 404 || oembedRes.status === 400) {
          setCache(oembedCache, v.videoId, false, CACHE_DURATION_OEMBED);
          return null;
        } else {
          return v;
        }
      } catch (err) {
        return v;
      }
    })
  );

  return results.filter(Boolean);
}

// Rate Limiting Map
const rateLimitMap = new Map<string, { count: number, resetAt: number }>();
// Cleanup stale rate limit entries every hour
setInterval(() => {
  const now = Date.now();
  for (const [key, value] of rateLimitMap.entries()) {
    if (now > value.resetAt) {
      rateLimitMap.delete(key);
    }
  }
}, 60 * 60 * 1000);

// Subscription Validation Helper
async function getUserSubscription(userId: string, nickname?: string, ipAddress?: string) {
  if (!userId) {
    throw new Error("User ID is required");
  }
  const userRef = doc(db, "users", userId);
  const userSnap = await getDoc(userRef);
  
  let data: any;
  const now = Date.now();
  const todayStr = new Date(now).toISOString().split('T')[0];

  if (!userSnap.exists()) {
    const trialStartedAt = now;
    data = {
      userId,
      nickname: nickname || "Guest",
      trialStartedAt,
      trialExpiresAt: trialStartedAt + 30 * 60 * 1000, // 30 minutes
      lastTrialResetDate: todayStr,
      subscription: {
        planType: "none",
        purchaseDate: 0,
        expirationDate: 0,
        status: "free_trial"
      },
      createdAt: now,
      ipAddresses: ipAddress ? [ipAddress] : []
    };
    await setDoc(userRef, data);
  } else {
    data = userSnap.data();
    let updated = false;
    const updates: any = {};
    if (nickname && data.nickname !== nickname) {
      data.nickname = nickname;
      updates.nickname = nickname;
      updated = true;
    }
    if (ipAddress && (!data.ipAddresses || !data.ipAddresses.includes(ipAddress))) {
      const ipAddresses = [...(data.ipAddresses || []), ipAddress];
      data.ipAddresses = ipAddresses;
      updates.ipAddresses = ipAddresses;
      updated = true;
    }
    
    // Daily free trial refresh check
    if (data.lastTrialResetDate !== todayStr) {
      data.lastTrialResetDate = todayStr;
      data.trialStartedAt = now;
      data.trialExpiresAt = now + 30 * 60 * 1000; // 30 minutes
      updates.lastTrialResetDate = todayStr;
      updates.trialStartedAt = now;
      updates.trialExpiresAt = now + 30 * 60 * 1000;
      updated = true;
    }

    if (updated) {
      await updateDoc(userRef, updates);
    }
  }

  let status: "free_trial" | "premium_active" | "expired" = "free_trial";
  let planType = data.subscription?.planType || "none";
  let expirationDate = data.subscription?.expirationDate || 0;
  let purchaseDate = data.subscription?.purchaseDate || 0;

  // Auto-downgrade check on status fetch if subscription expired
  if (planType !== "none" && expirationDate > 0 && expirationDate <= now) {
    const updatedSub = {
      planType: "none",
      purchaseDate: purchaseDate,
      expirationDate: 0,
      status: "expired"
    };
    if (data.subscription) {
      data.subscription = updatedSub;
    }
    const userRef = doc(db, "users", userId);
    await updateDoc(userRef, {
      subscription: updatedSub
    }).catch(err => console.error("Error updating user subscription on expiry:", err));
    
    planType = "none";
    expirationDate = 0;

    // Downgrade hosted rooms
    downgradeHostedRooms(userId).catch(err => console.error("Auto-downgrade hosted rooms failed:", err));
  }

  let trialStartedAt = data.trialStartedAt || now;
  let trialExpiresAt = data.trialExpiresAt || (trialStartedAt + 30 * 60 * 1000);

  let remainingTimeMs = 0;
  let remainingFormatted = "Expired";

  if (planType !== "none" && expirationDate > now) {
    status = "premium_active";
    remainingTimeMs = expirationDate - now;
    const diffHours = Math.floor(remainingTimeMs / (1000 * 60 * 60));
    if (diffHours >= 24) {
      const diffDays = Math.floor(diffHours / 24);
      remainingFormatted = `${diffDays} day${diffDays > 1 ? 's' : ''} left`;
    } else if (diffHours > 0) {
      remainingFormatted = `${diffHours} hour${diffHours > 1 ? 's' : ''} left`;
    } else {
      const diffMins = Math.floor(remainingTimeMs / (1000 * 60));
      remainingFormatted = `${diffMins} min${diffMins > 1 ? 's' : ''} left`;
    }
  } else {
    if (now < trialExpiresAt) {
      status = "free_trial";
      remainingTimeMs = trialExpiresAt - now;
      const diffMins = Math.floor(remainingTimeMs / (1000 * 60));
      if (diffMins > 0) {
        remainingFormatted = `${diffMins} min${diffMins > 1 ? 's' : ''} left`;
      } else {
        remainingFormatted = "Seconds left";
      }
    } else {
      status = "expired";
      remainingTimeMs = 0;
      remainingFormatted = "Daily limit ended";
    }
  }

  return {
    userId: data.userId,
    nickname: data.nickname || "Guest",
    trialStartedAt,
    trialExpiresAt,
    subscription: {
      planType,
      purchaseDate,
      expirationDate,
      status
    },
    remainingTimeMs,
    remainingFormatted
  };
}

// Helpers to sync user premium upgrades to hosted rooms
async function upgradeHostedRooms(userId: string) {
  try {
    const roomsRef = collection(db, "rooms");
    const q = query(roomsRef, where("hostId", "==", userId), where("status", "==", "active"));
    const snapshot = await getDocs(q);
    for (const d of snapshot.docs) {
      await updateDoc(doc(db, "rooms", d.id), {
        isPremium: true,
        "settings.queueLimit": 200
      });
    }
    console.log(`Successfully upgraded hosted rooms for user ${userId}`);
  } catch (err) {
    console.error("Error upgrading hosted rooms:", err);
  }
}

async function downgradeHostedRooms(userId: string) {
  try {
    const roomsRef = collection(db, "rooms");
    const q = query(roomsRef, where("hostId", "==", userId), where("status", "==", "active"));
    const snapshot = await getDocs(q);
    for (const d of snapshot.docs) {
      await updateDoc(doc(db, "rooms", d.id), {
        isPremium: false,
        "settings.queueLimit": 50
      });
    }
    console.log(`Successfully downgraded hosted rooms for user ${userId}`);
  } catch (err) {
    console.error("Error downgrading hosted rooms:", err);
  }
}

// Endpoint: Check Subscription Status
app.get("/api/subscription/status", async (req, res) => {
  try {
    const userId = req.query.userId as string;
    const nickname = req.query.nickname as string;
    const ip = req.ip || "";

    if (!userId) {
      return res.status(400).json({ error: "userId is required" });
    }

    const sub = await getUserSubscription(userId, nickname, ip);
    return res.json(sub);
  } catch (error: any) {
    console.error("Subscription check error:", error);
    return res.status(500).json({ error: error.message });
  }
});


// Admin Auth Middleware
const requireAdminAuth = (req: express.Request, res: express.Response, next: express.NextFunction) => {
  const authHeader = req.headers.authorization;
  const expectedToken = Buffer.from("aldrinsangga:Renren_1995").toString("base64");
  if (!authHeader || authHeader !== `Basic ${expectedToken}`) {
    return res.status(401).json({ error: "Unauthorized access to admin API" });
  }
  next();
};

// Endpoint: Admin Panel - Verify Token
app.get("/api/admin/verify", requireAdminAuth, (req, res) => {
  return res.json({ success: true });
});

// Endpoint: Admin Panel - Get Subscribers
app.get("/api/admin/subscribers", requireAdminAuth, async (req, res) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const pageSize = parseInt(req.query.pageSize as string) || 10;
    
    const usersRef = collection(db, "users");
    const countSnap = await getCountFromServer(usersRef);
    const totalCount = countSnap.data().count;
    
    const fetchLimit = page * pageSize;
    const q = query(usersRef, orderBy("createdAt", "desc"), limit(fetchLimit));
    const snap = await getDocs(q);
    
    // Slice the last `pageSize` results
    const allDocs = snap.docs.map(doc => doc.data());
    const startIndex = (page - 1) * pageSize;
    const paginatedUsers = allDocs.slice(startIndex, startIndex + pageSize);
    
    return res.json({
      users: paginatedUsers,
      totalCount,
      totalPages: Math.ceil(totalCount / pageSize),
      currentPage: page
    });
  } catch (error: any) {
    console.error("Admin subscribers error:", error);
    return res.status(500).json({ error: error.message });
  }
});

// Endpoint: Admin Panel - Extend Subscription
app.post("/api/admin/extend", requireAdminAuth, async (req, res) => {
  try {
    const { userId, planType, extendDurationHours, nickname } = req.body;
    if (!userId) {
      return res.status(400).json({ error: "userId is required" });
    }

    const userRef = doc(db, "users", userId);
    const userSnap = await getDoc(userRef);
    let userData: any;
    const now = Date.now();

    if (!userSnap.exists()) {
      // Auto-initialize user profile if extending an active guest or new user
      const trialStartedAt = now;
      const todayStr = new Date(now).toISOString().split('T')[0];
      userData = {
        userId,
        nickname: nickname || "Guest",
        trialStartedAt,
        trialExpiresAt: trialStartedAt + 30 * 60 * 1000, // 30 minutes
        lastTrialResetDate: todayStr,
        subscription: {
          planType: "none",
          purchaseDate: 0,
          expirationDate: 0,
          status: "free_trial"
        },
        createdAt: now,
        ipAddresses: []
      };
      await setDoc(userRef, userData);
    } else {
      userData = userSnap.data();
    }

    const currentExp = userData.subscription?.expirationDate || now;
    const baseDate = currentExp > now ? currentExp : now;
    const additionalMs = Number(extendDurationHours || 24) * 60 * 60 * 1000;
    const newExp = baseDate + additionalMs;

    await updateDoc(userRef, {
      "subscription.planType": planType || userData.subscription?.planType || "day",
      "subscription.expirationDate": newExp,
      "subscription.status": "premium_active"
    });

    // Sync premium upgrades to all of their hosted rooms
    await upgradeHostedRooms(userId);

    return res.json({ success: true, newExpirationDate: newExp });
  } catch (error: any) {
    console.error("Admin extend error:", error);
    return res.status(500).json({ error: error.message });
  }
});

// Endpoint: Admin Panel - Get Real-time Active Users in rooms

app.get("/api/admin/dashboard-stats", requireAdminAuth, async (req, res) => {
  try {
    // 1. Get Karaoke Rooms
    let allRooms: any[] = [];
    try {
      const roomsSnap = await getDocs(collection(db, "rooms"));
      allRooms = roomsSnap.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
    } catch (err: any) {
      console.warn("Dashboard rooms query warning:", err?.message || err);
    }

    // 1b. Get Participants (for all rooms)
    let karaokeParticipants: any[] = [];
    try {
      const participantsSnap = await getDocs(collectionGroup(db, "participants"));
      karaokeParticipants = participantsSnap.docs.map(d => {
        const data = d.data() as any;
        const roomId = d.ref.parent.parent ? d.ref.parent.parent.id : 'unknown';
        return { id: d.id, roomId, ...data };
      });
    } catch (err: any) {
      console.warn("Dashboard participants query warning:", err?.message || err);
    }

    // 2. Get Users
    let rawUsers: any[] = [];
    try {
      const usersSnap = await getDocs(collection(db, "users"));
      rawUsers = usersSnap.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
    } catch (err: any) {
      console.warn("Dashboard users query warning:", err?.message || err);
    }

    // Merge users, room participants, and room hosts so existing & active profiles always appear
    const hostIds = new Set<string>(
      allRooms.map(r => r.hostId).filter((id: any) => typeof id === 'string' && id.length > 0)
    );
    const customerMap = new Map<string, any>();

    for (const u of rawUsers) {
      const uid = u.userId || u.id;
      if (!uid) continue;
      const normalizedRole = u.role || (hostIds.has(uid) ? "host" : "guest");
      customerMap.set(uid, {
        ...u,
        id: uid,
        userId: uid,
        nickname: u.nickname?.trim() || "Guest",
        role: normalizedRole,
        subscription: u.subscription?.status
          ? u.subscription
          : {
              planType: u.subscription?.planType || "none",
              purchaseDate: u.subscription?.purchaseDate || 0,
              expirationDate: u.subscription?.expirationDate || 0,
              status: "free_trial",
            },
        lastSeen: u.lastSeen || u.updatedAt || u.createdAt || 0,
      });
    }

    for (const p of karaokeParticipants) {
      const uid = p.id;
      if (!uid) continue;
      const participantRole = (p.role === "host" || p.isHost === true || hostIds.has(uid)) ? "host" : "guest";
      const existing = customerMap.get(uid);
      const pSeen = p.lastSeen || p.joinedAt || 0;
      if (!existing) {
        customerMap.set(uid, {
          id: uid,
          userId: uid,
          nickname: p.nickname?.trim() || "Guest",
          role: participantRole,
          avatarUrl: p.avatarUrl || "",
          lastRoomId: p.roomId || "",
          subscription: {
            planType: "none",
            purchaseDate: 0,
            expirationDate: 0,
            status: "free_trial",
          },
          createdAt: p.joinedAt || pSeen || 0,
          lastSeen: pSeen,
        });
      } else {
        const shouldUseParticipantName =
          p.nickname?.trim() &&
          (existing.nickname === "Guest" || pSeen >= (existing.lastSeen || 0));
        customerMap.set(uid, {
          ...existing,
          nickname: shouldUseParticipantName ? p.nickname.trim() : existing.nickname,
          role: (existing.role === "host" || participantRole === "host") ? "host" : "guest",
          avatarUrl: existing.avatarUrl || p.avatarUrl || "",
          lastRoomId: p.roomId || existing.lastRoomId || "",
          lastSeen: Math.max(existing.lastSeen || 0, pSeen),
        });
      }
    }

    for (const room of allRooms) {
      const uid = room.hostId;
      if (!uid) continue;
      if (!customerMap.has(uid)) {
        customerMap.set(uid, {
          id: uid,
          userId: uid,
          nickname: room.hostNickname?.trim() || "Host",
          role: "host",
          lastRoomId: room.id,
          subscription: {
            planType: "none",
            purchaseDate: 0,
            expirationDate: 0,
            status: room.isPremium ? "premium_active" : "free_trial",
          },
          createdAt: room.createdAt || 0,
          lastSeen: room.createdAt || 0,
        });
      } else {
        const existing = customerMap.get(uid);
        if (existing.role !== "host") {
          customerMap.set(uid, { ...existing, role: "host" });
        }
      }
    }

    const customers = Array.from(customerMap.values()).sort(
      (a, b) => (b.lastSeen || b.createdAt || 0) - (a.lastSeen || a.createdAt || 0)
    );

    // 3. Get Support Tickets
    let supportTickets: any[] = [];
    try {
      const supportSnap = await getDocs(collection(db, "support_tickets"));
      supportTickets = supportSnap.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
    } catch (err: any) {
      console.warn("Dashboard support tickets query warning:", err?.message || err);
    }

    // 4. Get Played Songs
    let karaokePlayedSongs: any[] = [];
    try {
      const queueSnap = await getDocs(query(collectionGroup(db, "queue"), where("status", "==", "played")));
      karaokePlayedSongs = queueSnap.docs.map(d => {
        const data = d.data() as any;
        const roomId = d.ref.parent.parent ? d.ref.parent.parent.id : 'unknown';
        return { id: d.id, roomId, ...data };
      });
    } catch (err: any) {
      console.warn("Dashboard played songs query warning:", err?.message || err);
    }

    const openTickets = supportTickets.filter(t => (t.status || "open") === "open").length;

    res.json({
      success: true,
      data: {
        karaokeRooms: allRooms,
        karaokeParticipants,
        karaokePlayedSongs,
        customers,
        supportTickets,
        stats: {
          totalRooms: allRooms.length,
          totalParticipants: karaokeParticipants.length,
          totalSongsPlayed: karaokePlayedSongs.length,
          totalCustomers: customers.length,
          openTickets,
        }
      }
    });
  } catch (error: any) {
    console.error("Dashboard stats error:", error);
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/admin/active-users", requireAdminAuth, async (req, res) => {
  try {
    // 1. Fetch all rooms
    const roomsRef = collection(db, "rooms");
    // We only care about active rooms to get real-time users
    const roomsQuery = query(roomsRef, where("status", "==", "active"));
    const roomsSnap = await getDocs(roomsQuery);
    
    const activeUsers: any[] = [];
    const now = Date.now();
    
    // 2. Collect all participants first
    let allParticipants: any[] = [];
    for (const roomDoc of roomsSnap.docs) {
      const roomData = roomDoc.data();
      const roomId = roomDoc.id;
      const roomName = roomData.roomName || "Untitled Room";
      const roomCode = roomData.roomCode || "";
      
      const partsRef = collection(db, `rooms/${roomId}/participants`);
      const partsSnap = await getDocs(partsRef);
      
      for (const partDoc of partsSnap.docs) {
        const partData = partDoc.data();
        allParticipants.push({
          userId: partDoc.id,
          roomName,
          roomCode,
          roomId,
          partData
        });
      }
    }

    // 3. Sort by lastSeen descending
    allParticipants.sort((a, b) => {
      const lastA = a.partData.lastSeen || 0;
      const lastB = b.partData.lastSeen || 0;
      return lastB - lastA;
    });

    // 4. Paginate
    const page = parseInt(req.query.page as string) || 1;
    const pageSize = parseInt(req.query.pageSize as string) || 10;
    const startIndex = (page - 1) * pageSize;
    const endIndex = startIndex + pageSize;
    const paginatedParticipants = allParticipants.slice(startIndex, endIndex);
    
    // 5. Fetch user profiles and build activeUsers array
    for (const p of paginatedParticipants) {
      const initialNickname = p.partData.nickname || "Guest";
      const sub = await getUserSubscription(p.userId, initialNickname);
      
      activeUsers.push({
        userId: p.userId,
        nickname: sub.nickname,
        role: p.partData.role || "guest",
        joinedAt: p.partData.joinedAt || now,
        lastSeen: p.partData.lastSeen || now,
        roomName: p.roomName,
        roomCode: p.roomCode,
        roomId: p.roomId,
        trialStartedAt: sub.trialStartedAt,
        trialExpiresAt: sub.trialExpiresAt,
        subscription: {
          status: sub.subscription.status,
          planType: sub.subscription.planType,
          expirationDate: sub.subscription.expirationDate
        }
      });
    }
    
    return res.json({
      users: activeUsers,
      totalUsers: allParticipants.length,
      totalPages: Math.ceil(allParticipants.length / pageSize),
      currentPage: page
    });
  } catch (error: any) {
    console.error("Admin active users error:", error);
    return res.status(500).json({ error: error.message });
  }
});

// Endpoint: Admin Panel - Cancel Subscription
app.post("/api/admin/cancel", requireAdminAuth, async (req, res) => {
  try {
    const { userId } = req.body;
    if (!userId) {
      return res.status(400).json({ error: "userId is required" });
    }

    const userRef = doc(db, "users", userId);
    await updateDoc(userRef, {
      "subscription.planType": "none",
      "subscription.expirationDate": 0,
      "subscription.status": "expired"
    });

    // Downgrade all hosted rooms
    await downgradeHostedRooms(userId);

    return res.json({ success: true });
  } catch (error: any) {
    console.error("Admin cancel error:", error);
    return res.status(500).json({ error: error.message });
  }
});

// Endpoint: Admin Panel - Get Payments
app.get("/api/admin/payments", requireAdminAuth, async (req, res) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const pageSize = parseInt(req.query.pageSize as string) || 10;
    
    const paymentsRef = collection(db, "payments");
    const countSnap = await getCountFromServer(paymentsRef);
    const totalCount = countSnap.data().count;
    
    const fetchLimit = page * pageSize;
    const q = query(paymentsRef, orderBy("createdAt", "desc"), limit(fetchLimit));
    const snap = await getDocs(q);
    
    // Slice the last `pageSize` results
    const allDocs = snap.docs.map(doc => doc.data());
    const startIndex = (page - 1) * pageSize;
    const paginatedPayments = allDocs.slice(startIndex, startIndex + pageSize);
    
    return res.json({
      payments: paginatedPayments,
      totalCount,
      totalPages: Math.ceil(totalCount / pageSize),
      currentPage: page
    });
  } catch (error: any) {
    console.error("Admin payments error:", error);
    return res.status(500).json({ error: error.message });
  }
});

// API route for YouTube search

// --- SPOTIFY & MUSIC METADATA INTEGRATION ---
let spotifyToken = '';
let spotifyTokenExpiry = 0;

async function getValidSpotifyToken() {
  if (spotifyToken && Date.now() < spotifyTokenExpiry) {
    return spotifyToken;
  }
  const clientId = process.env.SPOTIFY_CLIENT_ID || '7fd12d04ef8841fd806834488b1e200c';
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET || 'ae5494fe781d48f8bc07350a73a36e86';
  
  if (!process.env.SPOTIFY_CLIENT_ID) {
    console.log("[Spotify Auth] SPOTIFY_CLIENT_ID not found in env, using fallback");
  }

  const credentials = Buffer.from(clientId + ':' + clientSecret).toString('base64');
  try {
    const response = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        'Authorization': 'Basic ' + credentials,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: 'grant_type=client_credentials'
    });
    if (!response.ok) {
      console.error(`[Spotify Auth] Failed to fetch token: ${response.status} ${response.statusText}`);
      const errText = await response.text();
      console.error(`[Spotify Auth] Response: ${errText}`);
      return null;
    }
    const data = await response.json();
    spotifyToken = data.access_token;
    spotifyTokenExpiry = Date.now() + (data.expires_in - 60) * 1000;
    console.log("[Spotify Auth] Successfully fetched new token");
    return spotifyToken;
  } catch (err) {
    console.error("[Spotify Auth] Error fetching token:", err);
    return null;
  }
}

async function getSpotifyTrackDetails(query: string): Promise<{ trackName: string; artist: string; coverArt: string } | null> {
  const sanitizeKey = query.toLowerCase().replace(/[^a-z0-9_]/g, '_');
  const memCached = spotifyEnrichMemoryCache.get(sanitizeKey);
  if (memCached && memCached.expiry > Date.now()) {
    return memCached.data;
  }

  const cacheRef = doc(db, 'spotifyEnrichCache', sanitizeKey);
  try {
    const cacheSnap = await withTimeout(getDoc(cacheRef), 2000, "enrich cache timeout");
    if (cacheSnap.exists()) {
      const data = cacheSnap.data() as { trackName: string; artist: string; coverArt: string };
      setCache(spotifyEnrichMemoryCache, sanitizeKey, data, CACHE_DURATION_SEARCH);
      return data;
    }
  } catch(e) {}

  const token = await getValidSpotifyToken();
  if (!token) return null;
  try {
    const spotRes = await fetch(`https://api.spotify.com/v1/search?q=${encodeURIComponent(query)}&type=track&market=US&limit=1`, {
      headers: { 'Authorization': `Bearer ${token}` },
      signal: AbortSignal.timeout(4000)
    });
    if (spotRes.ok) {
      const spotData = await spotRes.json();
      const t = spotData.tracks?.items?.[0];
      if (t) {
        const details = {
          trackName: t.name,
          artist: t.artists[0]?.name || "Unknown Artist",
          coverArt: t.album?.images[0]?.url || ""
        };
        setCache(spotifyEnrichMemoryCache, sanitizeKey, details, CACHE_DURATION_SEARCH);
        setDoc(cacheRef, details).catch(() => {});
        return details;
      }
    }
  } catch (err) {
    // ignore
  }
  return null;
}

function isKaraokeTrackOrArtist(artist: string, trackName: string): boolean {
  const str = `${artist} ${trackName}`.toLowerCase();
  return (
    str.includes("karaoke") ||
    str.includes("sing king") ||
    str.includes("singking") ||
    str.includes("karafun") ||
    str.includes("stingray") ||
    str.includes("sing along") ||
    str.includes("singalong") ||
    str.includes("sing-along") ||
    str.includes("backing track") ||
    str.includes("instrumental track") ||
    str.includes("minus one") ||
    str.includes("minusone") ||
    str.includes("minus-one") ||
    str.includes("vocalless") ||
    str.includes("vocal-less") ||
    str.includes("vocal free") ||
    str.includes("vocal-free") ||
    str.includes("no vocal") ||
    str.includes("no vocals") ||
    str.includes("off vocal") ||
    str.includes("karaoke version") ||
    str.includes("karaoke tribute")
  );
}

function isLowQualityCoverTrack(artist: string, trackName: string, rawQuery: string): boolean {
  const hay = `${artist} ${trackName}`.toLowerCase();
  const qLower = (rawQuery || "").toLowerCase();
  const noveltyTerms = [
    "kidz bop", "lullaby", "lullabies", "music box", "8-bit", "chiptune",
    "ringtone", "tribute band", "made famous by", "sound-alike"
  ];
  return noveltyTerms.some((term) => hay.includes(term) && !qLower.includes(term));
}

// Multi-source music track searcher (Spotify -> iTunes -> Deezer) with memory cache
async function fetchMusicTracks(query: string) {
  const normalizedQ = query.toLowerCase().trim();
  const memCached = musicTracksMemoryCache.get(normalizedQ);
  if (memCached && memCached.expiry > Date.now()) {
    return memCached.data;
  }

  let tracks: Array<{ id: string; trackName: string; artist: string; coverArt: string }> = [];

  // 1. Try Spotify Web API if token is available
  const token = await getValidSpotifyToken();
  if (token) {
    try {
      const spotRes = await fetch(`https://api.spotify.com/v1/search?q=${encodeURIComponent(query)}&type=track&market=US&limit=15`, {
        headers: { 'Authorization': `Bearer ${token}` },
        signal: AbortSignal.timeout(4000)
      });
      if (spotRes.ok) {
        const spotData = await spotRes.json();
        const items = spotData.tracks?.items || [];
        if (items.length > 0) {
          const seen = new Set();
          const uniqueItems = items.filter((t: any) => {
            const artist = t.artists[0]?.name || "Unknown Artist";
            const name = t.name || "";
            if (isKaraokeTrackOrArtist(artist, name)) return false;
            if (isLowQualityCoverTrack(artist, name, query)) return false;
            const trackStr = (name + " - " + artist).toLowerCase();
            if (seen.has(trackStr)) return false;
            seen.add(trackStr);
            return true;
          });
          tracks = uniqueItems.map((t: any) => ({
            id: "sp_" + t.id,
            trackName: t.name,
            artist: t.artists[0]?.name || "Unknown Artist",
            coverArt: t.album?.images[0]?.url || ""
          }));
        }
      }
    } catch (err) {
      // Ignore and proceed to iTunes
    }
  }

  // 2. Fallback to iTunes API if Spotify produced no results
  if (tracks.length === 0) {
    try {
      const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=song&limit=15`, {
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) {
        const data = await res.json();
        if (data.results && data.results.length > 0) {
          const seen = new Set();
          const uniqueResults = data.results.filter((t: any) => {
            const artist = t.artistName || "Unknown Artist";
            const name = t.trackName || "";
            if (isKaraokeTrackOrArtist(artist, name)) return false;
            if (isLowQualityCoverTrack(artist, name, query)) return false;
            const trackStr = (name + " - " + artist).toLowerCase();
            if (seen.has(trackStr)) return false;
            seen.add(trackStr);
            return true;
          });
          tracks = uniqueResults.map((t: any) => ({
            id: "it_" + t.trackId,
            trackName: t.trackName,
            artist: t.artistName,
            coverArt: t.artworkUrl100 ? t.artworkUrl100.replace("100x100bb", "600x600bb") : ""
          }));
        }
      }
    } catch (err) {
      // Ignore and proceed to Deezer
    }
  }

  // 3. Fallback to Deezer API
  if (tracks.length === 0) {
    try {
      const res = await fetch(`https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=15`, {
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) {
        const data = await res.json();
        if (data.data && data.data.length > 0) {
          const uniqueResults = data.data.filter((t: any) => {
            const artist = t.artist?.name || "Unknown Artist";
            const name = t.title || "";
            if (isKaraokeTrackOrArtist(artist, name)) return false;
            if (isLowQualityCoverTrack(artist, name, query)) return false;
            return true;
          });
          tracks = uniqueResults.map((t: any) => ({
            id: "dz_" + t.id,
            trackName: t.title,
            artist: t.artist?.name || "Unknown Artist",
            coverArt: t.album?.cover_xl || t.album?.cover_big || t.album?.cover_medium || ""
          }));
        }
      }
    } catch (err) {
      // Ignore
    }
  }

  if (tracks.length > 0) {
    setCache(musicTracksMemoryCache, normalizedQ, tracks, CACHE_DURATION_MUSIC_TRACKS);
  }
  return tracks;
}

// Map Music Track (Spotify/iTunes/Deezer) to YouTube Video ID using Memory + Firestore cache
async function getYouTubeVideoIdForMusicTrack(musicTrack: { id: string; trackName: string; artist: string; coverArt: string }, karaokeOnly: boolean = true): Promise<any> {
  const cleanArtist = (musicTrack.artist || "").toLowerCase().replace(/[^a-z0-9]/g, '');
  const cleanTrack = (musicTrack.trackName || "").toLowerCase().replace(/[^a-z0-9]/g, '');
  let baseId = (musicTrack.id || "").replace(/[^a-zA-Z0-9_]/g, '');
  if (!baseId || baseId.length < 3 || baseId.startsWith('resolve_')) {
    baseId = `${cleanArtist}_${cleanTrack}`;
  }
  if (!baseId || baseId.length < 3) {
    baseId = `track_${cleanArtist}_${cleanTrack}`;
  }
  const cacheKey = `${baseId}${karaokeOnly ? '_karaoke' : ''}`;
  const memCached = spotifyMatchesMemoryCache.get(cacheKey);
  if (memCached && memCached.expiry > Date.now()) {
    return memCached.data;
  }

  const cacheRef = doc(db, 'spotifyMatches', cacheKey);

  try {
    const cacheSnap = await withTimeout(getDoc(cacheRef), 2000, "match cache timeout");
    if (cacheSnap.exists()) {
      const cachedData = cacheSnap.data();
      if (cachedData && cachedData.videoId && cachedData.videoId.length === 11 && !cachedData.videoId.includes('_')) {
        setCache(spotifyMatchesMemoryCache, cacheKey, cachedData, CACHE_DURATION_SEARCH);
        return cachedData;
      }
    }
  } catch(e) {
    // proceed to search
  }
  
  const artist = musicTrack.artist || "Unknown Artist";
  const title = musicTrack.trackName;
  const cleanQ = artist + " - " + title;
  const searchQ = cleanQ + (karaokeOnly ? " karaoke" : "");
  
  let videoId = null;
  let duration = "4:00";
  let seconds = 240;
  
  const queriesToTry = [searchQ];
  if (searchQ !== cleanQ) {
    queriesToTry.push(cleanQ);
  }

  for (const q of queriesToTry) {
    if (videoId) break;
    try {
      const r = await withTimeout<any>(yts(q), 4500, "yt-search timeout");
      const initialVideos = r.videos || [];
      
      const filteredVideos = karaokeOnly 
        ? initialVideos.filter(isKaraokeVideo)
        : initialVideos.filter((v: any) => {
            const t = (v.title || "").toLowerCase();
            const a = (v.author?.name || "").toLowerCase();
            if (isBlockedChannelOrTitle(a) || isBlockedChannelOrTitle(t)) return false;
            if (v.type && v.type !== "video") return false;
            if (v.seconds && (v.seconds < 45 || v.seconds > 660)) return false;
            return true;
        });
        
      const candidateList = filteredVideos.length > 0 
        ? filteredVideos 
        : (karaokeOnly ? [] : initialVideos.filter((v: any) => !isBlockedChannelOrTitle(v.author?.name || "") && !isBlockedChannelOrTitle(v.title || "")));
      const embeddableMatches = await checkEmbeddableWithFallback(candidateList.slice(0, 5), 5);
      const validVideo = embeddableMatches[0] || candidateList[0];
      
      if (validVideo) {
        videoId = validVideo.videoId || validVideo.id;
        duration = validVideo.timestamp || validVideo.duration?.text || "4:00";
        seconds = validVideo.seconds || validVideo.duration?.seconds || 240;
      }
    } catch(err) {
      // proceed to next query
    }
  }
  
  if (videoId && videoId.length === 11 && !videoId.includes('_')) {
    const matchData = {
      videoId,
      duration,
      seconds,
      title: title,
      artist: artist,
      trackName: title,
      coverArt: musicTrack.coverArt,
      channel: artist,
      updatedAt: Date.now()
    };
    setCache(spotifyMatchesMemoryCache, cacheKey, matchData, CACHE_DURATION_SEARCH);
    setDoc(cacheRef, matchData).catch(() => {});
    return matchData;
  }
  
  return null;
}
// --- END SPOTIFY & MUSIC METADATA INTEGRATION ---

app.get("/api/spotify-enrich", async (req, res) => {
  try {
    const title = req.query.title as string || "";
    const artist = req.query.artist as string || "";
    
    // Clean YouTube garbage from the title for better Spotify searching
    const cleanTitle = title
      .replace(/\[.*?\]/g, '')
      .replace(/\(.*?\)/g, '')
      .replace(/(?:\b|_)official(?:\b|_)/ig, '')
      .replace(/(?:\b|_)music video(?:\b|_)/ig, '')
      .replace(/(?:\b|_)audio(?:\b|_)/ig, '')
      .replace(/(?:\b|_)lyric video(?:\b|_)/ig, '')
      .replace(/(?:\b|_)lyrics(?:\b|_)/ig, '')
      .replace(/(?:\b|_)M\/?V(?:\b|_)/ig, '')
      .trim()
      .replace(/[-—|]+$/, '')
      .trim();

    const query = req.query.q as string || `${artist} ${cleanTitle}`.trim();
    
    if (!query) {
      return res.json({ trackName: title, artist: artist, coverArt: "" });
    }

    const spotifyDetails = await getSpotifyTrackDetails(query);
    if (spotifyDetails) {
      // Safety Check: Prevent Spotify from returning completely unrelated songs (e.g. "Down The Line - D.One")
      // when the user searched for something obscured by YouTube tags.
      const originalWords: string[] = `${title} ${artist}`.toLowerCase().match(/\w+/g) || [];
      const enrichedWords: string[] = `${spotifyDetails.trackName} ${spotifyDetails.artist}`.toLowerCase().match(/\w+/g) || [];
      
      const hasMatch = originalWords.some(w => enrichedWords.includes(w) && w.length > 2);
      
      // If at least one meaningful word matches, or if there were no meaningful words to begin with, accept it.
      if (hasMatch || originalWords.length === 0) {
        return res.json(spotifyDetails);
      } else {
        console.warn(`Spotify enrichment rejected: "${title}" -> "${spotifyDetails.trackName}" (No overlap)`);
      }
    }

    return res.json({ trackName: title, artist: artist, coverArt: "" });
  } catch (err) {
    res.status(500).json({ error: "Failed to enrich song" });
  }
});

// Spotify Playlist Importer & YouTube Matching API
app.post("/api/spotify/import", async (req, res) => {
  try {
    const { url, name, roomId } = req.body;
    if (!url) {
      return res.status(400).json({ error: "Playlist URL is required" });
    }
    if (!roomId) {
      return res.status(400).json({ error: "roomId is required" });
    }

    // Extract playlist ID
    const match = url.match(/(?:playlist|collab)[/:]([a-zA-Z0-9]{22})/);
    if (!match) {
      console.error("[Spotify Import] Invalid URL format:", url);
      return res.status(400).json({ error: "Invalid Spotify playlist URL" });
    }
    const playlistId = match[1];
    console.log("[Spotify Import] Importing playlist ID:", playlistId);

    let playlistName = name ? name.trim() : "";
    let description = "Imported from Spotify";
    let tracks: { id: string; trackName: string; artist: string; coverArt: string }[] = [];

    // Try fetching via official Spotify API
    const token = await getValidSpotifyToken();
    let fetchedSuccessfully = false;

    if (token) {
      try {
        console.log("[Spotify Import] Attempting official API fetch...");
        const spotRes = await fetch(`https://api.spotify.com/v1/playlists/${playlistId}`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (spotRes.ok) {
          const playlistData = await spotRes.json();
          console.log("[Spotify Import] Official API success:", playlistData.name);
          description = playlistData.description || description;

          // Process tracks
          const items = playlistData.tracks?.items || [];
          for (const item of items) {
            const t = item.track;
            if (t && t.name) {
              tracks.push({
                id: t.id || Math.random().toString(36).substring(7),
                trackName: t.name,
                artist: t.artists?.map((a: any) => a.name).join(', ') || 'Unknown Artist',
                coverArt: t.album?.images?.[0]?.url || ""
              });
            }
          }
          
          // Check for more tracks if needed
          let nextUrl = playlistData.tracks?.next;
          let pagesFetched = 1;
          while (nextUrl && pagesFetched < 2 && tracks.length < 150) {
            const nextRes = await fetch(nextUrl, {
              headers: { 'Authorization': `Bearer ${token}` }
            });
            if (nextRes.ok) {
              const nextData = await nextRes.json();
              const items = nextData.items || [];
              for (const item of items) {
                const t = item.track;
                if (t && t.name) {
                  tracks.push({
                    id: t.id || Math.random().toString(36).substring(7),
                    trackName: t.name,
                    artist: t.artists?.map((a: any) => a.name).join(', ') || 'Unknown Artist',
                    coverArt: t.album?.images?.[0]?.url || ""
                  });
                }
              }
              nextUrl = nextData.next;
              pagesFetched++;
            } else {
              break;
            }
          }

          fetchedSuccessfully = tracks.length > 0;
        }
      } catch (err) {
        console.error("Error in official Spotify API fetch:", err);
      }
    }

    // Fallback to scraping embed if official API failed/token unavailable
    if (!fetchedSuccessfully) {
      try {
        console.log("[Spotify Import] Official API failed, attempting embed scraping fallback...");
        const embedUrl = `https://open.spotify.com/embed/playlist/${playlistId}`;
        const embedRes = await fetch(embedUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36'
          }
        });
        if (embedRes.ok) {
          const html = await embedRes.text();
          console.log("[Spotify Import] Embed page fetched, parsing HTML...");
          let scriptContent = "";
          // Try multiple script IDs for JSON data
          const scriptIds = ["initial-state", "resource", "__NEXT_DATA__"];
          for (const id of scriptIds) {
            const regex = new RegExp(`<script\\s+id="${id}"\\s+type="[^"]*">([\\s\\S]*?)<\\/script>`);
            const scriptMatch = html.match(regex);
            if (scriptMatch) {
              scriptContent = scriptMatch[1];
              console.log(`[Spotify Import] Found '${id}' script`);
              break;
            }
          }

          if (!scriptContent) {
             // Generic pattern search for any application/json script
             const genericMatch = html.match(/<script\s+type="application\/json"[^>]*>([\s\S]*?)<\/script>/);
             if (genericMatch) {
                scriptContent = genericMatch[1];
                console.log("[Spotify Import] Found generic JSON script");
             }
          }

          if (scriptContent) {
            let decoded = scriptContent;
            if (decoded.includes('%')) {
              try {
                decoded = decodeURIComponent(decoded);
              } catch (e) {}
            }
            const parsed = JSON.parse(decoded);
            if (parsed) {
              // Handle both Next.js and old embed formats
              const playlist = parsed.props?.pageProps?.state?.data?.entity || parsed;
              console.log("[Spotify Import] Parsed playlist data from embed:", playlist.name || playlist.title);
              
              if (!playlistName) {
                playlistName = playlist.name || playlist.title || "Spotify Playlist";
              }
              description = playlist.description || description;
              
              let itemsRaw = playlist.tracks?.items || playlist.tracks || [];
              
              // If simple paths fail, try a more thorough search for an items array
              if (!Array.isArray(itemsRaw) || itemsRaw.length === 0) {
                const findItems = (val: any): any[] => {
                  if (!val || typeof val !== 'object') return [];
                  if (Array.isArray(val) && val.length > 0 && (val[0].track || val[0].name)) return val;
                  if (Array.isArray(val.items) && val.items.length > 0) return val.items;
                  for (const k in val) {
                    // Avoid circular references or very deep nesting
                    if (k === 'parent' || k === 'prev' || k === 'next') continue;
                    const res = findItems(val[k]);
                    if (res.length > 0) return res;
                  }
                  return [];
                };
                itemsRaw = findItems(playlist);
              }

              const items = Array.isArray(itemsRaw) ? itemsRaw : [];
              
              for (const item of items) {
                const t = item.track || item;
                if (t && t.name) {
                  tracks.push({
                    id: t.id || Math.random().toString(36).substring(7),
                    trackName: t.name,
                    artist: t.artists?.map((a: any) => a.name).join(', ') || 'Unknown Artist',
                    coverArt: t.album?.images?.[0]?.url || t.coverArt || ""
                  });
                }
              }
              fetchedSuccessfully = tracks.length > 0;
              console.log(`[Spotify Import] Embed scraping success: fetched ${tracks.length} tracks`);
            }
          } else {
            console.warn("[Spotify Import] Could not find JSON script in embed HTML");
          }
        } else {
          console.error("[Spotify Import] Embed fetch failed:", embedRes.status, embedRes.statusText);
        }
      } catch (err) {
        console.error("Error in fallback Spotify embed scraping:", err);
      }
    }

    if (!fetchedSuccessfully || tracks.length === 0) {
      return res.status(404).json({ error: "Failed to read public Spotify playlist. Please make sure it is public." });
    }

    if (!playlistName) {
      playlistName = "Imported Spotify Playlist";
    }

    // Match the Spotify tracks to YouTube in parallel batches
    const matchedSongs: any[] = [];
    const batchSize = 10;
    
    for (let i = 0; i < tracks.length; i += batchSize) {
      const batch = tracks.slice(i, i + batchSize);
      const batchPromises = batch.map(async (track) => {
        try {
          const ytMatch = await getYouTubeVideoIdForMusicTrack({
            id: track.id,
            trackName: track.trackName,
            artist: track.artist,
            coverArt: track.coverArt
          }, true); // karaokeOnly=true
          
          if (ytMatch && ytMatch.videoId) {
            return {
              id: track.id,
              videoId: ytMatch.videoId,
              title: `${track.trackName} - ${track.artist}`,
              thumbnail: track.coverArt || ytMatch.thumbnail || "",
              channel: ytMatch.channel || track.artist,
              duration: ytMatch.duration || "4:00",
              seconds: ytMatch.seconds || 240,
              artist: track.artist,
              trackName: track.trackName,
              coverArt: track.coverArt || ytMatch.thumbnail || ""
            };
          }
        } catch (e) {
          console.error("Error matching track to YouTube:", track.trackName, e);
        }
        return null;
      });

      const results = await Promise.all(batchPromises);
      for (const res of results) {
        if (res) matchedSongs.push(res);
      }
    }

    if (matchedSongs.length === 0) {
      return res.status(400).json({ error: "Could not find any YouTube matches for this playlist's songs." });
    }

    // Save the playlist to our Firestore database!
    const pId = "sp_" + Math.random().toString(36).substring(2, 10);
    const playlistRef = doc(db, `rooms/${roomId}/playlists`, pId);
    
    await setDoc(playlistRef, {
      id: pId,
      name: playlistName,
      description: description,
      songs: matchedSongs,
      createdAt: Date.now()
    });

    res.json({ 
      success: true, 
      playlistId: pId, 
      name: playlistName, 
      songCount: matchedSongs.length 
    });

  } catch (err: any) {
    console.error("Spotify playlist import system error:", err);
    res.status(500).json({ error: err.message || "Failed to import playlist" });
  }
});

// Complete purge and database song re-matching
async function purgeAllOldCachesAndRefreshRooms() {
  try {
    console.log("[Database Refresh] Starting complete cache purge and database song re-matching...");
    
    // 1. Clear in-memory caches
    searchCache.clear();
    apiRecommendationsCache.clear();
    geminiRecCache.clear();

    // 2. Wipe Firestore cache collections
    let deletedCount = 0;
    const collectionsToClean = [
      'spotifyMatches',
      'searchQueryCache',
      'spotifyEnrichCache',
      'spotifySuggestionsCache',
      'spotifyTopTracksCache',
      'aiRecommendationsCache'
    ];

    for (const colName of collectionsToClean) {
      try {
        const snap = await getDocs(collection(db, colName));
        for (const dSnap of snap.docs) {
          await deleteDoc(doc(db, colName, dSnap.id)).catch(() => {});
          deletedCount++;
        }
        console.log(`[Database Refresh] Cleaned Firestore collection '${colName}' (${snap.docs.length} docs deleted)`);
      } catch (e) {
        console.error(`[Database Refresh] Error cleaning '${colName}':`, e);
      }
    }

    // 3. Refresh active room queues in Firestore
    try {
      const roomsSnap = await getDocs(collection(db, 'rooms'));
      for (const roomDoc of roomsSnap.docs) {
        const roomId = roomDoc.id;
        const queueSnap = await getDocs(collection(db, `rooms/${roomId}/queue`));
        for (const qDoc of queueSnap.docs) {
          const item = qDoc.data();
          if (item.isPlaceholder) continue;

          const videoId = item.videoId || '';
          const title = item.title || item.trackName || '';
          const artist = item.artist || '';

          const isInvalidId = !videoId || videoId.length !== 11 || videoId.includes('_') || videoId.startsWith('sp_') || videoId.startsWith('it_') || videoId.startsWith('dz_') || videoId.startsWith('resolve_');
          const isStaleTonight = title.toLowerCase().includes('tonight') && (title.toLowerCase().includes('fm static') || artist.toLowerCase().includes('fm static'));

          if (isInvalidId || isStaleTonight) {
            const cleanTrackName = item.trackName || (title.includes(' - ') ? title.split(' - ')[0].trim() : title);
            const cleanArtist = item.artist || (title.includes(' - ') ? title.split(' - ')[1].trim() : 'Unknown Artist');

            const match = await getYouTubeVideoIdForMusicTrack({
              id: item.id || `${cleanArtist}_${cleanTrackName}`,
              trackName: cleanTrackName,
              artist: cleanArtist,
              coverArt: item.coverArt || item.thumbnail || ''
            }, true);

            if (match && match.videoId && match.videoId.length === 11 && !match.videoId.includes('_')) {
              await updateDoc(doc(db, `rooms/${roomId}/queue`, qDoc.id), {
                videoId: match.videoId,
                duration: match.duration || item.duration || '4:00',
                seconds: match.seconds || item.seconds || 240,
                title: `${cleanTrackName} - ${cleanArtist}`,
                artist: cleanArtist,
                trackName: cleanTrackName
              }).catch(() => {});
            }
          }
        }
      }
      console.log(`[Database Refresh] Database refresh complete! Purged ${deletedCount} cache docs.`);
    } catch (err) {
      console.error("[Database Refresh] Error refreshing active rooms:", err);
    }
    return deletedCount;
  } catch (err) {
    console.error("Error in purgeAllOldCachesAndRefreshRooms:", err);
    return 0;
  }
}

// Manual-only purge via POST /api/clear-song-cache (never wipe caches on startup)

app.post("/api/clear-song-cache", async (req, res) => {
  try {
    const deletedCount = await purgeAllOldCachesAndRefreshRooms();
    res.json({ success: true, deletedCount, message: "Successfully purged all caches and refreshed songs in Firestore database." });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to clear cache" });
  }
});

app.post("/api/nuke-all-songs", async (req, res) => {
  try {
    let deleted = 0;
    
    // Clear global ratings
    const globalRatingsSnap = await getDocs(collection(db, "global_ratings"));
    for (const d of globalRatingsSnap.docs) {
      await deleteDoc(doc(db, "global_ratings", d.id));
      deleted++;
    }
    
    const roomsSnap = await getDocs(collection(db, "rooms"));
    for (const roomDoc of roomsSnap.docs) {
      const roomId = roomDoc.id;
      
      const queueSnap = await getDocs(collection(db, `rooms/${roomId}/queue`));
      for (const q of queueSnap.docs) {
        await deleteDoc(doc(db, `rooms/${roomId}/queue`, q.id));
        deleted++;
      }
      
      const playlistsSnap = await getDocs(collection(db, `rooms/${roomId}/playlists`));
      for (const p of playlistsSnap.docs) {
        await updateDoc(doc(db, `rooms/${roomId}/playlists`, p.id), { songs: [] });
      }
    }
    
    const caches = ["spotifyMatches", "searchQueryCache", "spotifyEnrichCache", "spotifySuggestionsCache", "spotifyTopTracksCache", "aiRecommendationsCache"];
    for (const c of caches) {
      const snap = await getDocs(collection(db, c));
      for (const d of snap.docs) {
        await deleteDoc(doc(db, c, d.id));
        deleted++;
      }
    }
    
    res.json({ success: true, deletedCount: deleted, message: "Successfully nuked all songs and caches in Firestore database." });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to nuke database" });
  }
});

const SEARCH_NOISE_TOKENS = new Set([
  "karaoke", "version", "lyrics", "lyric", "audio", "official", "video",
  "instrumental", "sing", "along", "with", "hd", "hq", "song", "songs"
]);

function extractSearchQueryTokens(rawQuery: string): string[] {
  return (rawQuery || "")
    .toLowerCase()
    .replace(/-\s*["']?sing\s*king["']?/gi, " ")
    .replace(/-\s*karafun/gi, " ")
    .split(/[^a-z0-9]+/)
    .filter((tok) => (tok.length >= 2 && !SEARCH_NOISE_TOKENS.has(tok)) || /^\d+$/.test(tok));
}

function rankAndFilterYouTubeResults(videos: any[], rawQuery: string, isKaraoke: boolean): any[] {
  if (!Array.isArray(videos) || videos.length === 0) return [];
  const queryTokens = extractSearchQueryTokens(rawQuery);
  const meaningfulTokens = queryTokens.filter((t) => t.length >= 3 || /^\d+$/.test(t));
  const cleanedPhrase = queryTokens.join(" ");
  const rawLower = (rawQuery || "").toLowerCase();

  const junkPatterns = [
    "corta", "short version", "snippet", "teaser", "ringtone",
    "sped up", "slowed", "nightcore", "earrape", "parody", "1 hour", "1hr"
  ];

  const scored = videos
    .map((v: any) => {
      const titleLower = (v.title || "").toLowerCase();
      const channelLower = (v.author?.name || v.channel || "").toLowerCase();
      const hay = `${titleLower} ${channelLower}`.replace(/[^a-z0-9\s]+/g, " ");
      const hayWords = new Set(hay.split(/\s+/).filter(Boolean));

      let matchedCount = 0;
      for (const tok of queryTokens) {
        if (hayWords.has(tok) || (tok.length >= 3 && hay.includes(tok))) {
          matchedCount++;
        }
      }

      let meaningfulMatched = 0;
      for (const tok of meaningfulTokens) {
        if (hayWords.has(tok) || hay.includes(tok)) {
          meaningfulMatched++;
        }
      }

      // If user typed real search words (>=3 chars) and zero matched at all, reject unrelated YouTube recommendations
      if (meaningfulTokens.length > 0 && meaningfulMatched === 0) {
        return null;
      }

      const ratio = queryTokens.length > 0 ? matchedCount / queryTokens.length : 1;
      let score = ratio * 100;

      if (cleanedPhrase.length >= 3 && hay.replace(/\s+/g, " ").includes(cleanedPhrase)) {
        score += 45;
      }

      // Penalize incomplete/novelty clips unless user asked for them
      if (junkPatterns.some((p) => titleLower.includes(p) && !rawLower.includes(p))) {
        score -= 75;
      }

      if (isKaraoke) {
        if (isKnownEmbeddableChannel(channelLower)) score += 25;
        if (titleLower.includes("karaoke")) score += 10;
        if (v.seconds && v.seconds >= 110 && v.seconds <= 460) score += 15;
      } else {
        if (channelLower.includes("- topic") || titleLower.includes("official audio")) score += 20;
      }

      return { v, score };
    })
    .filter((x): x is { v: any; score: number } => x !== null)
    .sort((a, b) => b.score - a.score);

  return scored.map((s) => s.v);
}

app.get("/api/search", async (req, res) => {
  try {
    const query = (req.query.q as string || "").trim();
    const userId = req.query.userId as string;
    const karaokeOnly = req.query.karaokeOnly !== "false";

    if (!query) {
      return res.status(400).json({ error: "Query is required" });
    }

    if (userId) {
      const now = Date.now();
      const userLimit = rateLimitMap.get(userId);
      if (userLimit && userLimit.resetAt > now) {
        if (userLimit.count >= 60) {
          return res.status(429).json({ error: "Too many requests" });
        }
        userLimit.count += 1;
      } else {
        rateLimitMap.set(userId, { count: 1, resetAt: now + 5 * 60 * 1000 });
      }
    }

    // Check search Cache (Memory FIRST for instant 1ms response, then versioned Firestore)
    const cacheKey = `v2_${query.toLowerCase()}_${karaokeOnly}`;
    const cachedSearch = searchCache.get(cacheKey);
    if (cachedSearch && cachedSearch.expiry > Date.now() && cachedSearch.data.length > 0) {
      if (!karaokeOnly || !cachedSearch.data.some((r: any) => r.videoId && r.videoId.startsWith('resolve_'))) {
        return res.json({ results: cachedSearch.data });
      }
    }

    const sanitizeSearchKey = `v2_` + query.toLowerCase().replace(/[^a-z0-9_]/g, '_') + `_${karaokeOnly}`;
    const searchCacheRef = doc(db, 'searchQueryCache', sanitizeSearchKey);
    try {
      const cacheSnap = await withTimeout(getDoc(searchCacheRef), 1800, "search cache timeout");
      if (cacheSnap.exists()) {
        const cachedData = cacheSnap.data();
        const isFresh = cachedData?.v === 2 && cachedData?.updatedAt && (Date.now() - cachedData.updatedAt < 24 * 60 * 60 * 1000);
        if (isFresh && Array.isArray(cachedData.results) && cachedData.results.length > 0) {
          if (!karaokeOnly || !cachedData.results.some((r: any) => r.videoId && r.videoId.startsWith('resolve_'))) {
            setCache(searchCache, cacheKey, cachedData.results, CACHE_DURATION_SEARCH);
            return res.json({ results: cachedData.results });
          }
        }
      }
    } catch(e) {}

    let videos: any[] = [];

    if (karaokeOnly) {
      const cleanQuery = query
        .replace(/-\s*["']?sing\s*king["']?/gi, '')
        .replace(/-\s*["']?karafun["']?/gi, '')
        .trim();
      const baseKaraokeQuery = cleanQuery.toLowerCase().includes("karaoke")
        ? cleanQuery
        : `${cleanQuery} karaoke`;

      let initialVideos: any[] = [];
      try {
        const r = await withTimeout<any>(yts(baseKaraokeQuery), 4500, "yt-search timeout");
        initialVideos = r?.videos || [];
      } catch (err) {
        try {
          const r2 = await withTimeout<any>(yts(`${cleanQuery} karaoke`), 3500, "yt-search fallback timeout");
          initialVideos = r2?.videos || [];
        } catch (err2) {}
      }

      let filteredVideos = initialVideos.filter(isKaraokeVideo);
      if (filteredVideos.length === 0) {
        // Retry once with instrumental/lyrics before relaxing filter
        try {
          const rAlt = await withTimeout<any>(yts(`${cleanQuery} karaoke instrumental`), 3500, "yt-search alt timeout");
          const altVideos = rAlt?.videos || [];
          filteredVideos = altVideos.filter(isKaraokeVideo);
        } catch {}
      }

      const rankedVideos = rankAndFilterYouTubeResults(filteredVideos, cleanQuery, true);

      const candidateVideos = rankedVideos.map((v: any) => {
        const channelName = v.author?.name || "Karaoke";
        const thumb = v.thumbnail || v.image || `https://i.ytimg.com/vi/${v.videoId || v.id}/hqdefault.jpg`;
        return {
          videoId: v.videoId || v.id,
          title: v.title,
          thumbnail: thumb,
          channel: channelName,
          author: { name: channelName },
          duration: v.timestamp || v.duration?.text || "4:00",
          timestamp: v.timestamp || v.duration?.text || "4:00",
          seconds: v.seconds || v.duration?.seconds || 240,
          coverArt: thumb
        };
      });

      const verifiedVideos = await checkEmbeddableWithFallback(candidateVideos, 18);
      videos = verifiedVideos.slice(0, 20);

      if (videos.length === 0) {
        videos = findKaraokeFallbackMatches(cleanQuery);
      }
    } else {
      const cleanMusicQuery = query
        .replace(/\b(official\s+audio|official\s+video|lyrics?|audio)\b/gi, "")
        .replace(/\s+/g, " ")
        .trim() || query;

      const musicTracks = await fetchMusicTracks(cleanMusicQuery);
      if (musicTracks.length > 0) {
        const topTracks = musicTracks.slice(0, 15);
        videos = topTracks.map((track) => ({
          videoId: "resolve_" + track.id,
          title: `${track.trackName} - ${track.artist}`,
          thumbnail: track.coverArt,
          channel: track.artist,
          duration: "4:00",
          seconds: 240,
          artist: track.artist,
          trackName: track.trackName,
          coverArt: track.coverArt
        }));
      }
      
      if (videos.length === 0) {
        try {
          const r = await withTimeout<any>(yts(cleanMusicQuery), 4500, "yt-search timeout");
          const initialVideos = (r?.videos || []).filter((v: any) => {
            const t = (v.title || "").toLowerCase();
            const a = (v.author?.name || "").toLowerCase();
            if (isBlockedChannelOrTitle(a) || isBlockedChannelOrTitle(t)) return false;
            if (v.type && v.type !== "video") return false;
            if (v.seconds && (v.seconds < 45 || v.seconds > 660)) return false;
            return true;
          });
          const filteredInitialVideos = rankAndFilterYouTubeResults(initialVideos, cleanMusicQuery, false);

          videos = filteredInitialVideos.slice(0, 15).map((v: any) => {
            const channelName = v.author?.name || "Music";
            const thumb = v.thumbnail || v.image || `https://i.ytimg.com/vi/${v.videoId || v.id}/hqdefault.jpg`;
            return {
              videoId: v.videoId || v.id,
              title: v.title,
              thumbnail: thumb,
              channel: channelName,
              duration: v.timestamp || v.duration?.text || "4:00",
              seconds: v.seconds || v.duration?.seconds || 240,
              coverArt: thumb
            };
          });
        } catch(e) {}
      }
    }
    
    // Save non-empty results to Cache (Memory + non-blocking versioned Firestore)
    if (videos.length > 0) {
      setCache(searchCache, cacheKey, videos, CACHE_DURATION_SEARCH);
      setDoc(searchCacheRef, { v: 2, results: videos, updatedAt: Date.now() }).catch(() => {});
    }

    res.json({ results: videos });
  } catch (error) {
    console.error("YouTube search error:", error);
    res.status(500).json({ error: "Failed to search YouTube" });
  }
});

// Fast in-memory cache for typeahead suggestions
const suggestionsMemoryCache = new Map<string, { data: any[], expiry: number }>();

// Fast typeahead suggestions endpoint
app.get("/api/suggestions", async (req, res) => {
  try {
    const query = (req.query.q as string || "").trim();
    const isKaraoke = req.query.karaoke !== 'false';

    if (!query || query.length < 2) {
      return res.json({ suggestions: [] });
    }

    const sanitizeKey = `v2_` + query.toLowerCase().replace(/[^a-z0-9_]/g, '_') + `_${isKaraoke}`;

    // 0. Check in-memory suggestion cache for instant typeahead
    const memCached = suggestionsMemoryCache.get(sanitizeKey);
    if (memCached && memCached.expiry > Date.now() && memCached.data.length > 0) {
      return res.json({ suggestions: memCached.data });
    }

    const suggestCacheRef = doc(db, 'spotifySuggestionsCache', sanitizeKey);

    // 1. Check Firestore suggestion cache (with snappy timeout & v2 check)
    try {
      const cacheSnap = await withTimeout(getDoc(suggestCacheRef), 1500, "suggestions cache timeout");
      if (cacheSnap.exists()) {
        const data = cacheSnap.data();
        const isFresh = data?.v === 2 && data?.updatedAt && (Date.now() - data.updatedAt < 24 * 60 * 60 * 1000);
        if (isFresh && Array.isArray(data.suggestions) && data.suggestions.length > 0) {
          if (!isKaraoke || !data.suggestions.some((s: any) => s.videoId && s.videoId.startsWith('resolve_'))) {
            suggestionsMemoryCache.set(sanitizeKey, { data: data.suggestions, expiry: Date.now() + 15 * 60 * 1000 });
            return res.json({ suggestions: data.suggestions });
          }
        }
      }
    } catch(e) {}

    if (isKaraoke) {
      const cleanQuery = query
        .replace(/-\s*["']?sing\s*king["']?/gi, '')
        .replace(/-\s*["']?karafun["']?/gi, '')
        .trim();
      const ytQuery = cleanQuery.toLowerCase().includes("karaoke")
        ? cleanQuery
        : `${cleanQuery} karaoke`;

      let initialVideos: any[] = [];
      try {
        const r = await withTimeout<any>(yts(ytQuery), 3500, "yt-search timeout");
        initialVideos = r?.videos || [];
      } catch (e) {
        try {
          const r2 = await withTimeout<any>(yts(`${cleanQuery} karaoke`), 3000, "yt-search fallback timeout");
          initialVideos = r2?.videos || [];
        } catch (e2) {}
      }

      const filtered = rankAndFilterYouTubeResults(initialVideos.filter(isKaraokeVideo), cleanQuery, true);

      let suggestions = filtered.slice(0, 10).map((v: any) => {
        const channelName = v.author?.name || "Karaoke";
        const thumb = v.thumbnail || v.image || `https://i.ytimg.com/vi/${v.videoId || v.id}/hqdefault.jpg`;
        return {
          videoId: v.videoId || v.id,
          title: v.title,
          thumbnail: thumb,
          channel: channelName,
          duration: v.timestamp || v.duration?.text || "4:00",
          seconds: v.seconds || v.duration?.seconds || 240,
          coverArt: thumb
        };
      });

      if (suggestions.length === 0) {
        suggestions = findKaraokeFallbackMatches(cleanQuery).slice(0, 8);
      }

      if (suggestions.length > 0) {
        suggestionsMemoryCache.set(sanitizeKey, { data: suggestions, expiry: Date.now() + 15 * 60 * 1000 });
        setDoc(suggestCacheRef, { v: 2, suggestions, updatedAt: Date.now() }).catch(() => {});
      }

      return res.json({ suggestions });
    }

    // 2. Fetch music tracks (Spotify / iTunes / Deezer) - fast typeahead without launching background yts storm
    const cleanMusicQuery = query
      .replace(/\b(official\s+audio|official\s+video|lyrics?|audio)\b/gi, "")
      .replace(/\s+/g, " ")
      .trim() || query;
    const tracks = await fetchMusicTracks(cleanMusicQuery);
    if (tracks.length === 0) {
      try {
        const r = await withTimeout<any>(yts(cleanMusicQuery), 3500, "yt-search timeout");
        const initialVideos = (r?.videos || []).filter((v: any) => {
          const t = (v.title || "").toLowerCase();
          const a = (v.author?.name || "").toLowerCase();
          if (isBlockedChannelOrTitle(a) || isBlockedChannelOrTitle(t)) return false;
          if (v.type && v.type !== "video") return false;
          if (v.seconds && (v.seconds < 45 || v.seconds > 660)) return false;
          return true;
        });
        const filtered = rankAndFilterYouTubeResults(initialVideos, cleanMusicQuery, false);
        const ytSuggestions = filtered.slice(0, 8).map((v: any) => {
          const channelName = v.author?.name || "Music";
          const thumb = v.thumbnail || v.image || `https://i.ytimg.com/vi/${v.videoId || v.id}/hqdefault.jpg`;
          return {
            videoId: v.videoId || v.id,
            title: v.title,
            thumbnail: thumb,
            coverArt: thumb,
            channel: channelName,
            duration: v.timestamp || v.duration?.text || "4:00",
            seconds: v.seconds || v.duration?.seconds || 240
          };
        });
        if (ytSuggestions.length > 0) {
          suggestionsMemoryCache.set(sanitizeKey, { data: ytSuggestions, expiry: Date.now() + 15 * 60 * 1000 });
        }
        return res.json({ suggestions: ytSuggestions });
      } catch (e) {
        return res.json({ suggestions: [] });
      }
    }

    const topTracks = tracks.slice(0, 8);

    // Check in-memory cached videoId matches first so typeahead stays sub-300ms
    const suggestions = topTracks.map((t) => {
      const sanitizeId = t.id.replace(/[^a-zA-Z0-9_]/g, '');
      const memMatch = spotifyMatchesMemoryCache.get(sanitizeId);
      const matchData = memMatch && memMatch.expiry > Date.now() ? memMatch.data : null;

      return {
        videoId: matchData?.videoId || ("resolve_" + t.id),
        title: `${t.trackName} - ${t.artist}`,
        trackName: t.trackName,
        artist: t.artist,
        thumbnail: t.coverArt,
        coverArt: t.coverArt,
        channel: t.artist,
        duration: matchData?.duration || "4:00",
        seconds: matchData?.seconds || 240
      };
    });

    if (suggestions.length > 0) {
      suggestionsMemoryCache.set(sanitizeKey, { data: suggestions, expiry: Date.now() + 15 * 60 * 1000 });
      setDoc(suggestCacheRef, { v: 2, suggestions, updatedAt: Date.now() }).catch(() => {});
    }

    return res.json({ suggestions });
  } catch (err) {
    console.error("Suggestions error:", err);
    res.json({ suggestions: [] });
  }
});

// Endpoint to resolve YouTube Video ID on demand
app.get("/api/resolve-youtube", async (req, res) => {
  try {
    const trackName = (req.query.trackName as string || "").trim();
    const artist = (req.query.artist as string || "").trim();
    const isKaraoke = req.query.karaoke !== 'false';

    if (!trackName) {
      return res.status(400).json({ error: "Track name required" });
    }

    const dummyTrack = {
      id: `${artist}_${trackName}`.toLowerCase().replace(/[^a-z0-9_]/g, '_'),
      trackName,
      artist: artist || "Unknown Artist",
      coverArt: ""
    };

    const match = await getYouTubeVideoIdForMusicTrack(dummyTrack, isKaraoke);
    if (match && match.videoId && match.videoId.length === 11 && !match.videoId.includes('_')) {
      return res.json({ videoId: match.videoId, duration: match.duration, seconds: match.seconds });
    }

    // Direct YouTube search fallback if mapping failed (still respecting blocked channels & mode rules)
    const searchQuery = `${artist} - ${trackName} ${isKaraoke ? 'karaoke' : ''}`.trim();
    let r: any;
    try {
      r = await withTimeout<any>(yts(searchQuery), 4500, "yt-search timeout");
    } catch (e) {
      try {
        r = await withTimeout<any>(yts(`${trackName} ${isKaraoke ? 'karaoke' : ''}`.trim()), 4000, "yt-search final fallback timeout");
      } catch (err2) {
        r = { videos: [] };
      }
    }
    const rawVideos = r?.videos || [];
    const safePool = rawVideos.filter((v: any) => {
      const t = (v.title || "").toLowerCase();
      const a = (v.author?.name || "").toLowerCase();
      if (isBlockedChannelOrTitle(a) || isBlockedChannelOrTitle(t)) return false;
      if (v.seconds && (v.seconds < 45 || v.seconds > 660)) return false;
      return true;
    });
    const embeddable = await checkEmbeddableWithFallback(safePool.slice(0, 5), 5);
    const picked = embeddable[0] || safePool[0];
    if (picked) {
      const resVideoId = picked.videoId || picked.id;
      const resDuration = picked.timestamp || picked.duration?.text || "4:00";
      const resSeconds = picked.seconds || picked.duration?.seconds || 240;

      // Save to spotifyMatches (Memory + non-blocking Firestore)
      const cleanArtist = (artist || "Unknown Artist").toLowerCase().replace(/[^a-z0-9]/g, '');
      const cleanTrack = trackName.toLowerCase().replace(/[^a-z0-9]/g, '');
      const keyBase = `${cleanArtist}_${cleanTrack}`;
      if (keyBase.length >= 3) {
        const cacheKey = `${keyBase}${isKaraoke ? '_karaoke' : ''}`;
        const matchData = {
          videoId: resVideoId,
          duration: resDuration,
          seconds: resSeconds,
          title: trackName,
          artist: artist || "Unknown Artist",
          trackName,
          coverArt: "",
          channel: artist || "Unknown Artist",
          updatedAt: Date.now()
        };
        setCache(spotifyMatchesMemoryCache, cacheKey, matchData, CACHE_DURATION_SEARCH);
        setDoc(doc(db, 'spotifyMatches', cacheKey), matchData).catch(() => {});
      }

      return res.json({
        videoId: resVideoId,
        duration: resDuration,
        seconds: resSeconds
      });
    }

    return res.status(404).json({ error: "Could not resolve YouTube video ID" });
  } catch (err) {
    console.error("Resolve YouTube error:", err);
    res.status(500).json({ error: "Failed to resolve video" });
  }
});

// A robust set of genre-specific evergreen fallbacks to guarantee exact 25 results and proper categorization
interface FallbackSong {
  videoId: string;
  title: string;
  thumbnail: string;
  channel: string;
  duration: string;
  seconds: number;
}

const GENRE_FALLBACKS: Record<string, FallbackSong[]> = {
  pop: [
    { videoId: "hPp_SbVp8Os", title: "Bad Guy - Billie Eilish (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/hPp_SbVp8Os/mqdefault.jpg", channel: "anz works", duration: "3:32", seconds: 212 },
    { videoId: "DIC1AzEgnnw", title: "Just The Way You Are - Bruno Mars (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/DIC1AzEgnnw/mqdefault.jpg", channel: "Musisi Karaoke", duration: "3:54", seconds: 234 },
    { videoId: "Tiaby1lXiVU", title: "Dancing Queen - ABBA (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/Tiaby1lXiVU/mqdefault.jpg", channel: "Musisi Karaoke", duration: "4:14", seconds: 254 },
    { videoId: "xor3sfFCdIk", title: "Love Story - Taylor Swift (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/xor3sfFCdIk/mqdefault.jpg", channel: "EdKara", duration: "3:55", seconds: 235 },
    { videoId: "2HGEFy7aXwc", title: "Billie Jean - Michael Jackson (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/2HGEFy7aXwc/mqdefault.jpg", channel: "Karaoke Original", duration: "6:27", seconds: 387 },
    { videoId: "5QBn1B-6cPc", title: "Perfect - Ed Sheeran (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/5QBn1B-6cPc/mqdefault.jpg", channel: "Musisi Karaoke", duration: "4:38", seconds: 278 },
    { videoId: "B3O1OlTWXSA", title: "Rolling in The Deep - Adele (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/B3O1OlTWXSA/mqdefault.jpg", channel: "Musisi Karaoke", duration: "4:22", seconds: 262 },
    { videoId: "w-bGMo4q-aA", title: "Stayin' Alive - Bee Gees (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/w-bGMo4q-aA/mqdefault.jpg", channel: "Atomic Karaoke", duration: "3:50", seconds: 230 },
    { videoId: "8Bd6qbR-3BY", title: "All Of Me - John Legend (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/8Bd6qbR-3BY/mqdefault.jpg", channel: "Musisi Karaoke", duration: "5:01", seconds: 301 },
    { videoId: "NgsfuwjPlCY", title: "Careless Whisper - George Michael (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/NgsfuwjPlCY/mqdefault.jpg", channel: "Musisi Karaoke", duration: "4:55", seconds: 295 },
    { videoId: "Kq8zlXS2bUg", title: "Talking To The Moon - Bruno Mars (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/Kq8zlXS2bUg/mqdefault.jpg", channel: "Musisi Karaoke", duration: "3:49", seconds: 229 },
    { videoId: "1x1d8WqHU_s", title: "Yellow - Coldplay (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/1x1d8WqHU_s/mqdefault.jpg", channel: "Agaw Music Karaoke", duration: "4:33", seconds: 273 }
  ],
  rock: [
    { videoId: "TBxAAOOJzL8", title: "Sweet Child O' Mine - Guns N' Roses (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/TBxAAOOJzL8/mqdefault.jpg", channel: "Musisi Karaoke", duration: "6:07", seconds: 367 },
    { videoId: "96d9nUfSvkk", title: "Bohemian Rhapsody - Queen (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/96d9nUfSvkk/mqdefault.jpg", channel: "Musisi Karaoke", duration: "6:11", seconds: 371 },
    { videoId: "I4RwbQ9zUEU", title: "Wonderwall - Oasis (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/I4RwbQ9zUEU/mqdefault.jpg", channel: "CC Karaoke", duration: "4:21", seconds: 261 },
    { videoId: "oVAyWQHzHJI", title: "Livin' on a Prayer - Bon Jovi (Karaoke)", thumbnail: "https://i.ytimg.com/vi/oVAyWQHzHJI/mqdefault.jpg", channel: "Mihai Doboga", duration: "4:26", seconds: 266 },
    { videoId: "k7aQR_2UHL0", title: "Hotel California - Eagles (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/k7aQR_2UHL0/mqdefault.jpg", channel: "Miditech Karaoke", duration: "6:26", seconds: 386 },
    { videoId: "R9tH0cwgYNA", title: "Creep - Radiohead (Piano Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/R9tH0cwgYNA/mqdefault.jpg", channel: "KaraoKeysPH", duration: "5:13", seconds: 313 },
    { videoId: "Zn3hp1BSFV8", title: "Africa - Toto (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/Zn3hp1BSFV8/mqdefault.jpg", channel: "Chris Jackson Music", duration: "5:24", seconds: 324 }
  ],
  rnb: [
    { videoId: "8Bd6qbR-3BY", title: "All Of Me - John Legend (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/8Bd6qbR-3BY/mqdefault.jpg", channel: "Musisi Karaoke", duration: "5:01", seconds: 301 },
    { videoId: "NgsfuwjPlCY", title: "Careless Whisper - George Michael (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/NgsfuwjPlCY/mqdefault.jpg", channel: "Musisi Karaoke", duration: "4:55", seconds: 295 },
    { videoId: "B3O1OlTWXSA", title: "Rolling in The Deep - Adele (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/B3O1OlTWXSA/mqdefault.jpg", channel: "Musisi Karaoke", duration: "4:22", seconds: 262 },
    { videoId: "2HGEFy7aXwc", title: "Billie Jean - Michael Jackson (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/2HGEFy7aXwc/mqdefault.jpg", channel: "Karaoke Original", duration: "6:27", seconds: 387 }
  ],
  party: [
    { videoId: "w-bGMo4q-aA", title: "Stayin' Alive - Bee Gees (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/w-bGMo4q-aA/mqdefault.jpg", channel: "Atomic Karaoke", duration: "3:50", seconds: 230 },
    { videoId: "Tiaby1lXiVU", title: "Dancing Queen - ABBA (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/Tiaby1lXiVU/mqdefault.jpg", channel: "Musisi Karaoke", duration: "4:14", seconds: 254 },
    { videoId: "2HGEFy7aXwc", title: "Billie Jean - Michael Jackson (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/2HGEFy7aXwc/mqdefault.jpg", channel: "Karaoke Original", duration: "6:27", seconds: 387 },
    { videoId: "oVAyWQHzHJI", title: "Livin' on a Prayer - Bon Jovi (Karaoke)", thumbnail: "https://i.ytimg.com/vi/oVAyWQHzHJI/mqdefault.jpg", channel: "Mihai Doboga", duration: "4:26", seconds: 266 }
  ],
  disney: [
    { videoId: "CSmaRJ5O9nQ", title: "Let It Go - Frozen (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/CSmaRJ5O9nQ/mqdefault.jpg", channel: "Musisi Karaoke", duration: "4:08", seconds: 248 },
    { videoId: "IiGFdMANJkM", title: "Defying Gravity - Wicked (Karaoke)", thumbnail: "https://i.ytimg.com/vi/IiGFdMANJkM/hq720.jpg", channel: "Meerapup M", duration: "4:04", seconds: 244 }
  ],
  broadway: [
    { videoId: "CSmaRJ5O9nQ", title: "Let It Go - Frozen (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/CSmaRJ5O9nQ/mqdefault.jpg", channel: "Musisi Karaoke", duration: "4:08", seconds: 248 },
    { videoId: "IiGFdMANJkM", title: "Defying Gravity - Wicked (Karaoke)", thumbnail: "https://i.ytimg.com/vi/IiGFdMANJkM/hq720.jpg", channel: "Meerapup M", duration: "4:04", seconds: 244 },
    { videoId: "ZGgQ6YUqquk", title: "Defying Gravity - Wicked (CurtainUp Karaoke)", thumbnail: "https://i.ytimg.com/vi/ZGgQ6YUqquk/hq720.jpg", channel: "CurtainUp Karaoke", duration: "6:38", seconds: 398 }
  ],
  country: [
    { videoId: "oFnhLll9Phc", title: "Take Me Home, Country Roads - John Denver (Karaoke)", thumbnail: "https://i.ytimg.com/vi/oFnhLll9Phc/hq720.jpg", channel: "RLucra Music", duration: "3:08", seconds: 188 },
    { videoId: "AScdyDHCdSE", title: "Tennessee Whiskey - Chris Stapleton (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/AScdyDHCdSE/hq720.jpg", channel: "Zoom Karaoke Official", duration: "4:57", seconds: 297 },
    { videoId: "UcWEfvu6F_s", title: "Sweet Caroline - Neil Diamond (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/UcWEfvu6F_s/mqdefault.jpg", channel: "Atomic Karaoke", duration: "3:45", seconds: 225 }
  ],
  hiphop: [
    { videoId: "F-p2BQ4H1nA", title: "Lose Yourself - Eminem (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/F-p2BQ4H1nA/hq720.jpg", channel: "Musisi Karaoke", duration: "5:29", seconds: 329 },
    { videoId: "Sd7sMCA9H3Y", title: "Lose Yourself - Eminem (Karaoke)", thumbnail: "https://i.ytimg.com/vi/Sd7sMCA9H3Y/hq720.jpg", channel: "Captain Awesome Karaoke", duration: "5:04", seconds: 304 }
  ],
  rap: [
    { videoId: "F-p2BQ4H1nA", title: "Lose Yourself - Eminem (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/F-p2BQ4H1nA/hq720.jpg", channel: "Musisi Karaoke", duration: "5:29", seconds: 329 },
    { videoId: "Sd7sMCA9H3Y", title: "Lose Yourself - Eminem (Karaoke)", thumbnail: "https://i.ytimg.com/vi/Sd7sMCA9H3Y/hq720.jpg", channel: "Captain Awesome Karaoke", duration: "5:04", seconds: 304 }
  ],
  retro: [
    { videoId: "Tiaby1lXiVU", title: "Dancing Queen - ABBA (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/Tiaby1lXiVU/mqdefault.jpg", channel: "Musisi Karaoke", duration: "4:14", seconds: 254 },
    { videoId: "w-bGMo4q-aA", title: "Stayin' Alive - Bee Gees (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/w-bGMo4q-aA/mqdefault.jpg", channel: "Atomic Karaoke", duration: "3:50", seconds: 230 },
    { videoId: "k7aQR_2UHL0", title: "Hotel California - Eagles (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/k7aQR_2UHL0/mqdefault.jpg", channel: "Miditech Karaoke", duration: "6:26", seconds: 386 },
    { videoId: "c7qAHxBt-z4", title: "My Way - Frank Sinatra (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/c7qAHxBt-z4/mqdefault.jpg", channel: "Atomic Karaoke", duration: "4:47", seconds: 287 },
    { videoId: "RSP_Ld0drEs", title: "Yesterday - The Beatles (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/RSP_Ld0drEs/mqdefault.jpg", channel: "Acoustic Lounge", duration: "2:34", seconds: 154 }
  ],
  latin: [
    { videoId: "UB9_lJshH-o", title: "Despacito - Luis Fonsi (Karaoke Lyrics)", thumbnail: "https://i.ytimg.com/vi/UB9_lJshH-o/hq720.jpg", channel: "JamzOkeTV", duration: "4:04", seconds: 244 },
    { videoId: "-4jIpYxVuRk", title: "Despacito - Luis Fonsi (Karaoke Original)", thumbnail: "https://i.ytimg.com/vi/-4jIpYxVuRk/hq720.jpg", channel: "R Y F REGGAETON", duration: "3:46", seconds: 226 }
  ],
  love: [
    { videoId: "2QXYrut1PLs", title: "Can't Help Falling in Love - Elvis Presley (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/2QXYrut1PLs/mqdefault.jpg", channel: "Musisi Karaoke", duration: "3:06", seconds: 186 },
    { videoId: "8Bd6qbR-3BY", title: "All Of Me - John Legend (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/8Bd6qbR-3BY/mqdefault.jpg", channel: "Musisi Karaoke", duration: "5:01", seconds: 301 },
    { videoId: "5QBn1B-6cPc", title: "Perfect - Ed Sheeran (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/5QBn1B-6cPc/mqdefault.jpg", channel: "Musisi Karaoke", duration: "4:38", seconds: 278 },
    { videoId: "xor3sfFCdIk", title: "Love Story - Taylor Swift (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/xor3sfFCdIk/mqdefault.jpg", channel: "EdKara", duration: "3:55", seconds: 235 }
  ],
  kpop: [
    { videoId: "Khnksie1d4s", title: "BTS - Dynamite (Karaoke With Backing Vocals)", thumbnail: "https://i.ytimg.com/vi/Khnksie1d4s/hq720.jpg", channel: "Tiyangie Lab", duration: "3:20", seconds: 200 },
    { videoId: "dU3xiTuVyfA", title: "Dynamite - BTS (Karaoke Acoustic)", thumbnail: "https://i.ytimg.com/vi/dU3xiTuVyfA/hq720.jpg", channel: "Gitaris Laperan", duration: "3:37", seconds: 217 }
  ],
  anime: [
    { videoId: "oplmrelaht8", title: "Gurenge – LiSA (Romaji Karaoke with guide)", thumbnail: "https://i.ytimg.com/vi/oplmrelaht8/hq720.jpg", channel: "KARAOKE UtaCchaO", duration: "4:00", seconds: 240 },
    { videoId: "fNMBtyP8zjI", title: "Gurenge - LiSA Demon Slayer Karaoke", thumbnail: "https://i.ytimg.com/vi/fNMBtyP8zjI/hqdefault.jpg", channel: "EdKara", duration: "4:05", seconds: 245 }
  ],
  indie: [
    { videoId: "R9tH0cwgYNA", title: "Creep - Radiohead (Piano Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/R9tH0cwgYNA/mqdefault.jpg", channel: "KaraoKeysPH", duration: "5:13", seconds: 313 },
    { videoId: "I4RwbQ9zUEU", title: "Wonderwall - Oasis (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/I4RwbQ9zUEU/mqdefault.jpg", channel: "CC Karaoke", duration: "4:21", seconds: 261 },
    { videoId: "1x1d8WqHU_s", title: "Yellow - Coldplay (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/1x1d8WqHU_s/mqdefault.jpg", channel: "Agaw Music Karaoke", duration: "4:33", seconds: 273 }
  ],
  acoustic: [
    { videoId: "RZilucf-3no", title: "Hallelujah - Leonard Cohen (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/RZilucf-3no/mqdefault.jpg", channel: "PianoNest", duration: "3:53", seconds: 233 },
    { videoId: "RSP_Ld0drEs", title: "Yesterday - The Beatles (Karaoke Version)", thumbnail: "https://i.ytimg.com/vi/RSP_Ld0drEs/mqdefault.jpg", channel: "Acoustic Lounge", duration: "2:34", seconds: 154 }
  ]
};

// Global default list if key doesn't exist
const EVERGREEN_FALLBACKS = GENRE_FALLBACKS["pop"] || GENRE_FALLBACKS.pop || [];

function findKaraokeFallbackMatches(query: string): any[] {
  const words = (query || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && w !== "karaoke" && w !== "version");
  if (words.length === 0) return [];
  const allFallbacks: FallbackSong[] = [];
  Object.values(GENRE_FALLBACKS).forEach((list) => allFallbacks.push(...list));

  const matched = allFallbacks.filter((s) => {
    const hay = `${s.title} ${s.channel}`.toLowerCase();
    return words.some((w) => hay.includes(w));
  });

  if (matched.length === 0) return [];
  return matched.slice(0, 12).map((v) => ({
    videoId: v.videoId,
    title: v.title,
    thumbnail: v.thumbnail,
    channel: v.channel,
    duration: v.duration || "4:00",
    seconds: v.seconds || 240,
    coverArt: v.thumbnail,
  }));
}

// Genre Alignment verification function to prevent ballad leakages into rap, etc.
function belongsToGenre(genre: string, titleStr: string, channelStr: string): boolean {
  const normTitle = (titleStr || "").toLowerCase();
  const normChannel = (channelStr || "").toLowerCase();

  if (genre === "hiphop" || genre === "rap") {
    const excludes = [
      "frozen", "adele", "disney", "celine dion", "whitney houston", "ed sheeran", "john legend", 
      "elvis presley", "taylor swift", "luke combs", "country", "broadway", "musical", "wicked", 
      "bts", "blackpink", "twice", "anime", "naruto", "gurenge", "acoustic ballad", "love ballad", "piano cover"
    ];
    if (excludes.some(bad => normTitle.includes(bad) || normChannel.includes(bad))) {
      return false;
    }
  }

  if (genre === "kpop") {
    const excludes = ["country", "broadway", "musical", "disney", "frozen", "country road", "dolly parton"];
    if (excludes.some(bad => normTitle.includes(bad) || normChannel.includes(bad))) {
      return false;
    }
  }

  if (genre === "anime") {
    const excludes = ["country", "rap", "hip hop", "disney", "frozen", "luke combs", "carrie underwood"];
    if (excludes.some(bad => normTitle.includes(bad) || normChannel.includes(bad))) {
      return false;
    }
  }

  if (genre === "disney") {
    const excludes = ["rap", "hip hop", "eminem", "tupac", "metal", "grunge", "metallica", "nirvana"];
    if (excludes.some(bad => normTitle.includes(bad) || normChannel.includes(bad))) {
      return false;
    }
  }

  if (genre === "country") {
    const excludes = ["reggaeton", "bad bunny", "shakira", "reggae", "bts", "blackpink", "anime", "rap", "hip hop"];
    if (excludes.some(bad => normTitle.includes(bad) || normChannel.includes(bad))) {
      return false;
    }
  }

  if (genre === "latin") {
    const excludes = ["eminem", "tupac", "country road", "dolly parton", "bts", "blackpink", "twice"];
    if (excludes.some(bad => normTitle.includes(bad) || normChannel.includes(bad))) {
      return false;
    }
  }

  return true;
}

// Genre query list mapping for Karaoke & Music Room playback
const GENRE_QUERIES: Record<string, string[]> = {
  pop: ["Pop Hits Karaoke Version", "Billboard Top 40 Karaoke", "Modern Pop Karaoke Version", "Female Pop Anthems Karaoke"],
  rock: ["Classic Rock Anthems Karaoke Version", "Queen Bon Jovi Eagles Karaoke", "80s Arena Rock Karaoke", "90s Alternative Rock Karaoke"],
  rnb: ["R&B Soul Classics Karaoke", "Smooth R&B Karaoke Version", "Neo Soul Karaoke", "90s R&B Karaoke Classics"],
  party: ["Party Dance Classics Karaoke", "Feel Good Party Anthems Karaoke", "Upbeat Pop Dance Karaoke", "Club Throwback Karaoke"],
  disney: ["Disney Classics Karaoke", "Disney Pixar Hits Karaoke", "Broadway Musicals Karaoke", "Musical Theatre Karaoke"],
  country: ["Country Classics Karaoke", "Modern Country Hits Karaoke", "Country Sing Along Karaoke", "Nashville Country Karaoke"],
  hiphop: ["90s Hip Hop Karaoke", "Old School Rap Karaoke", "Hip Hop Classics Karaoke", "Melodic Rap Karaoke"],
  retro: ["80s Hits Karaoke Version", "90s Classics Karaoke Version", "70s Disco Pop Karaoke", "Throwback Classics Karaoke"],
  latin: ["Latin Pop Hits Karaoke", "Spanish Reggaeton Karaoke", "Latin Classics Karaoke", "Salsa Bachata Karaoke"],
  love: ["Love Ballads Karaoke Version", "Romantic Duets Karaoke", "Classic Love Songs Karaoke", "Slow Ballad Karaoke"],
  kpop: ["K-Pop Hits Karaoke", "BTS Blackpink Twice Karaoke", "K-Pop Instrumental Lyrics Karaoke", "New KPop Karaoke Version"],
  anime: ["Anime Opening Karaoke", "J-Pop J-Rock Karaoke", "Anime Theme Karaoke Romaji", "Studio Ghibli Vocaloid Karaoke"],
  broadway: ["Broadway Musicals Karaoke", "Showtunes Karaoke Classics", "Wicked Hamilton Karaoke", "Musical Theatre Karaoke"],
  indie: ["Indie Rock Karaoke", "Alternative Indie Pop Karaoke", "Arctic Monkeys Coldplay Karaoke", "90s Alt Rock Karaoke"],
  rap: ["90s Rap Karaoke", "Old School Hip Hop Karaoke", "Classic Rap Karaoke", "Hip Hop Anthems Karaoke"],
  acoustic: ["Acoustic Guitar Karaoke", "Piano Ballad Karaoke Version", "Unplugged Acoustic Karaoke", "Coffeehouse Acoustic Karaoke"]
};

const ARTIST_SIMILAR_MAP: Array<{ artists: string[]; peers: string[]; genre: string }> = [
  { artists: ["queen", "freddie mercury"], peers: ["Elton John", "Journey", "Bon Jovi", "David Bowie", "Eagles"], genre: "rock" },
  { artists: ["taylor swift"], peers: ["Olivia Rodrigo", "Katy Perry", "Ed Sheeran", "Dua Lipa", "Sabrina Carpenter"], genre: "pop" },
  { artists: ["bruno mars", "silk sonic"], peers: ["The Weeknd", "Maroon 5", "Michael Jackson", "Justin Timberlake", "Anderson .Paak"], genre: "pop" },
  { artists: ["adele"], peers: ["Sam Smith", "Amy Winehouse", "Alicia Keys", "John Legend", "Lady Gaga"], genre: "love" },
  { artists: ["ed sheeran"], peers: ["Shawn Mendes", "Lewis Capaldi", "John Mayer", "James Arthur", "Bruno Mars"], genre: "acoustic" },
  { artists: ["billie eilish"], peers: ["Lorde", "Lana Del Rey", "Olivia Rodrigo", "Arctic Monkeys", "Tate McRae"], genre: "indie" },
  { artists: ["guns n roses", "bon jovi", "ac/dc", "journey"], peers: ["Queen", "Aerosmith", "Def Leppard", "Fleetwood Mac", "Bryan Adams"], genre: "rock" },
  { artists: ["eagles", "fleetwood mac", "toto"], peers: ["Billy Joel", "Elton John", "Creedence Clearwater Revival", "Queen", "Chicago"], genre: "retro" },
  { artists: ["radiohead", "oasis", "coldplay", "arctic monkeys"], peers: ["The Killers", "Muse", "Keane", "Nirvana", "Green Day"], genre: "indie" },
  { artists: ["michael jackson", "whitney houston", "george michael"], peers: ["Stevie Wonder", "Prince", "Mariah Carey", "Bruno Mars", "ABBA"], genre: "retro" },
  { artists: ["abba", "bee gees"], peers: ["Elton John", "Gloria Gaynor", "Earth Wind and Fire", "Donna Summer", "Fleetwood Mac"], genre: "party" },
  { artists: ["john legend", "alicia keys", "usher", "sza"], peers: ["The Weeknd", "Frank Ocean", "Ne-Yo", "Beyonce", "Daniel Caesar"], genre: "rnb" },
  { artists: ["eminem", "dr dre", "tupac", "kendrick lamar"], peers: ["Snoop Dogg", "50 Cent", "OutKast", "Drake", "Jay-Z"], genre: "hiphop" },
  { artists: ["bts", "blackpink", "twice", "newjeans", "jungkook"], peers: ["Stray Kids", "LE SSERAFIM", "IVE", "SEVENTEEN", "EXO"], genre: "kpop" },
  { artists: ["chris stapleton", "john denver", "luke combs", "morgan wallen"], peers: ["Zach Bryan", "Shania Twain", "Dolly Parton", "Neil Diamond", "Kenny Rogers"], genre: "country" },
  { artists: ["luis fonsi", "shakira", "bad bunny", "enrique iglesias"], peers: ["Ricky Martin", "Marc Anthony", "Karol G", "J Balvin", "Camila Cabello"], genre: "latin" },
  { artists: ["elvis presley", "frank sinatra", "neil diamond"], peers: ["The Beatles", "Nat King Cole", "Dean Martin", "Roy Orbison", "Lionel Richie"], genre: "retro" },
  { artists: ["the beatles", "elton john", "billy joel"], peers: ["Queen", "Fleetwood Mac", "Simon & Garfunkel", "Eagles", "Stevie Wonder"], genre: "retro" }
];

const VIBE_LABELS: Record<string, string> = {
  for_you: "For You",
  similar: "Similar Sound",
  crowd_favorites: "Crowd Favorites",
  pop: "Pop Anthems",
  rock: "Rock Classics",
  rnb: "R&B & Soul",
  party: "Party Hits",
  retro: "80s & 90s Gold",
  acoustic: "Acoustic & Chill",
  love: "Love Ballads",
  kpop: "K-Pop Hits",
  country: "Country Hits",
  latin: "Latin Beats",
  disney: "Disney & Stage",
  broadway: "Broadway & Stage",
  indie: "Indie & Alt",
  hiphop: "Hip Hop & Rap",
  anime: "Anime & J-Rock",
};

function normalizeVibeKey(raw?: string): string {
  const key = (raw || "").toLowerCase().replace(/[^a-z0-9_]/g, "");
  if (!key || key === "all" || key === "foryou") return "for_you";
  if (key === "crowdfavorites" || key === "crowd" || key === "popular" || key === "trending") return "crowd_favorites";
  if (key === "rap") return "hiphop";
  if (key === "randb" || key === "rbsoul" || key === "soul") return "rnb";
  if (key === "oldies" || key === "throwback" || key === "80s" || key === "90s") return "retro";
  return key;
}

function mapGenreNameToVibe(primaryGenre: string, textForHints: string = ""): string {
  const g = (primaryGenre || "").toLowerCase();
  const h = (textForHints || "").toLowerCase();

  if (h.includes("disney") || h.includes("frozen") || h.includes("moana") || h.includes("encanto")) return "disney";
  if (h.includes("broadway") || h.includes("wicked") || h.includes("hamilton") || h.includes("musical")) return "broadway";
  if (h.includes("anime") || h.includes("naruto") || h.includes("gurenge") || h.includes("ghibli") || g.includes("anime")) return "anime";
  if (g.includes("k-pop") || g.includes("kpop") || h.includes("bts") || h.includes("blackpink") || h.includes("twice") || h.includes("newjeans")) return "kpop";
  if (g.includes("hip-hop") || g.includes("hip hop") || g.includes("rap")) return "hiphop";
  if (g.includes("r&b") || g.includes("soul") || g.includes("motown")) return "rnb";
  if (g.includes("country") || g.includes("americana") || g.includes("bluegrass")) return "country";
  if (g.includes("latin") || g.includes("reggaeton") || g.includes("urbano") || g.includes("salsa")) return "latin";
  if (g.includes("alternative") || g.includes("indie")) return "indie";
  if (g.includes("rock") || g.includes("metal") || g.includes("punk") || g.includes("grunge")) return "rock";
  if (g.includes("acoustic") || g.includes("singer/songwriter") || g.includes("folk")) return "acoustic";
  if (g.includes("dance") || g.includes("disco") || g.includes("electronic")) return "party";
  if (g.includes("pop")) return "pop";

  // Secondary artist/keyword heuristics when genre string is missing
  if (h.includes("queen") || h.includes("bon jovi") || h.includes("guns n") || h.includes("eagles") || h.includes("nirvana")) return "rock";
  if (h.includes("abba") || h.includes("bee gees") || h.includes("sinatra") || h.includes("elvis") || h.includes("beatles")) return "retro";
  if (h.includes("all of me") || h.includes("perfect") || h.includes("love story") || h.includes("ballad")) return "love";
  return "pop";
}

// Helper to clean song title for YouTube search & metadata lookup
function cleanSongTitle(title: string): string {
  if (!title) return "";
  let clean = title;
  
  // Remove content in brackets or parentheses
  clean = clean.replace(/\(.*?\)/g, " ");
  clean = clean.replace(/\[.*?\]/g, " ");
  clean = clean.replace(/【.*?】/g, " ");
  
  // Remove karaoke & YouTube noise phrases
  clean = clean.replace(/karaoke version|karaoke tribute|karaoke with lyrics|sing king|sing-along|sing along|with lyrics|official music video|official video|official audio|lyric video|instrumental|minus one|audio only|lyrics/gi, " ");
  clean = clean.replace(/[|•]/g, " - ");
  return clean.replace(/\s+/g, " ").replace(/^[-–—/\s]+|[-–—/\s]+$/g, "").trim();
}

function getRelatedArtists(artist: string): { peers: string[]; genre?: string } {
  const norm = (artist || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!norm) return { peers: [] };
  for (const entry of ARTIST_SIMILAR_MAP) {
    if (entry.artists.some((a) => norm.includes(a) || a.includes(norm))) {
      return { peers: entry.peers, genre: entry.genre };
    }
  }
  return { peers: [] };
}

async function resolveTrackContext(rawTitle: string): Promise<{ trackName: string; artist: string; genre: string }> {
  const cleaned = cleanSongTitle(rawTitle);
  const cacheKey = cleaned.toLowerCase();
  if (!cacheKey) return { trackName: "", artist: "", genre: "pop" };

  const cached = trackContextCache.get(cacheKey);
  if (cached && cached.expiry > Date.now()) {
    return cached.data;
  }

  // Heuristic split fallback before/if APIs fail
  let fallbackTrack = cleaned;
  let fallbackArtist = "";
  const sepMatch = cleaned.match(/\s+[-–—/]\s+/);
  if (sepMatch && sepMatch.index !== undefined) {
    const left = cleaned.slice(0, sepMatch.index).trim();
    const right = cleaned.slice(sepMatch.index + sepMatch[0].length).trim();
    // In karaoke titles ("Song Title - Artist") or music ("Artist - Song Title"), check known artist map first
    if (getRelatedArtists(right).peers.length > 0) {
      fallbackTrack = left;
      fallbackArtist = right;
    } else if (getRelatedArtists(left).peers.length > 0) {
      fallbackArtist = left;
      fallbackTrack = right;
    } else {
      // Most karaoke YouTube titles follow "Track - Artist" while music room uses "Track - Artist" or "Artist - Track"
      fallbackTrack = left;
      fallbackArtist = right;
    }
  }

  let resolved = {
    trackName: fallbackTrack,
    artist: fallbackArtist,
    genre: mapGenreNameToVibe("", cleaned),
  };

  try {
    const itunesQuery = cleaned.replace(/\s+[-–—/]\s+/g, " ");
    const [itunesResult, spotifyResult] = await Promise.all([
      fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(itunesQuery)}&entity=song&limit=3`, {
        signal: AbortSignal.timeout(1800)
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      getSpotifyTrackDetails(itunesQuery).catch(() => null),
    ]);

    const itunesTrack = itunesResult?.results?.find((t: any) => !isKaraokeTrackOrArtist(t.artistName || "", t.trackName || "")) || itunesResult?.results?.[0];

    if (itunesTrack) {
      const artist = itunesTrack.artistName || spotifyResult?.artist || fallbackArtist;
      const trackName = itunesTrack.trackName || spotifyResult?.trackName || fallbackTrack;
      const peerMatch = getRelatedArtists(artist);
      const genre = peerMatch.genre || mapGenreNameToVibe(itunesTrack.primaryGenreName || "", `${trackName} ${artist}`);
      resolved = { trackName, artist, genre };
    } else if (spotifyResult) {
      const peerMatch = getRelatedArtists(spotifyResult.artist);
      resolved = {
        trackName: spotifyResult.trackName,
        artist: spotifyResult.artist,
        genre: peerMatch.genre || mapGenreNameToVibe("", `${spotifyResult.trackName} ${spotifyResult.artist}`),
      };
    }
  } catch {
    // keep heuristic resolved value
  }

  setCache(trackContextCache, cacheKey, resolved, CACHE_DURATION_TRACK_CONTEXT);
  return resolved;
}

async function getCrowdFavorites(): Promise<any[]> {
  if (crowdFavoritesCache && crowdFavoritesCache.expiry > Date.now()) {
    return crowdFavoritesCache.data;
  }
  try {
    const q = query(collection(db, "global_ratings"), orderBy("score", "desc"), limit(40));
    const snap = await withTimeout(getDocs(q), 2500, "global_ratings timeout");
    const docs = snap.docs
      .map((d) => d.data() as any)
      .filter((d) => d && d.videoId && (Number(d.score) || 0) >= 0);
    crowdFavoritesCache = { data: docs, expiry: Date.now() + CACHE_DURATION_CROWD };
    return docs;
  } catch (err) {
    return crowdFavoritesCache?.data || [];
  }
}

// Highly robust token-overlap matcher to explicitly prevent identical/matching songs
function isSameSongTitle(titleA: string, titleB: string): boolean {
  if (!titleA || !titleB) return false;

  const getCleanTokens = (t: string): string[] => {
    let s = t.toLowerCase();
    
    // 1. Remove parenthetical/bracketed notes completely
    s = s.replace(/\([\s\S]*?\)/g, " ");
    s = s.replace(/\[[\s\S]*?\]/g, " ");
    
    // 2. Remove common song/karaoke noise phrases
    const noise = [
      /lyrics/g, /clean/g, /karaoke version/g, /karaoke/g, 
      /sing king/g, /sing-along/g, /instrumental/g, /with lyrics/g,
      /official video/g, /official music video/g, /official audio/g,
      /hd/g, /1080p/g, /720p/g, /hq/g, /karaoke tribute/g,
      /acoustic/g, /cover/g, /original/g, /version/g, /render/g, /remastered/g
    ];
    noise.forEach(pattern => {
      s = s.replace(pattern, " ");
    });

    const tokens = s.split(/[^a-z0-9]+/);
    return tokens.filter(tok => tok.length > 2 || (tok.length > 0 && /^\d+$/.test(tok)));
  };

  const tokensA = getCleanTokens(titleA);
  const tokensB = getCleanTokens(titleB);

  if (tokensA.length === 0 || tokensB.length === 0) return false;

  const setA = new Set(tokensA);
  const setB = new Set(tokensB);

  let matches = 0;
  setA.forEach(token => {
    if (setB.has(token)) {
      matches++;
    }
  });

  const minLength = Math.min(setA.size, setB.size);
  if (minLength === 0) return false;

  const matchRatio = matches / minLength;
  return matchRatio >= 0.8;
}

const DEFAULT_REC_QUERIES = [
  "Pop Hits Karaoke Version",
  "Classic Rock Anthems Karaoke",
  "80s 90s Karaoke Classics",
  "R&B Soul Karaoke Version",
  "Party Sing Along Karaoke",
  "Taylor Swift Bruno Mars Karaoke",
  "Queen Bon Jovi Karaoke Version",
  "Adele Ed Sheeran Karaoke"
];

// API route for context-aware, personalized, embeddable karaoke recommendations with tiered relevance scoring
app.get("/api/recommendations", async (req, res) => {
  try {
    const currentTitle = ((req.query.currentTitle as string) || "").trim();
    const currentVideoId = ((req.query.currentVideoId as string) || "").trim();
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 40));
    const isRefresh = req.query.refresh === 'true';
    const rawVibe = (req.query.vibe as string) || (req.query.genre as string) || "for_you";
    const vibe = normalizeVibeKey(rawVibe);

    const rawExcludeIds = ((req.query.excludeIds as string) || "").trim();
    const excludeIdSet = new Set<string>(
      rawExcludeIds ? rawExcludeIds.split(",").map((id) => id.trim()).filter(Boolean) : []
    );
    if (currentVideoId) excludeIdSet.add(currentVideoId);

    const rawSeedTitles = ((req.query.seedTitles as string) || "").trim();
    const seedTitles = rawSeedTitles
      ? rawSeedTitles.split("|").map((s) => s.trim()).filter(Boolean).slice(0, 4)
      : [];

    const effectiveSeedTitle = currentTitle || seedTitles[0] || "";
    const seedSignature = effectiveSeedTitle ? cleanSongTitle(effectiveSeedTitle).toLowerCase() : "default";
    const cacheKey = `${vibe}|${seedSignature}`;

    if (isRefresh) {
      apiRecommendationsCache.delete(cacheKey);
    }

    const filterAndFormat = (items: any[]) => {
      const filtered = items.filter((v) => {
        if (!v || !v.videoId) return false;
        if (excludeIdSet.has(v.videoId)) return false;
        if (currentTitle && isSameSongTitle(v.title, currentTitle)) return false;
        if (seedTitles.some((st) => isSameSongTitle(v.title, st))) return false;
        return true;
      });

      const uniqueResults: any[] = [];
      for (const song of filtered) {
        if (!uniqueResults.some((existing) => isSameSongTitle(existing.title, song.title))) {
          uniqueResults.push(song);
        }
      }
      return uniqueResults;
    };

    const cachedEntry = apiRecommendationsCache.get(cacheKey);
    if (!isRefresh && cachedEntry && cachedEntry.expiry > Date.now() && cachedEntry.data?.results?.length >= 16) {
      const uniqueResults = filterAndFormat(cachedEntry.data.results);
      const offset = ((page - 1) * 12) % Math.max(1, uniqueResults.length);
      const rotated = [...uniqueResults.slice(offset), ...uniqueResults.slice(0, offset)];
      return res.json({
        results: rotated.slice(0, limitNum),
        page,
        total: uniqueResults.length,
        context: cachedEntry.data.context,
      });
    }

    // Resolve real track/artist/genre context in parallel with crowd favorites & queue seed context
    const isSpecificGenreVibe = vibe !== "for_you" && vibe !== "similar" && vibe !== "crowd_favorites";
    const [seedContext, secondaryContext, crowdDocs] = await Promise.all([
      effectiveSeedTitle && !isSpecificGenreVibe
        ? resolveTrackContext(effectiveSeedTitle)
        : Promise.resolve({ trackName: "", artist: "", genre: isSpecificGenreVibe ? vibe : "pop" }),
      seedTitles.length > 1 && !isSpecificGenreVibe
        ? resolveTrackContext(seedTitles[1])
        : Promise.resolve({ trackName: "", artist: "", genre: "" }),
      getCrowdFavorites(),
    ]);

    const seedArtist = seedContext.artist || "";
    const seedGenre = isSpecificGenreVibe
      ? vibe
      : seedContext.genre || "pop";
    const relatedInfo = getRelatedArtists(seedArtist);
    const relatedPeers = relatedInfo.peers || [];

    // Build targeted karaoke query list depending on vibe and seed context
    const suffix = "Karaoke";
    const suffixAlt = "Karaoke Version";
    let queries: string[] = [];
    let contextLabel = "";

    if (vibe === "crowd_favorites") {
      contextLabel = "Top crowd-favorite sing-alongs";
      queries = [...DEFAULT_REC_QUERIES].sort(() => Math.random() - 0.5).slice(0, 4);
    } else if (isSpecificGenreVibe) {
      const labelName = VIBE_LABELS[vibe] || vibe.toUpperCase();
      contextLabel = `Curated ${labelName}`;
      const genrePool = GENRE_QUERIES[vibe] || DEFAULT_REC_QUERIES;
      const ordered = isRefresh ? [...genrePool].sort(() => Math.random() - 0.5) : genrePool;
      queries = ordered.slice(0, 4);
    } else if (effectiveSeedTitle) {
      const shortTrack = seedContext.trackName || cleanSongTitle(effectiveSeedTitle);
      const genreLabel = VIBE_LABELS[seedGenre] || "";
      if (vibe === "similar") {
        contextLabel = seedArtist
          ? `More like ${shortTrack} · ${seedArtist}`
          : `Similar to ${shortTrack}`;
      } else {
        contextLabel = currentTitle
          ? `Inspired by ${shortTrack}${seedArtist ? ` · ${seedArtist}` : genreLabel ? ` · ${genreLabel}` : ""}`
          : `Based on your room queue${seedArtist ? ` · ${seedArtist}` : ""}`;
      }

      if (seedArtist) {
        const shuffledPeers = [...relatedPeers].sort(() => Math.random() - 0.5);
        const peer1 = shuffledPeers[0] || "";
        const peer2 = shuffledPeers[1] || "";
        const genreQueryPool = GENRE_QUERIES[seedGenre] || [];
        const genreQuery = genreQueryPool[Math.floor(Math.random() * Math.max(1, genreQueryPool.length))] || `${seedGenre} hits ${suffix}`;

        const candidateQueries = [
          isRefresh ? `${seedArtist} best songs ${suffixAlt}` : `${seedArtist} ${suffix}`,
          peer1 ? `${peer1} ${suffix}` : `${seedArtist} greatest hits ${suffix}`,
          peer2 ? `${peer2} ${suffixAlt}` : genreQuery,
          secondaryContext?.artist && secondaryContext.artist.toLowerCase() !== seedArtist.toLowerCase()
            ? `${secondaryContext.artist} ${suffix}`
            : genreQuery,
        ].filter(Boolean);
        queries = Array.from(new Set(candidateQueries)).slice(0, 4);
      } else {
        const cleaned = cleanSongTitle(effectiveSeedTitle);
        const genreQueryPool = GENRE_QUERIES[seedGenre] || [];
        queries = [
          `${cleaned} ${suffix}`,
          `${cleaned} similar songs ${suffixAlt}`,
          genreQueryPool[0] || `top hits ${suffix}`,
          genreQueryPool[1] || `greatest hits ${suffixAlt}`,
        ].slice(0, 4);
      }
    } else {
      contextLabel = "Popular sing-alongs for any room";
      queries = [...DEFAULT_REC_QUERIES].sort(() => Math.random() - 0.5).slice(0, 4);
    }

    // Parallel YouTube searches with per-query memory caching
    const searchResults = await Promise.all(
      queries.map(async (qStr) => {
        const cachedSearch = searchCache.get(qStr);
        if (cachedSearch && cachedSearch.expiry > Date.now()) {
          return cachedSearch.data;
        }
        try {
          const r = await withTimeout<any>(yts(qStr), 3500, "yt-search timeout");
          const videos = r?.videos || [];
          if (videos.length > 0) {
            setCache(searchCache, qStr, videos, CACHE_DURATION_SEARCH);
          }
          return videos;
        } catch {
          return [];
        }
      })
    );

    // Interleave live YouTube candidates round-robin across queries + Crowd Favorites so every tier is fairly represented
    const candidateMap = new Map<string, any>();
    const crowdScoreMap = new Map<string, number>();

    crowdDocs.forEach((docItem) => {
      if (!docItem?.videoId) return;
      crowdScoreMap.set(docItem.videoId, Number(docItem.score) || 0);
    });

    if (vibe === "crowd_favorites") {
      crowdDocs.forEach((docItem) => {
        if (docItem?.videoId && !candidateMap.has(docItem.videoId)) {
          candidateMap.set(docItem.videoId, docItem);
        }
      });
    }

    const maxBatchLen = Math.max(0, ...searchResults.map((list) => (Array.isArray(list) ? list.length : 0)));
    for (let i = 0; i < maxBatchLen; i++) {
      for (let qIdx = 0; qIdx < searchResults.length; qIdx++) {
        const v = searchResults[qIdx]?.[i];
        if (v && v.videoId && !candidateMap.has(v.videoId)) {
          candidateMap.set(v.videoId, v);
        }
      }
    }

    if (vibe === "for_you") {
      crowdDocs.slice(0, 10).forEach((docItem) => {
        if (docItem?.videoId && !candidateMap.has(docItem.videoId)) {
          candidateMap.set(docItem.videoId, docItem);
        }
      });
    }

    const rawCandidates = Array.from(candidateMap.values()).filter((v) => {
      if (!v || !v.videoId) return false;
      if (excludeIdSet.has(v.videoId)) return false;
      if (currentTitle && isSameSongTitle(v.title, currentTitle)) return false;
      if (seedTitles.some((st) => isSameSongTitle(v.title, st))) return false;
      if (isSpecificGenreVibe && !belongsToGenre(vibe, v.title || "", v.author?.name || v.channel || "")) {
        return false;
      }
      return true;
    });

    const filteredVideos = rawCandidates.filter(isKaraokeVideo);

    // Fast parallel oEmbed verification on top 32 interleaved candidates
    const verifiedEmbeddable = await checkEmbeddableWithFallback(filteredVideos, 32);
    const validVideos: any[] = [...verifiedEmbeddable];

    // Pad with genre-aligned evergreen fallbacks ONLY if pool is below 24
    if (validVideos.length < 24) {
      const activeIds = new Set(validVideos.map((v) => v.videoId));
      const genreKey = isSpecificGenreVibe ? vibe : seedGenre;
      const alignedPool: FallbackSong[] = [
        ...(GENRE_FALLBACKS[genreKey] || []),
        ...((genreKey === "rock" ? GENRE_FALLBACKS.retro : []) || []),
        ...((genreKey === "pop" ? GENRE_FALLBACKS.party : []) || []),
      ];

      const generalPool: FallbackSong[] = [];
      if (!isSpecificGenreVibe) {
        Object.values(GENRE_FALLBACKS).forEach((list) => generalPool.push(...list));
      }

      const combinedFallback = [
        ...alignedPool.sort(() => Math.random() - 0.5),
        ...generalPool.sort(() => Math.random() - 0.5),
      ];

      for (const padSong of combinedFallback) {
        if (!padSong?.videoId || activeIds.has(padSong.videoId)) continue;
        if (excludeIdSet.has(padSong.videoId)) continue;
        if (currentTitle && isSameSongTitle(padSong.title, currentTitle)) continue;
        if (seedTitles.some((st) => isSameSongTitle(padSong.title, st))) continue;
        if (isSpecificGenreVibe && !belongsToGenre(vibe, padSong.title, padSong.channel)) continue;
        validVideos.push({ ...padSong, _isFallback: true });
        activeIds.add(padSong.videoId);
        if (validVideos.length >= 44) break;
      }
    }

    // Tiered scoring: preserve musical & context relevance while rotating smoothly within tiers on refresh
    const normStr = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
    const candidateMatchesArtist = (v: any, targetArtist: string): number => {
      const target = normStr(targetArtist);
      if (!target || target.length < 2) return 0;
      const cleanedTitle = cleanSongTitle(v.title || "");
      const channelNorm = normStr(v.author?.name || v.channel || "");
      if (channelNorm === target || channelNorm.startsWith(`${target} `) || channelNorm.includes(`${target} official`) || channelNorm.includes(`${target} topic`)) {
        return 1;
      }
      const parts = cleanedTitle.split(/\s+[-–—/]\s+/).map(normStr).filter(Boolean);
      if (parts.length >= 2) {
        const right = parts[parts.length - 1];
        const left = parts[0];
        if (right === target || right.startsWith(`${target} `) || right.endsWith(` ${target}`)) return 1;
        if (left === target) return 0.7;
        return 0;
      }
      const single = parts[0] || normStr(cleanedTitle);
      return single === target ? 0.8 : 0;
    };

    const jitterAmplitude = isRefresh ? 28 : 10;

    const scoredVideos = validVideos
      .map((v: any) => {
        const titleLower = (v.title || "").toLowerCase();
        const channelLower = (v.author?.name || v.channel || "").toLowerCase();
        let score = v._isFallback ? 10 : 40;

        const seedMatchStrength = seedArtist ? candidateMatchesArtist(v, seedArtist) : 0;
        if (seedMatchStrength > 0) {
          score += Math.round((vibe === "similar" ? 130 : 105) * seedMatchStrength);
        } else {
          const bestPeerMatch = relatedPeers.reduce((best, peer) => Math.max(best, candidateMatchesArtist(v, peer)), 0);
          if (bestPeerMatch > 0) {
            score += Math.round((vibe === "similar" ? 105 : 85) * bestPeerMatch);
          }
        }

        if (secondaryContext?.artist) {
          const secMatch = candidateMatchesArtist(v, secondaryContext.artist);
          if (secMatch > 0) {
            score += Math.round(55 * secMatch);
          }
        }

        if (isSpecificGenreVibe && belongsToGenre(vibe, titleLower, channelLower)) {
          score += 65;
        } else if (seedGenre && belongsToGenre(seedGenre, titleLower, channelLower)) {
          score += 25;
        }

        const crowdScore = crowdScoreMap.get(v.videoId) || 0;
        if (crowdScore > 0) {
          score += (vibe === "crowd_favorites" ? 120 : 45) + Math.min(30, crowdScore * 4);
        }

        if (isKnownEmbeddableChannel(channelLower)) {
          score += 18;
        }

        score += Math.random() * jitterAmplitude;
        return { v, score };
      })
      .sort((a, b) => b.score - a.score)
      .map((item) => item.v);

    const mappedVideos = scoredVideos.map((v: any) => ({
      videoId: v.videoId,
      title: v.title,
      thumbnail: v.thumbnail || `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`,
      channel: v.author?.name || v.channel || "Karaoke",
      duration: v.timestamp || v.duration || "4:00",
      seconds: v.seconds || 240,
    }));

    const contextObj = {
      vibe,
      label: contextLabel || "Recommendations",
      seedArtist,
      seedGenre,
    };

    setCache(
      apiRecommendationsCache,
      cacheKey,
      { results: mappedVideos, context: contextObj },
      CACHE_DURATION_API_RECS
    );

    const finalUniqueResults = filterAndFormat(mappedVideos);
    const offset = ((page - 1) * 12) % Math.max(1, finalUniqueResults.length);
    const rotated = [...finalUniqueResults.slice(offset), ...finalUniqueResults.slice(0, offset)];

    res.json({
      results: rotated.slice(0, limitNum),
      page,
      total: finalUniqueResults.length,
      context: contextObj,
    });
  } catch (error) {
    console.error("Recommendations algorithmic search error, serving evergreen fallbacks:", error);
    try {
      const allFallbacks: any[] = [];
      Object.values(GENRE_FALLBACKS).forEach((list) => allFallbacks.push(...list));
      const fallbackList = [...allFallbacks].sort(() => Math.random() - 0.5).map((v: any) => ({
        videoId: v.videoId,
        title: v.title,
        thumbnail: v.thumbnail,
        channel: v.author?.name || v.channel || "Karaoke",
        duration: v.timestamp || v.duration || "4:00",
        seconds: v.seconds || 240,
      }));
      res.json({
        results: fallbackList.slice(0, 40),
        page: 1,
        total: fallbackList.length,
        context: { vibe: "for_you", label: "Popular sing-alongs", seedArtist: "", seedGenre: "pop" },
      });
    } catch {
      res.json({ results: [], page: 1, total: 0, context: { vibe: "for_you", label: "Recommendations", seedArtist: "", seedGenre: "pop" } });
    }
  }
});


  app.post("/api/contact", express.json(), async (req, res) => {
    try {
      const { name, email, topic, message, userId, roomId } = req.body;
      
      const ticketId = `ticket_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      const ticketRef = doc(db, 'support_tickets', ticketId);
      
      await setDoc(ticketRef, {
        name,
        email,
        topic,
        message,
        userId: userId || "Anonymous",
        roomId: roomId || "None",
        status: "open",
        createdAt: Date.now()
      });
      
      res.json({ success: true });
    } catch (error) {
      console.error("Support API error:", error);
      res.status(500).json({ error: "Failed to send message" });
    }
  });

// Vite middleware setup

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    // Dynamic import to avoid loading vite in production
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { 
        middlewareMode: true,
        hmr: false 
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    // Production serving
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
  });

  // Graceful shutdown to prevent EADDRINUSE on restarts
  process.on('SIGTERM', () => {
    console.log('SIGTERM signal received: closing HTTP server');
    server.close(() => {
      console.log('HTTP server closed');
      process.exit(0);
    });
  });
}

startServer();
