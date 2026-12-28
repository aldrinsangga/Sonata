import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Search,
  Plus,
  Loader2,
  RefreshCw,
  X,
  Music,
} from "lucide-react";
import { doc, setDoc } from "firebase/firestore";
import { db } from "../lib/firebase";
import { useAppStore } from "../store";
import { generateRoomCode } from "../lib/utils";
import { GENRE_DATA, SugSong } from "../data/genreSongs";
import { motion } from "motion/react";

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
      /lyrics/g,
      /clean/g,
      /karaoke version/g,
      /karaoke/g,
      /sing king/g,
      /sing-along/g,
      /instrumental/g,
      /with lyrics/g,
      /official video/g,
      /official music video/g,
      /official audio/g,
      /hd/g,
      /1080p/g,
      /720p/g,
      /hq/g,
      /karaoke tribute/g,
      /acoustic/g,
      /cover/g,
      /original/g,
      /version/g,
      /render/g,
      /remastered/g,
    ];
    noise.forEach((pattern) => {
      s = s.replace(pattern, " ");
    });

    const tokens = s.split(/[^a-z0-9]+/);
    return tokens.filter(
      (tok) => tok.length > 2 || (tok.length > 0 && /^\d+$/.test(tok)),
    );
  };

  const tokensA = getCleanTokens(titleA);
  const tokensB = getCleanTokens(titleB);

  if (tokensA.length === 0 || tokensB.length === 0) return false;

  const setA = new Set(tokensA);
  const setB = new Set(tokensB);

  let matches = 0;
  setA.forEach((token) => {
    if (setB.has(token)) {
      matches++;
    }
  });

  const minLength = Math.min(setA.size, setB.size);
  if (minLength === 0) return false;

  const matchRatio = matches / minLength;
  return matchRatio >= 0.8;
}

const RECOMMENDATION_VIBES = [
  { id: "for_you", label: "For You" },
  { id: "similar", label: "Similar" },
  { id: "crowd_favorites", label: "Crowd Favorites" },
  { id: "pop", label: "Pop" },
  { id: "rock", label: "Rock" },
  { id: "rnb", label: "R&B" },
  { id: "party", label: "Party" },
  { id: "retro", label: "80s & 90s" },
  { id: "acoustic", label: "Acoustic" },
  { id: "love", label: "Love" },
  { id: "kpop", label: "K-Pop" },
  { id: "country", label: "Country" },
  { id: "latin", label: "Latin" },
  { id: "indie", label: "Indie" },
  { id: "hiphop", label: "Hip Hop" },
  { id: "disney", label: "Disney" },
  { id: "anime", label: "Anime" },
];

function formatRecDisplayTitle(song: any): string {
  if (song?.trackName && song?.artist) {
    return `${song.trackName} - ${song.artist}`;
  }
  const raw = song?.title || "";
  return raw
    .replace(/\(\s*(?:official\s+(?:audio|video|music\s+video|lyric\s+video)|lyrics?|karaoke\s+version|karaoke|instrumental|hd|hq)\s*\)/gi, "")
    .replace(/\[\s*(?:official\s+(?:audio|video|music\s+video|lyric\s+video)|lyrics?|karaoke\s+version|karaoke|instrumental|hd|hq)\s*\]/gi, "")
    .replace(/\s+/g, " ")
    .trim() || raw;
}

interface SharedRecPayload {
  data: SugSong[];
  contextLabel: string;
}

// Shared module-level deduplication so mounted desktop/mobile recommendation panels never fire duplicate network requests
const inflightRecommendations = new Map<string, Promise<SharedRecPayload>>();
const sharedRecommendationsCache = new Map<string, SharedRecPayload & { timestamp: number }>();

export default function SongSearch({
  roomId,
  layoutMode = "all",
  subStatus,
  onRequirePremium,
  onSearchOpenChange,
}: {
  roomId: string;
  layoutMode?: "all" | "search" | "recommendations";
  subStatus?: "free_trial" | "premium_active" | "expired";
  onRequirePremium?: () => void;
  onSearchOpenChange?: (isOpen: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [showRecents, setShowRecents] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestionsList, setSuggestionsList] = useState<any[]>([]);
  const [isFetchingSuggestions, setIsFetchingSuggestions] = useState(false);
  const [submittedEmptyTerm, setSubmittedEmptyTerm] = useState<string | null>(null);
  const [searchThumbErrors, setSearchThumbErrors] = useState<Record<string, boolean>>({});
  const searchSeqRef = useRef(0);
  const suggestAbortRef = useRef<AbortController | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const skipSuggestTermRef = useRef("");
  const isSearchingRef = useRef(false);
  const searchFormRef = useRef<HTMLDivElement | null>(null);
  const searchResultsRef = useRef<HTMLDivElement | null>(null);
  const dismissSearchResults = useCallback(() => {
    suggestAbortRef.current?.abort();
    searchAbortRef.current?.abort();
    searchSeqRef.current++;
    isSearchingRef.current = false;
    setIsSearching(false);
    setIsFetchingSuggestions(false);
    setResults([]);
    setSuggestionsList([]);
    setSubmittedEmptyTerm(null);
    setShowRecents(false);
    setShowSuggestions(false);
  }, []);

  const isSearchUIOpen =
    layoutMode !== "recommendations" &&
    (results.length > 0 || showRecents || showSuggestions || Boolean(submittedEmptyTerm));

  useEffect(() => {
    if (layoutMode === "recommendations") return;
    onSearchOpenChange?.(isSearchUIOpen);
  }, [isSearchUIOpen, layoutMode, onSearchOpenChange]);

  useEffect(() => {
    if (layoutMode === "recommendations") return;
    if (!isSearchUIOpen) return;

    const handleOutsidePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      const inForm = searchFormRef.current?.contains(target) ?? false;
      const inResults = searchResultsRef.current?.contains(target) ?? false;
      if (!inForm && !inResults) {
        dismissSearchResults();
        if (document.activeElement instanceof HTMLElement && searchFormRef.current?.contains(document.activeElement)) {
          document.activeElement.blur();
        }
      }
    };

    const handleCloseSearchEvent = () => {
      dismissSearchResults();
    };

    document.addEventListener("pointerdown", handleOutsidePointerDown);
    window.addEventListener("sonata_close_search", handleCloseSearchEvent);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointerDown);
      window.removeEventListener("sonata_close_search", handleCloseSearchEvent);
    };
  }, [isSearchUIOpen, layoutMode, dismissSearchResults]);
  const {
    currentRoom,
    nickname,
    autoKaraoke,
    userId,
    queue,
    playbackState,
    isOnline,
    addToast,
    isHost,
  } = useAppStore();

  // Debounced fast search suggestions on typing with sequence + AbortController protection
  useEffect(() => {
    const trimmed = query.trim();
    setSubmittedEmptyTerm(null);

    if (trimmed.length < 2) {
      suggestAbortRef.current?.abort();
      setShowSuggestions(false);
      setSuggestionsList([]);
      setResults([]);
      setIsFetchingSuggestions(false);
      return;
    }

    if (skipSuggestTermRef.current === trimmed) {
      skipSuggestTermRef.current = "";
      return;
    }

    suggestAbortRef.current?.abort();
    const abortCtrl = new AbortController();
    suggestAbortRef.current = abortCtrl;

    const timer = setTimeout(async () => {
      if (isSearchingRef.current || abortCtrl.signal.aborted) return;
      const mySeq = ++searchSeqRef.current;
      setIsFetchingSuggestions(true);
      try {
        const res = await fetch(
          `/api/suggestions?q=${encodeURIComponent(trimmed)}&karaoke=true&roomId=${encodeURIComponent(roomId || "")}`,
          { signal: abortCtrl.signal }
        );
        if (res.ok) {
          const data = await res.json();
          if (
            !abortCtrl.signal.aborted &&
            mySeq === searchSeqRef.current &&
            !isSearchingRef.current &&
            Array.isArray(data.suggestions)
          ) {
            setSuggestionsList(data.suggestions);
            setResults(data.suggestions);
          }
        }
      } catch (e: any) {
        if (e?.name !== "AbortError") {
          // ignore transient typeahead errors
        }
      } finally {
        if (!abortCtrl.signal.aborted && mySeq === searchSeqRef.current) {
          setIsFetchingSuggestions(false);
        }
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      abortCtrl.abort();
    };
  }, [query, roomId]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("sonata_recent_searches");
      if (saved) {
        setRecentSearches(JSON.parse(saved));
      }
    } catch (e) {}
  }, []);

  const saveRecentSearch = (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;
    const newRecents = [
      trimmed,
      ...recentSearches.filter((t) => t !== trimmed),
    ].slice(0, 5);
    setRecentSearches(newRecents);
    localStorage.setItem("sonata_recent_searches", JSON.stringify(newRecents));
  };

  const [suggestedSongs, setSuggestedSongs] = useState<SugSong[]>([]);
  const [selectedVibe, setSelectedVibe] = useState<string>("for_you");
  const [recContextLabel, setRecContextLabel] = useState<string>("");
  const [thumbErrors, setThumbErrors] = useState<Record<string, boolean>>({});
  const [recPage, setRecPage] = useState(1);
  const recPageRef = useRef(1);
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const [isRotating, setIsRotating] = useState(false);
  const [isFetchingRecs, setIsFetchingRecs] = useState(false);
  const [timeLeft, setTimeLeft] = useState(45); // Countdown to next auto-shuffle

  // Get current active song info
  const currentPlayingSong =
    (playbackState?.currentQueueItemId
      ? queue.find((q) => q.id === playbackState.currentQueueItemId)
      : null) ||
    queue.find((q) => q.status === "playing") ||
    (playbackState?.currentVideoId
      ? queue.find(
          (q) =>
            q.videoId === playbackState.currentVideoId && q.status !== "played",
        ) || queue.find((q) => q.videoId === playbackState.currentVideoId)
      : null);
  const currentSongTitle = currentPlayingSong?.title || "";
  const currentSongVideoId = currentPlayingSong?.videoId || "";
  const queueSeedTitle = !currentSongTitle
    ? queue.find((q) => q.status === "pending")?.title ||
      queue.find((q) => q.status === "played")?.title ||
      ""
    : "";

  // Algorithmic recommendations fetching based on playing song, queue context & vibe filter
  const loadRecommendations = useCallback(
    async (
      songTitle?: string,
      songVideoId?: string,
      forceRefresh?: boolean,
      pageNumber?: number,
      vibeOverride?: string,
    ) => {
      if (layoutMode === "search") return;

      const activeVibe = vibeOverride || selectedVibe || "for_you";
      setIsRotating(true);
      setIsFetchingRecs(true);
      const targetPage =
        pageNumber !== undefined
          ? pageNumber
          : forceRefresh
            ? recPageRef.current + 1
            : recPageRef.current;
      recPageRef.current = targetPage;
      setRecPage(targetPage);
      try {
        const snapshotQueue = queueRef.current || [];
        const excludeIds = Array.from(
          new Set(
            snapshotQueue
              .map((q) => q.videoId)
              .filter((id): id is string => Boolean(id)),
          ),
        ).slice(0, 40);
        const seedTitles = snapshotQueue
          .filter((q) => q.title && q.title !== songTitle)
          .slice(0, 4)
          .map((q) => q.title);
        const effectiveSeedKey = songTitle || seedTitles[0] || "";

        const dedupKey = `${roomId || "default"}|${activeVibe}|${songVideoId || ""}|${effectiveSeedKey}|${targetPage}|${Boolean(forceRefresh)}`;
        const recentShared = sharedRecommendationsCache.get(dedupKey);
        if (!forceRefresh && recentShared && Date.now() - recentShared.timestamp < 8000) {
          setSuggestedSongs(recentShared.data);
          if (recentShared.contextLabel) setRecContextLabel(recentShared.contextLabel);
          return;
        }

        let promise = inflightRecommendations.get(dedupKey);
        if (!promise) {
          const params = new URLSearchParams();
          if (songTitle) params.append("currentTitle", songTitle);
          if (songVideoId) params.append("currentVideoId", songVideoId);
          if (userId) params.append("userId", userId);
          if (roomId) params.append("roomId", roomId);
          if (activeVibe) params.append("vibe", activeVibe);
          if (excludeIds.length > 0) params.append("excludeIds", excludeIds.join(","));
          if (seedTitles.length > 0) params.append("seedTitles", seedTitles.join("|"));
          params.append("page", targetPage.toString());
          params.append("limit", "40");
          if (forceRefresh) {
            params.append("refresh", "true");
            params.append("t", Date.now().toString());
          }

          promise = fetch(`/api/recommendations?${params.toString()}`)
            .then(async (res) => {
              if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
              const data = await res.json();
              const list = Array.isArray(data.results) ? data.results : [];
              const contextLabel = data?.context?.label || "";
              const payload: SharedRecPayload = { data: list, contextLabel };
              sharedRecommendationsCache.set(dedupKey, { ...payload, timestamp: Date.now() });
              return payload;
            })
            .finally(() => {
              inflightRecommendations.delete(dedupKey);
            });
          inflightRecommendations.set(dedupKey, promise);
        }

        const payload = await promise;
        setSuggestedSongs(payload.data);
        setRecContextLabel(payload.contextLabel || "");
      } catch (err) {
        console.warn(
          "Unable to load recommendations, applying local fallback:",
          err,
        );
        setSuggestedSongs((prev) => {
          if (prev.length > 0) return [...prev].sort(() => Math.random() - 0.5);
          return [
            {
              videoId: "hPp_SbVp8Os",
              title: "Bad Guy - Billie Eilish (Karaoke Version)",
              thumbnail: "https://i.ytimg.com/vi/hPp_SbVp8Os/mqdefault.jpg",
              channel: "anz works",
              duration: "3:32",
              seconds: 212,
            },
            {
              videoId: "DIC1AzEgnnw",
              title: "Just The Way You Are - Bruno Mars (Karaoke Version)",
              thumbnail: "https://i.ytimg.com/vi/DIC1AzEgnnw/mqdefault.jpg",
              channel: "Musisi Karaoke",
              duration: "3:54",
              seconds: 234,
            },
            {
              videoId: "Tiaby1lXiVU",
              title: "Dancing Queen - ABBA (Karaoke Version)",
              thumbnail: "https://i.ytimg.com/vi/Tiaby1lXiVU/mqdefault.jpg",
              channel: "Musisi Karaoke",
              duration: "4:14",
              seconds: 254,
            },
            {
              videoId: "xor3sfFCdIk",
              title: "Love Story - Taylor Swift (Karaoke Version)",
              thumbnail: "https://i.ytimg.com/vi/xor3sfFCdIk/mqdefault.jpg",
              channel: "EdKara",
              duration: "3:55",
              seconds: 235,
            },
            {
              videoId: "2HGEFy7aXwc",
              title: "Billie Jean - Michael Jackson (Karaoke Version)",
              thumbnail: "https://i.ytimg.com/vi/2HGEFy7aXwc/mqdefault.jpg",
              channel: "Karaoke Original",
              duration: "6:27",
              seconds: 387,
            },
            {
              videoId: "TBxAAOOJzL8",
              title: "Sweet Child O' Mine - Guns N' Roses (Karaoke Version)",
              thumbnail: "https://i.ytimg.com/vi/TBxAAOOJzL8/mqdefault.jpg",
              channel: "Musisi Karaoke",
              duration: "6:07",
              seconds: 367,
            },
            {
              videoId: "5QBn1B-6cPc",
              title: "Perfect - Ed Sheeran (Karaoke Version)",
              thumbnail: "https://i.ytimg.com/vi/5QBn1B-6cPc/mqdefault.jpg",
              channel: "Musisi Karaoke",
              duration: "4:38",
              seconds: 278,
            },
            {
              videoId: "B3O1OlTWXSA",
              title: "Rolling in The Deep - Adele (Karaoke Version)",
              thumbnail: "https://i.ytimg.com/vi/B3O1OlTWXSA/mqdefault.jpg",
              channel: "Musisi Karaoke",
              duration: "4:22",
              seconds: 262,
            },
          ];
        });
      } finally {
        setIsRotating(false);
        setIsFetchingRecs(false);
        setTimeLeft(45);
      }
    },
    [layoutMode, userId, roomId, selectedVibe],
  );

  // Fetch recommendations automatically whenever current song, queue seed, or vibe changes
  useEffect(() => {
    if (layoutMode === "search") return;
    if (isOnline) {
      recPageRef.current = 1;
      setRecPage(1);
      loadRecommendations(currentSongTitle, currentSongVideoId, false, 1, selectedVibe);
    }
  }, [layoutMode, currentSongTitle, currentSongVideoId, queueSeedTitle, selectedVibe, loadRecommendations, isOnline]);

  // Automatic retry on online reconnect
  useEffect(() => {
    const handleAppOnline = () => {
      if (layoutMode !== "search") {
        loadRecommendations(currentSongTitle, currentSongVideoId, false, recPage, selectedVibe);
      }
      if (query.trim()) {
        handleSearch(undefined, query.trim());
      }
    };
    window.addEventListener("app_online", handleAppOnline);
    return () => window.removeEventListener("app_online", handleAppOnline);
  }, [
    layoutMode,
    currentSongTitle,
    currentSongVideoId,
    selectedVibe,
    loadRecommendations,
    query,
    recPage,
  ]);

  // Periodic automatic recommendations update & countdown (only when recommendations are rendered)
  useEffect(() => {
    if (layoutMode === "search") return;
    const timer = setInterval(() => {
      setTimeLeft((p) => {
        if (p <= 1) {
          loadRecommendations(currentSongTitle, currentSongVideoId, true, undefined, selectedVibe);
          return 45;
        }
        return p - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [layoutMode, currentSongTitle, currentSongVideoId, selectedVibe, loadRecommendations]);

  const handleSearch = async (e?: React.FormEvent, termToSearch?: string) => {
    if (e) e.preventDefault();
    if (!isOnline) {
      addToast("Waiting for connection...", "error");
      return;
    }
    const searchTerm = (termToSearch !== undefined ? termToSearch : query).trim();
    if (!searchTerm) return;

    // Prevent the debounced typeahead effect from firing and racing with explicit search
    skipSuggestTermRef.current = searchTerm;
    suggestAbortRef.current?.abort();
    searchAbortRef.current?.abort();

    const abortCtrl = new AbortController();
    searchAbortRef.current = abortCtrl;
    const mySeq = ++searchSeqRef.current;

    isSearchingRef.current = true;
    setIsSearching(true);
    setIsFetchingSuggestions(false);
    setShowRecents(false);
    setShowSuggestions(false);
    setSubmittedEmptyTerm(null);
    saveRecentSearch(searchTerm);

    try {
      let finalQuery = searchTerm;
      const isKaraoke = autoKaraoke;
      if (autoKaraoke && !searchTerm.toLowerCase().includes("karaoke")) {
        finalQuery = `${searchTerm} karaoke`;
      }

      const res = await fetch(
        `/api/search?q=${encodeURIComponent(finalQuery)}&userId=${encodeURIComponent(userId)}&karaokeOnly=${isKaraoke}&roomId=${encodeURIComponent(roomId || "")}`,
        { signal: abortCtrl.signal }
      );
      if (abortCtrl.signal.aborted || mySeq !== searchSeqRef.current) return;

      if (res.status === 429) {
        addToast(
          "Search limit reached. Please wait a few minutes before searching again.",
          "error",
        );
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (abortCtrl.signal.aborted || mySeq !== searchSeqRef.current) return;

      if (!res.ok) {
        if (res.status === 403 && data.error === "PREMIUM_REQUIRED") {
          if (onRequirePremium) {
            onRequirePremium();
          } else {
            addToast(
              data.message ||
                "Your free trial has ended. Please upgrade to Premium.",
              "error",
            );
          }
        } else {
          addToast(
            data.error || data.message || "Search failed. Please try again.",
            "error",
          );
        }
        return;
      }

      if (Array.isArray(data.results) && data.results.length > 0) {
        setResults(data.results);
        setSubmittedEmptyTerm(null);
      } else {
        setResults([]);
        setSubmittedEmptyTerm(searchTerm);
      }
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      console.error(err);
      if (mySeq === searchSeqRef.current) {
        addToast("Search failed. Please try again.", "error");
      }
    } finally {
      if (mySeq === searchSeqRef.current) {
        isSearchingRef.current = false;
        setIsSearching(false);
      }
    }
  };

  const [addingMap, setAddingMap] = useState<
    Record<string, "idle" | "loading" | "success">
  >({});

  const resolveVideoIdIfNeeded = async (video: any) => {
    let videoId = video.videoId;
    let duration = video.duration || "4:00";
    let seconds = video.seconds || 240;

    const isInvalid =
      !videoId ||
      videoId.length !== 11 ||
      videoId.startsWith("resolve_") ||
      videoId.startsWith("sp_") ||
      videoId.startsWith("it_") ||
      videoId.startsWith("dz_");

    if (isInvalid) {
      try {
        const trackName = video.trackName || video.title || "";
        const artist = video.artist || video.channel || "";
        const res = await fetch(
          `/api/resolve-youtube?trackName=${encodeURIComponent(trackName)}&artist=${encodeURIComponent(artist)}&karaoke=true`,
        );
        if (res.ok) {
          const data = await res.json();
          if (data.videoId) {
            videoId = data.videoId;
            if (data.duration) duration = data.duration;
            if (data.seconds) seconds = data.seconds;
          } else {
            throw new Error(
              "Could not find a playable YouTube match for this song.",
            );
          }
        } else {
          throw new Error(
            "Could not find a playable YouTube match for this song.",
          );
        }
      } catch (e) {
        console.error("Failed to resolve video id:", e);
        throw e;
      }
    }

    return { videoId, duration, seconds };
  };

  const handleAddClick = async (video: any) => {
    if (!isOnline) {
      addToast("Waiting for connection...", "error");
      return;
    }

    setAddingMap((prev) => ({ ...prev, [video.videoId]: "loading" }));

    // Evaluate Limits for Room
    if (currentRoom) {
      const pendingSongsByMe = useAppStore
        .getState()
        .queue.filter(
          (q) =>
            q.status === "pending" &&
            ((userId && q.addedByUserId === userId) ||
              (nickname && q.addedBy === nickname)),
        );
      const maxPendingPerUser = currentRoom?.settings?.maxPendingPerUser ?? 3;
      if (pendingSongsByMe.length >= maxPendingPerUser) {
        addToast(
          `You reached the limit of ${maxPendingPerUser} pending songs. Please wait!`,
          "error",
        );
        setAddingMap((prev) => ({ ...prev, [video.videoId]: "idle" }));
        return;
      }

      const pendingQueue = useAppStore
        .getState()
        .queue.filter((q) => q.status === "pending");
      const maxConsecutivePerUser =
        currentRoom?.settings?.maxConsecutivePerUser ?? 4;

      let consecutiveCount = 0;
      for (let i = pendingQueue.length - 1; i >= 0; i--) {
        if (
          (userId && pendingQueue[i].addedByUserId === userId) ||
          (nickname && pendingQueue[i].addedBy === nickname)
        ) {
          consecutiveCount++;
        } else {
          break;
        }
      }

      if (consecutiveCount >= maxConsecutivePerUser) {
        addToast(
          `You reached the consecutive limit of ${maxConsecutivePerUser} songs. Let someone else play!`,
          "error",
        );
        setAddingMap((prev) => ({ ...prev, [video.videoId]: "idle" }));
        return;
      }
    }

    try {
      let finalTrackName = video.trackName || video.title;
      let finalArtist = video.artist || video.channel || "";
      let finalCoverArt = video.coverArt || video.thumbnail || "";

      const {
        videoId: realVideoId,
        duration: realDuration,
        seconds: realSeconds,
      } = await resolveVideoIdIfNeeded(video);

      const queueId = generateRoomCode(10);
      const qDoc = doc(db, `rooms/${roomId}/queue`, queueId);
      const songTitle = video.title || `${finalTrackName} - ${finalArtist}`;
      await setDoc(qDoc, {
        id: queueId,
        videoId: realVideoId || "",
        title: songTitle,
        thumbnail: finalCoverArt || video.thumbnail || "",
        channel: finalArtist || video.channel || "",
        duration: realDuration || video.duration || "4:00",
        seconds: realSeconds || video.seconds || 240,
        artist: finalArtist || "",
        trackName: finalTrackName || songTitle,
        coverArt: finalCoverArt || video.thumbnail || "",
        addedBy: nickname?.trim() || (isHost ? "Host" : "Guest"),
        addedByUserId: userId || `user_${queueId}`,
        status: "pending",
        addedAt: Date.now(),
        addedAtSongsCompleted: currentRoom?.songsCompleted || 0,
      });

      setAddingMap((prev) => ({ ...prev, [video.videoId]: "success" }));
      setTimeout(() => {
        setAddingMap((prev) => ({ ...prev, [video.videoId]: "idle" }));
      }, 2000);
      addToast(`Added "${songTitle}" to queue`, "success");
    } catch (err) {
      console.error(err);
      addToast("Failed to add song. Please try again.", "error");
      setAddingMap((prev) => ({ ...prev, [video.videoId]: "idle" }));
    }
  };

  return (
    <div
      className={`flex-1 bg-white ${layoutMode === "all" ? "p-4 lg:p-6 border-b lg:border-b-0 border-gray-200 flex flex-col min-h-[400px]" : "flex flex-col"}`}
    >
      {layoutMode !== "recommendations" && (
        <>
          {/* Search form */}
          <div
            ref={searchFormRef}
            className="w-full max-w-[792px] mx-auto shrink-0 z-20 px-2 lg:px-0 relative"
          >
            <form
              onSubmit={handleSearch}
              className="relative flex items-center w-full"
            >
              <input
                type="text"
                disabled={!isOnline}
                placeholder={
                  isOnline ? "Search for songs..." : "Waiting for connection..."
                }
                value={query}
                onFocus={() => {
                  if (!isOnline) return;
                  setShowRecents(true);
                  if (query.trim().length >= 2) {
                    setShowSuggestions(true);
                  }
                }}
                onBlur={() => {
                  setTimeout(() => {
                    setShowRecents(false);
                    setShowSuggestions(false);
                  }, 250);
                }}
                onChange={(e) => {
                  if (!isOnline) return;
                  const val = e.target.value;
                  setQuery(val);
                  setShowRecents(true);
                  if (val.trim().length >= 2) {
                    setShowSuggestions(true);
                  } else {
                    setShowSuggestions(false);
                  }
                }}
                className={`w-full bg-white border-2 border-zinc-200 rounded-full py-2.5 pl-11 pr-[110px] focus:outline-none focus:border-[#ff0000] text-[16px] text-black placeholder:text-gray-500 shadow-sm select-text selection:bg-red-200 selection:text-black ${!isOnline ? "opacity-60 cursor-not-allowed bg-gray-100" : ""}`}
              />
              <Search className="absolute left-4 w-4 h-4 text-gray-400" />
              {query && isOnline && (
                <button
                  type="button"
                  onClick={() => {
                    suggestAbortRef.current?.abort();
                    searchAbortRef.current?.abort();
                    searchSeqRef.current++;
                    isSearchingRef.current = false;
                    setIsSearching(false);
                    setIsFetchingSuggestions(false);
                    setQuery("");
                    setResults([]);
                    setSuggestionsList([]);
                    setSubmittedEmptyTerm(null);
                    setShowSuggestions(false);
                  }}
                  className="absolute right-24 p-1 rounded-full text-gray-400 hover:text-gray-600 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="submit"
                className="absolute right-2 top-1/2 -translate-y-1/2 py-1.5 px-4 bg-[#ff0000] text-white rounded-full font-bold text-xs uppercase tracking-wider hover:bg-[#cc0000] transition-colors flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
                disabled={!isOnline || isSearching}
              >
                {isSearching || isFetchingSuggestions ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  "Search"
                )}
              </button>
            </form>

            {/* Recent Searches Dropdown */}
            {showRecents && recentSearches.length > 0 && !query && (
              <div className="absolute top-full left-2 right-2 lg:left-0 lg:right-0 mt-2 bg-white border-2 border-zinc-200 rounded-2xl shadow-xl overflow-hidden z-30 py-2">
                <div className="px-4 py-2 text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                  Recent Searches
                </div>
                {recentSearches.map((term, i) => (
                  <button
                    key={`recent-${term}-${i}`}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    className="w-full text-left px-4 py-3 hover:bg-gray-50 text-sm font-medium text-gray-700 flex items-center gap-3 transition-colors"
                    onClick={() => {
                      setQuery(term);
                      setShowRecents(false);
                      handleSearch(undefined, term);
                    }}
                  >
                    <Search className="w-4 h-4 text-gray-400" />
                    {term}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Dynamic Results Header & List */}
          {(results.length > 0 || isSearching || (!isSearching && !isFetchingSuggestions && submittedEmptyTerm)) && (
            <div ref={searchResultsRef} className="w-full">
              {results.length > 0 && (
                <div className="flex items-center justify-between mb-4 mt-4 shrink-0 max-w-[792px] mx-auto w-full px-2 lg:px-0">
                  <span className="text-[10px] text-gray-500 font-mono font-medium bg-gray-100 px-2.5 py-1 rounded-full">
                    {results.length} tracks matched
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      dismissSearchResults();
                      setQuery("");
                    }}
                    className="flex items-center gap-1.5 p-1.5 pr-2 rounded-full hover:bg-gray-100 text-gray-500 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                    <span className="text-[10px] font-bold uppercase tracking-wider">
                      Close
                    </span>
                  </button>
                </div>
              )}

              <div className="flex-1 flex flex-col pr-1 overflow-y-auto custom-scrollbar">
                {isSearching && results.length === 0 && (
                  <div className="flex items-center justify-center gap-2.5 py-8 text-xs font-bold text-zinc-500">
                    <Loader2 className="w-4 h-4 animate-spin text-[#ff0000]" />
                    <span>Searching tracks...</span>
                  </div>
                )}

                {!isSearching && !isFetchingSuggestions && submittedEmptyTerm && results.length === 0 && (
                  <div className="max-w-[792px] mx-auto w-full my-4 p-5 rounded-xl bg-zinc-50 border-2 border-zinc-200 text-center">
                    <p className="text-sm font-bold text-black">
                      No songs found for &ldquo;{submittedEmptyTerm}&rdquo;
                    </p>
                    <p className="text-xs text-zinc-500 mt-1">
                      Check your spelling or try searching by song title and artist name.
                    </p>
                  </div>
                )}

                {/* Searched Results List */}
                {results.length > 0 && (
                  <div className={`grid grid-cols-1 md:grid-cols-2 gap-3 pb-6 border-b border-gray-150 mb-8 transition-opacity ${isSearching ? "opacity-60 pointer-events-none" : ""}`}>
                {results.map((video, idx) => {
                  const thumbKey = String(video.videoId || video.id || idx);
                  const displayTitle = formatRecDisplayTitle(video);
                  const subLabel =
                    video.channel ||
                    (video.trackName ? video.artist : "Karaoke");
                  const thumbUrl = video.coverArt || video.thumbnail;
                  const thumbBroken = !thumbUrl || searchThumbErrors[thumbKey];

                  return (
                    <div
                      key={`search-res-${thumbKey}-${idx}`}
                      className={`flex gap-3 p-2 rounded-xl border transition-all cursor-pointer group ${
                        addingMap[video.videoId] === "success"
                          ? "bg-green-50 border-2 border-green-300 hover:border-green-400"
                          : "bg-gray-50 border-2 border-zinc-200 hover:border-[#ff0000]/50"
                      }`}
                      onClick={() => handleAddClick(video)}
                    >
                      <div className="w-28 sm:w-32 h-18 sm:h-20 bg-zinc-900 rounded-lg overflow-hidden shrink-0 relative flex items-center justify-center">
                        {thumbBroken ? (
                          <Music className="w-6 h-6 text-zinc-500" />
                        ) : (
                          <img
                            src={thumbUrl}
                            alt={displayTitle}
                            onError={() =>
                              setSearchThumbErrors((prev) => ({
                                ...prev,
                                [thumbKey]: true,
                              }))
                            }
                            className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity"
                            referrerPolicy="no-referrer"
                          />
                        )}
                        {video.duration && (
                          <div className="absolute bottom-1 right-1 bg-black/80 px-1 py-0.5 text-[10px] rounded text-white font-mono">
                            {video.duration}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col justify-center min-w-0 flex-1">
                        <p
                          className={`text-xs sm:text-sm font-extrabold truncate transition-colors ${
                            addingMap[video.videoId] === "success"
                              ? "text-green-800"
                              : "text-black"
                          }`}
                          title={displayTitle}
                        >
                          {displayTitle}
                        </p>
                        <p className="text-xs text-black font-bold truncate mb-1">
                          {subLabel}
                        </p>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAddClick(video);
                          }}
                          disabled={
                            !isOnline ||
                            addingMap[video.videoId] === "loading" ||
                            addingMap[video.videoId] === "success"
                          }
                          className={`mt-auto px-3 py-1 font-bold text-[10px] uppercase tracking-wider rounded-lg self-start transition-colors whitespace-nowrap shrink-0 ${
                            !isOnline
                              ? "bg-gray-200 text-gray-400 cursor-not-allowed border border-gray-300"
                              : addingMap[video.videoId] === "success"
                                ? "bg-green-600 text-white cursor-default"
                                : addingMap[video.videoId] === "loading"
                                  ? "bg-gray-300 text-gray-500 cursor-not-allowed"
                                  : "bg-[#ff0000] text-white hover:bg-[#cc0000]"
                          }`}
                          title={
                            !isOnline
                              ? "Waiting for connection..."
                              : addingMap[video.videoId] === "success"
                                ? "Added to queue"
                                : "Add song"
                          }
                        >
                          {addingMap[video.videoId] === "success" ? (
                            "✓ Added"
                          ) : addingMap[video.videoId] === "loading" ? (
                            <span className="flex items-center gap-1">
                              <Loader2 className="w-3 h-3 animate-spin" />{" "}
                              Adding...
                            </span>
                          ) : (
                            "+ Add"
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {layoutMode !== "search" && (
        <div className="flex-1 flex flex-col px-[14px] overflow-y-auto custom-scrollbar">
          {/* Algorithmic Recommendations Section */}
          <div className="flex flex-col gap-3 mt-2">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h4 className="text-sm font-display font-black text-black uppercase tracking-wider">
                  Recommendations
                </h4>
                {recContextLabel && (
                  <p className="text-xs font-medium text-zinc-500 mt-0.5 truncate">
                    {recContextLabel}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() =>
                  loadRecommendations(
                    currentSongTitle,
                    currentSongVideoId,
                    true,
                    undefined,
                    selectedVibe,
                  )
                }
                disabled={isRotating || isFetchingRecs}
                className="flex items-center gap-2 px-3.5 py-2 min-h-[38px] bg-gray-50 hover:bg-gray-100 text-black font-bold text-xs uppercase tracking-wider rounded-full border-2 border-zinc-200 transition-all hover:scale-[1.02] active:scale-95 disabled:opacity-50 cursor-pointer shadow-xs whitespace-nowrap shrink-0"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isRotating || isFetchingRecs ? "animate-spin text-[#ff0000]" : ""}`}
                />
                <span>Refresh</span>
              </button>
            </div>

            {/* Interactive Vibe & Genre Filter Strip */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {RECOMMENDATION_VIBES.map((v) => {
                const active = selectedVibe === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      if (selectedVibe !== v.id) {
                        setSelectedVibe(v.id);
                      }
                    }}
                    className={`px-3 py-1.5 min-h-[36px] rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                      active
                        ? "bg-[#ff0000] text-white shadow-xs"
                        : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
                    }`}
                  >
                    {v.label}
                  </button>
                );
              })}
            </div>

            {/* Recommendations grid — show skeletons only on initial empty load; keep cards softly dimmed on Refresh/Filter switch */}
            {isFetchingRecs && suggestedSongs.length === 0 ? (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5 pb-8">
                {Array.from({ length: 15 }).map((_, index) => (
                  <div
                    key={`skeleton-${index}`}
                    className="bg-gray-50 p-2.5 rounded-xl border-2 border-zinc-200 animate-pulse flex flex-col justify-between aspect-[4/5]"
                  >
                    <div className="aspect-video w-full rounded-lg bg-gray-200 mb-2 shrink-0 animate-pulse" />
                    <div className="space-y-2 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="h-3 bg-gray-200 rounded w-5/6 mb-1.5 animate-pulse" />
                        <div className="h-3 bg-gray-200 rounded w-2/3 animate-pulse" />
                      </div>
                      <div className="flex items-center justify-between gap-1 mt-auto pt-2">
                        <div className="h-2 bg-gray-200 rounded w-1/2 animate-pulse" />
                        <div className="h-4 bg-gray-200 rounded w-1/4 animate-pulse" />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : suggestedSongs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 px-4 text-center bg-zinc-50 rounded-2xl border border-zinc-200 mb-8">
                <Music className="w-8 h-8 text-zinc-400 mb-2" />
                <p className="text-sm font-bold text-zinc-800 mb-1">
                  No matching tracks found for this filter
                </p>
                <p className="text-xs text-zinc-500 mb-4">
                  Try refreshing or switching back to personalized recommendations.
                </p>
                <button
                  type="button"
                  onClick={() => setSelectedVibe("for_you")}
                  className="px-4 py-2 min-h-[38px] bg-[#ff0000] text-white rounded-full text-xs font-bold uppercase tracking-wider hover:bg-[#cc0000] transition-colors cursor-pointer"
                >
                  Show For You
                </button>
              </div>
            ) : (
              <motion.div
                layout
                className={`grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5 pb-8 transition-opacity duration-200 ${
                  isFetchingRecs ? "opacity-60 pointer-events-none" : "opacity-100"
                }`}
              >
                {(() => {
                  const filtered = suggestedSongs.filter((song) => {
                    if (
                      currentSongVideoId &&
                      song.videoId === currentSongVideoId
                    )
                      return false;
                    if (
                      currentSongTitle &&
                      isSameSongTitle(song.title, currentSongTitle)
                    )
                      return false;
                    return true;
                  });

                  const unique: typeof suggestedSongs = [];
                  for (const song of filtered) {
                    const isDuplicate = unique.some((u) =>
                      isSameSongTitle(u.title, song.title),
                    );
                    if (!isDuplicate) {
                      unique.push(song);
                    }
                  }
                  return unique;
                })().map((song, idx) => {
                  const displayTitle = formatRecDisplayTitle(song);
                  const thumbSrc = (song as any).coverArt || song.thumbnail;
                  const showFallbackThumb = !thumbSrc || thumbErrors[song.videoId];
                  return (
                  <motion.div
                    key={`rec-song-${song.videoId || (song as any).id || "rec"}-${idx}`}
                    initial={{ opacity: 0, scale: 0.97 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{
                      duration: 0.2,
                      delay: Math.min(idx * 0.012, 0.15),
                    }}
                    className={`flex flex-col justify-between p-2.5 rounded-xl border transition-all cursor-pointer group ${
                      addingMap[song.videoId] === "success"
                        ? "bg-green-50 border-2 border-green-300 hover:border-green-400 font-medium"
                        : "bg-gray-50 border-2 border-zinc-200 hover:border-[#ff0000]/40 hover:bg-white hover:shadow-md"
                    }`}
                    onClick={() => handleAddClick(song)}
                  >
                    {/* Thumbnail */}
                    <div className="relative aspect-video w-full rounded-lg overflow-hidden bg-zinc-900 mb-2 shrink-0 flex items-center justify-center">
                      {showFallbackThumb ? (
                        <Music className="w-7 h-7 text-zinc-500" />
                      ) : (
                        <img
                          src={thumbSrc}
                          alt={displayTitle}
                          className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setThumbErrors((prev) => ({
                              ...prev,
                              [song.videoId]: true,
                            }))
                          }
                        />
                      )}
                      {song.duration && (
                        <div className="absolute bottom-1 right-1 bg-black/85 px-1.5 py-0.5 text-[10px] rounded text-white font-mono font-bold leading-none">
                          {song.duration}
                        </div>
                      )}
                    </div>

                    {/* Content */}
                    <div className="flex flex-col justify-between min-w-0 flex-1">
                      <p
                        className={`text-xs sm:text-sm font-black leading-snug mb-1.5 line-clamp-2 transition-colors ${
                          addingMap[song.videoId] === "success"
                            ? "text-green-800"
                            : "text-black group-hover:text-[#ff0000]"
                        }`}
                        title={displayTitle}
                      >
                        {displayTitle}
                      </p>
                      <div className="flex items-center justify-between gap-1.5 mt-auto pt-1">
                        <span className="text-[11px] text-zinc-600 font-semibold truncate min-w-0">
                          {song.channel}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAddClick(song);
                          }}
                          disabled={
                            !isOnline ||
                            addingMap[song.videoId] === "loading" ||
                            addingMap[song.videoId] === "success"
                          }
                          className={`px-2 py-1 min-h-[30px] rounded-md text-[10px] uppercase font-bold tracking-wider whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                            !isOnline
                              ? "bg-gray-200 text-gray-400 cursor-not-allowed border border-gray-300"
                              : addingMap[song.videoId] === "success"
                                ? "bg-green-600 text-white cursor-default shadow-sm"
                                : addingMap[song.videoId] === "loading"
                                  ? "bg-gray-300 text-gray-500 cursor-not-allowed"
                                  : "bg-red-50 text-red-700 border border-[#ff0000]/70 hover:bg-[#ff0000] hover:text-white hover:border-[#ff0000]"
                          }`}
                          title={
                            !isOnline
                              ? "Waiting for connection..."
                              : addingMap[song.videoId] === "success"
                                ? "Added to queue"
                                : "Add to queue"
                          }
                        >
                          {addingMap[song.videoId] === "success" ? (
                            "✓ Added"
                          ) : addingMap[song.videoId] === "loading" ? (
                            <span className="flex items-center gap-1">
                              <Loader2 className="w-3 h-3 animate-spin" />{" "}
                              Adding
                            </span>
                          ) : (
                            "+ Add"
                          )}
                        </button>
                      </div>
                    </div>
                  </motion.div>
                  );
                })}
              </motion.div>
            )}
          </div>
        </div>
      )}

    </div>
  );
}
