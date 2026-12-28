import React, { useState, useEffect } from "react";
import { useAppStore } from "../store";
import {
  doc,
  deleteDoc,
  updateDoc,
  collection,
  query,
  orderBy,
  limit,
  onSnapshot,
  setDoc,
} from "firebase/firestore";
import { db } from "../lib/firebase";
import {
  Trash2,
  Bell,
  Music,
  Flame,
  Heart,
  Loader2,
  X,
  Play,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

export default function SharedQueue({ roomId }: { roomId: string }) {
  const {
    queue,
    isHost,
    currentRoom,
    playbackState,
    userId,
    nickname,
    addToast,
    isOnline,
  } = useAppStore();

  const activeQueue = queue.filter(
    (q) => q.status === "pending" && !q.isPlaceholder,
  );
  const queueHistory = queue
    .filter((q) => q.status === "played" && !q.isPlaceholder)
    .sort(
      (a, b) =>
        (b.playedAt || b.addedAt || b.createdAt || 0) -
        (a.playedAt || a.addedAt || a.createdAt || 0),
    )
    .slice(0, 15);
  const nowPlaying =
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

  const [trendingSongs, setTrendingSongs] = useState<any[]>([]);
  const [addingMap, setAddingMap] = useState<Record<string, boolean>>({});
  const [deleteConfirmItem, setDeleteConfirmItem] = useState<{
    id: string;
    title: string;
  } | null>(null);

  // Real-time subscription to actual liked songs across all rooms and users (Top 20 by real likes)
  useEffect(() => {
    if (!roomId) {
      setTrendingSongs([]);
      return;
    }
    const q = query(collection(db, "global_ratings"), orderBy("score", "desc"), limit(30));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((docSnap) => {
          const data = docSnap.data() as any;
          const likesArr = Array.isArray(data.likes) ? data.likes : [];
          const dislikesArr = Array.isArray(data.dislikes) ? data.dislikes : [];
          const likesCount =
            likesArr.length ||
            (typeof data.likesCount === "number" ? data.likesCount : 0);
          return {
            ...data,
            id: docSnap.id,
            videoId: data.videoId || docSnap.id,
            likesCount: likesCount,
            likes: likesArr,
            dislikes: dislikesArr,
            score: data.score ?? likesArr.length - dislikesArr.length,
          };
        });

        const actualLikedSongs = docs.filter((s) => (s.likesCount || 0) > 0);
        actualLikedSongs.sort(
          (a, b) => (b.likesCount ?? 0) - (a.likesCount ?? 0),
        );

        setTrendingSongs(actualLikedSongs.slice(0, 20));
      },
      (error) => {
        console.error(
          "Error fetching global ratings for trending songs:",
          error,
        );
        setTrendingSongs([]);
      },
    );
    return () => unsub();
  }, [roomId]);

  const handleNotifySinger = async (addedByUserId: string) => {
    if (!roomId || !isHost || !addedByUserId) return;
    try {
      await updateDoc(doc(db, `rooms/${roomId}`), {
        notifyUserId: addedByUserId,
        notifyTimestamp: Date.now(),
      });
      addToast("Singer notified!", "success");
    } catch (err) {
      console.error(err);
    }
  };

  const handleRemove = async (queueId: string) => {
    try {
      await deleteDoc(doc(db, `rooms/${roomId}/queue`, queueId));
      addToast("Song removed from queue", "success");
    } catch (error) {
      console.error(error);
      addToast("Failed to remove song", "error");
    }
  };

  const handlePlayNow = async (item: any) => {
    if (!isHost) return;
    try {
      const playingSongs = queue.filter((q) => q.status === "playing");
      for (const pSong of playingSongs) {
        await updateDoc(doc(db, `rooms/${roomId}/queue`, pSong.id), {
          status: "played",
          playedAt: Date.now(),
        }).catch(console.error);
      }
      await updateDoc(doc(db, `rooms/${roomId}/queue`, item.id), {
        status: "playing",
      }).catch(console.error);
      await setDoc(
        doc(db, `rooms/${roomId}/playbackState`, "current"),
        {
          currentVideoId: item.videoId,
          currentQueueItemId: item.id,
          currentPlaybackTime: 0,
          isPlaying: true,
          updatedAt: Date.now(),
        },
        { merge: true },
      ).catch(console.error);
      addToast("Playing song now!", "success");
    } catch (err) {
      console.error("Failed to play song now:", err);
      addToast("Failed to play song", "error");
    }
  };

  const resolveVideoIdIfNeeded = async (video: any) => {
    let videoId = video.videoId || video.id;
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
      const trackName = video.trackName || video.title || "";
      const artist = video.artist || video.channel || "";
      const res = await fetch(
        `/api/resolve-youtube?trackName=${encodeURIComponent(trackName)}&artist=${encodeURIComponent(artist)}&karaoke=true`,
      );
      if (!res.ok) {
        throw new Error("Could not find a playable YouTube match for this song.");
      }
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
    }
    return { ...video, videoId, duration, seconds };
  };

  const handleAddPopularClick = async (rawSong: any) => {
    if (!isOnline) {
      addToast("Waiting for connection...", "error");
      return;
    }
    if (!rawSong) return;

    const key = rawSong.videoId || rawSong.id;
    setAddingMap((prev) => ({ ...prev, [key]: true }));

    try {
      const song = await resolveVideoIdIfNeeded(rawSong);
      const videoId = song.videoId || song.id;

      if (currentRoom) {
        const currentQueue = useAppStore.getState().queue;
        const pendingSongsByMe = currentQueue.filter(
          (q) =>
            q.status === "pending" &&
            ((userId && q.addedByUserId === userId) ||
              (nickname && q.addedBy === nickname)),
        );
        const maxPendingPerUser = currentRoom.settings.maxPendingPerUser ?? 3;
        if (pendingSongsByMe.length >= maxPendingPerUser) {
          addToast(
            `You reached the limit of ${maxPendingPerUser} pending songs. Please wait!`,
            "error",
          );
          return;
        }

        const pendingQueue = currentQueue.filter((q) => q.status === "pending");
        const maxConsecutivePerUser =
          currentRoom.settings.maxConsecutivePerUser ?? 4;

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
          return;
        }

        if (!currentRoom.settings.allowDuplicates) {
          const isDuplicate = currentQueue.some(
            (q) =>
              q.videoId === videoId &&
              (q.status === "pending" || q.status === "playing"),
          );
          if (isDuplicate) {
            addToast("This song is already in the queue!", "error");
            return;
          }
        }
      }

      const finalTrackName = song.trackName || song.title;
      const finalArtist = song.artist || song.channel || "";
      const finalCoverArt = song.coverArt || song.thumbnail || "";
      const songTitle = song.title || `${finalTrackName} - ${finalArtist}`;

      const queueId = Math.random().toString(36).substring(2, 12);
      const qDoc = doc(db, `rooms/${roomId}/queue`, queueId);
      await setDoc(qDoc, {
        id: queueId,
        videoId,
        title: songTitle,
        thumbnail: finalCoverArt || song.thumbnail || "",
        channel: finalArtist || song.channel || "",
        duration: song.duration || "4:00",
        seconds: song.seconds || 240,
        artist: finalArtist,
        trackName: finalTrackName,
        coverArt: finalCoverArt,
        addedBy: nickname?.trim() || (isHost ? "Host" : "Guest"),
        addedByUserId: userId || `user_${queueId}`,
        status: "pending",
        addedAt: Date.now(),
        addedAtSongsCompleted: currentRoom?.songsCompleted || 0,
      });

      addToast(`Added "${songTitle}" to queue`, "success");
    } catch (err: any) {
      console.error(err);
      addToast(err?.message || "Failed to add song. Please try again.", "error");
    } finally {
      setAddingMap((prev) => ({ ...prev, [key]: false }));
    }
  };

  return (
    <div className="flex flex-col border-b border-gray-200 bg-white">
      <div className="px-4 py-2 bg-gray-50/50 flex items-center justify-between shrink-0 border-b border-gray-200">
        <span className="text-xs font-bold uppercase tracking-widest text-[#ff0000]">
          SHARED QUEUE
        </span>
        <span className="text-[10px] text-gray-500 font-bold">
          {(nowPlaying ? 1 : 0) + activeQueue.length}{" "}
          {(nowPlaying ? 1 : 0) + activeQueue.length === 1 ? "SONG" : "SONGS"}
        </span>
      </div>

      <div className="px-4 py-4 space-y-2">
        {/* Now Playing as #1 */}
        {nowPlaying && (
          <div className="p-2.5 rounded-xl flex gap-3 items-center transition-all bg-red-50/70 border-2 border-red-200 hover:border-red-300 relative overflow-hidden shadow-xs">
            <div className="relative w-16 h-10 bg-black rounded overflow-hidden shrink-0 border border-red-200 shadow-xs">
              {nowPlaying.coverArt || nowPlaying.thumbnail ? (
                <img
                  src={nowPlaying.coverArt || nowPlaying.thumbnail}
                  alt={
                    nowPlaying.trackName
                      ? `${nowPlaying.trackName} - ${nowPlaying.artist}`
                      : nowPlaying.title
                  }
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-red-100 flex items-center justify-center">
                  <Music className="w-4 h-4 text-red-500" />
                </div>
              )}
              <div className="absolute top-0.5 left-0.5 px-1 py-0.5 bg-[#ff0000] text-[8px] font-black text-white rounded scale-90 origin-top-left shadow-xs">
                #1
              </div>
              <div className="absolute bottom-0.5 right-0.5 px-1 py-0.5 bg-black/80 backdrop-blur-xs text-[7px] font-black text-white rounded scale-90 origin-bottom-right uppercase tracking-wider flex items-center gap-0.5">
                <span className="w-1 h-1 bg-red-500 rounded-full animate-ping" />
                LIVE
              </div>
            </div>
            <div className="flex-1 min-w-0 pr-2">
              <div className="flex items-center gap-1.5 mb-0.5">
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#ff0000] text-white text-[8px] font-black uppercase tracking-wider rounded">
                  <span className="w-1 h-1 bg-white rounded-full animate-pulse" />
                  Now Playing
                </span>
              </div>
              <p className="text-xs font-black text-black truncate">
                {nowPlaying.title ||
                  (nowPlaying.trackName
                    ? `${nowPlaying.trackName} - ${nowPlaying.artist}`
                    : "Song")}
              </p>
              <p className="text-[10px] truncate font-bold text-[#ff0000]">
                Added by {nowPlaying.addedBy || "Host"}
              </p>
            </div>
          </div>
        )}

        {activeQueue.map((item, index) => {
          const positionNumber = (nowPlaying ? 2 : 1) + index;
          return (
            <div
              key={`pending-queue-item-${item.id || index}-${index}`}
              className="p-2 rounded flex gap-3 items-center transition-all group relative overflow-hidden shadow-sm bg-white border-2 border-zinc-200 hover:border-zinc-300"
            >
              <div className="relative w-16 h-10 bg-black rounded overflow-hidden shrink-0 border border-gray-100 shadow-sm">
                {item.thumbnail ? (
                  <img
                    src={item.coverArt || item.thumbnail}
                    alt={
                      item.trackName
                        ? `${item.trackName} - ${item.artist}`
                        : item.title
                    }
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gray-100 flex items-center justify-center">
                    <Music className="w-4 h-4 text-gray-400" />
                  </div>
                )}
                <div className="absolute top-0.5 left-0.5 px-1 py-0.5 bg-black/75 backdrop-blur-[1px] text-[8px] font-extrabold text-white rounded scale-90 origin-top-left">
                  #{positionNumber}
                </div>
              </div>
              <div className="flex-1 min-w-0 pr-6">
                <p className="text-xs font-bold text-black truncate flex items-center gap-1.5">
                  <span>
                    {item.title ||
                      (item.trackName
                        ? `${item.trackName} - ${item.artist}`
                        : "Song")}
                  </span>
                </p>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <p className="text-[10px] truncate font-medium text-zinc-500">
                    Added by {item.addedBy}
                  </p>
                </div>
              </div>
              <div className="absolute right-2 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 bg-white/95 px-1.5 py-0.5 rounded-lg border border-zinc-200 shadow-xs backdrop-blur-xs">
                {isHost && (
                  <button
                    onClick={() => handlePlayNow(item)}
                    title="Play Now"
                    className="p-1 text-green-600 hover:bg-green-600/10 rounded transition-all cursor-pointer flex items-center gap-1 text-[10px]"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                  </button>
                )}
                {isHost && item.addedByUserId && (
                  <button
                    onClick={() => handleNotifySinger(item.addedByUserId)}
                    title="Notify Singer"
                    className="p-1 text-blue-500 hover:bg-blue-500/10 rounded transition-all cursor-pointer"
                  >
                    <Bell className="w-3.5 h-3.5" />
                  </button>
                )}
                {(isHost || item.addedByUserId === userId) && (
                  <button
                    onClick={() =>
                      setDeleteConfirmItem({ id: item.id, title: item.title })
                    }
                    title="Remove Item"
                    className="p-1 text-[#ff0000] hover:bg-[#ff0000]/10 rounded transition-all cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {!nowPlaying && activeQueue.length === 0 && (
          <div className="text-center py-8 text-gray-400 text-xs font-bold uppercase tracking-widest">
            Queue is empty
          </div>
        )}

        {/* Trending Songs Section (Top 20 by Global Likes) */}
          <div className="mt-6 pt-4 border-t border-zinc-200">
            <div className="flex items-center justify-between mb-3 px-1">
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-[#ff0000]" />
                <span className="text-xs font-black uppercase tracking-wider text-black">
                  Trending Songs
                </span>
              </div>
              {trendingSongs.length > 0 && (
                <span className="text-[9px] font-black uppercase tracking-wider bg-red-50 text-[#ff0000] border border-red-200 px-2 py-0.5 rounded-full">
                  Top {trendingSongs.length} Global Likes
                </span>
              )}
            </div>
            {trendingSongs.length === 0 ? (
              <div className="p-4 bg-gray-50/80 border border-dashed border-zinc-200 rounded-xl text-center flex flex-col items-center justify-center">
                <Heart className="w-5 h-5 text-red-400 mb-1" />
                <p className="text-[11px] font-black text-zinc-700">
                  No trending songs yet
                </p>
                <p className="text-[10px] text-zinc-500 mt-0.5">
                  Like songs during playback to rank them on the global trending
                  list!
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1 custom-scrollbar">
                {trendingSongs.map((song, idx) => {
                  const likesCount =
                    song.likesCount ??
                    (Array.isArray(song.likes) ? song.likes.length : 0);
                  const songVideoId = song.videoId || song.id;
                  const isAlreadyQueued = songVideoId
                    ? queue.some(
                        (q) =>
                          q.videoId === songVideoId &&
                          (q.status === "pending" || q.status === "playing"),
                      )
                    : false;
                  const isAdding = songVideoId ? addingMap[songVideoId] : false;

                  const rankBadgeClass =
                    idx === 0
                      ? "bg-amber-400 text-black border-amber-500 font-black shadow-2xs"
                      : idx === 1
                        ? "bg-slate-300 text-slate-900 border-slate-400 font-black"
                        : idx === 2
                          ? "bg-amber-700 text-white border-amber-800 font-black"
                          : "bg-zinc-100 text-zinc-600 border-zinc-200 font-bold";

                  return (
                    <div
                      key={`trending-${songVideoId || song.id || idx}-${idx}`}
                      className="p-2 bg-gray-50/80 hover:bg-zinc-100/60 border border-zinc-200 rounded-xl flex gap-3 items-center transition-all group relative overflow-hidden"
                    >
                      <span
                        className={`text-[10px] w-6 h-6 rounded-full flex items-center justify-center border shrink-0 ${rankBadgeClass}`}
                      >
                        #{idx + 1}
                      </span>
                      <div className="relative w-12 h-8 bg-black rounded overflow-hidden shrink-0 border border-zinc-150 shadow-xs">
                        {song.thumbnail ? (
                          <img
                            src={song.thumbnail}
                            alt={song.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full bg-zinc-100 flex items-center justify-center">
                            <Music className="w-3 h-3 text-zinc-400" />
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0 pr-2">
                        <p
                          className="text-[11px] font-black text-black truncate"
                          title={song.title}
                        >
                          {song.title}
                        </p>
                        <p className="text-[10px] text-gray-800 flex items-center gap-2 font-bold mt-0.5">
                          <span className="text-red-600 flex items-center gap-1">
                            <Heart className="w-2.5 h-2.5 fill-red-500 text-red-500 inline" />
                            {likesCount} {likesCount === 1 ? "Like" : "Likes"}
                          </span>
                          {song.duration && (
                            <span className="text-zinc-400 font-mono text-[9px]">
                              • {song.duration}
                            </span>
                          )}
                        </p>
                      </div>
                      <button
                        onClick={() => handleAddPopularClick(song)}
                        disabled={!isOnline || isAlreadyQueued || isAdding}
                        className={`px-2.5 py-1 text-[9px] font-black uppercase tracking-wider rounded-lg transition-all ${
                          !isOnline
                            ? "bg-zinc-200 text-zinc-400 cursor-not-allowed border border-zinc-300"
                            : isAlreadyQueued
                              ? "bg-zinc-150 text-zinc-400 border border-zinc-200 cursor-not-allowed"
                              : isAdding
                                ? "bg-zinc-200 text-zinc-500 cursor-not-allowed"
                                : "bg-[#ff0000] hover:bg-[#cc0000] text-white shadow-xs cursor-pointer active:scale-95"
                        }`}
                        title={
                          !isOnline
                            ? "Waiting for connection..."
                            : "Add to queue"
                        }
                      >
                        {isAlreadyQueued ? (
                          "Queued"
                        ) : isAdding ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          "+ Add"
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

        <div className="mt-6 pt-4 border-t border-zinc-200">
          <div className="flex items-center gap-2 mb-3 px-1">
            <span className="text-xs font-black uppercase tracking-wider text-black">
              Queue History
            </span>
          </div>
          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {queueHistory.length === 0 && (
              <div className="text-center py-4 text-gray-400 text-[10px] font-bold uppercase tracking-widest">
                No queue history yet
              </div>
            )}
            {queueHistory.map((song, idx) => (
              <div
                key={`history-${song.id || song.videoId || idx}-${idx}`}
                className="p-2 bg-gray-50/80 border border-zinc-200 rounded-xl flex gap-3 items-center"
              >
                <div className="relative w-12 h-8 bg-black rounded overflow-hidden shrink-0 border border-zinc-150 shadow-xs">
                  {song.thumbnail ? (
                    <img
                      src={song.thumbnail}
                      alt={song.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover opacity-70"
                    />
                  ) : (
                    <div className="w-full h-full bg-zinc-100 flex items-center justify-center">
                      <Music className="w-3 h-3 text-zinc-400" />
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0 pr-2">
                  <p
                    className="text-[11px] font-black text-gray-500 truncate"
                    title={song.title}
                  >
                    {song.title}
                  </p>
                  <p className="text-[10px] text-gray-400 font-bold mt-0.5">
                    Played
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {deleteConfirmItem && (
          <div
            key="delete-confirm-modal"
            className="fixed inset-0 bg-black/60 backdrop-blur-md flex items-center justify-center p-4 z-[99999]"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl relative border border-gray-100 flex flex-col items-center text-center"
            >
              <button
                onClick={() => setDeleteConfirmItem(null)}
                className="absolute top-4 right-4 p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-all cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="w-12 h-12 bg-red-50 rounded-full flex items-center justify-center mb-4 text-[#ff0000]">
                <Trash2 className="w-6 h-6" />
              </div>

              <h3 className="text-lg font-black uppercase tracking-tight text-gray-900 mb-2 font-display">
                Remove Song?
              </h3>

              <p className="text-xs text-gray-500 mb-6 px-2">
                Are you sure you want to remove{" "}
                <span className="font-bold text-gray-800">
                  "{deleteConfirmItem.title}"
                </span>{" "}
                from the queue?
              </p>

              <div className="flex w-full gap-3">
                <button
                  onClick={() => setDeleteConfirmItem(null)}
                  className="flex-1 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={async () => {
                    const id = deleteConfirmItem.id;
                    setDeleteConfirmItem(null);
                    await handleRemove(id);
                  }}
                  className="flex-1 py-3 bg-[#ff0000] hover:bg-[#d60000] text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-md active:scale-[0.98] cursor-pointer"
                >
                  Delete
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
}
