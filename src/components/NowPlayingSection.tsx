import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ThumbsUp, ThumbsDown, Music } from 'lucide-react';
import { doc, getDoc, setDoc, updateDoc, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAppStore } from '../store';

export default function NowPlayingSection({ roomId }: { roomId: string }) {
  const { queue, playbackState, userId } = useAppStore();
  const nowPlaying = (playbackState?.currentQueueItemId ? queue.find(q => q.id === playbackState.currentQueueItemId) : null) ||
                     queue.find(q => q.status === 'playing') ||
                     (playbackState?.currentVideoId ? (queue.find(q => q.videoId === playbackState.currentVideoId && q.status !== 'played') || queue.find(q => q.videoId === playbackState.currentVideoId)) : null);
  
  const [likes, setLikes] = useState<string[]>([]);
  const [dislikes, setDislikes] = useState<string[]>([]);
  const [isLiking, setIsLiking] = useState(false);
  const [isDisliking, setIsDisliking] = useState(false);

  useEffect(() => {
    if (!roomId || !nowPlaying?.videoId) {
      setLikes([]);
      setDislikes([]);
      return;
    }

    const ratingRef = doc(db, `global_ratings`, nowPlaying.videoId);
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
  }, [roomId, nowPlaying?.videoId]);

  if (!nowPlaying) {
    return (
      <div className="w-full h-20 shrink-0 bg-[#ff0000] rounded-none p-4 flex items-center justify-between shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 bg-white/20 rounded-2xl flex items-center justify-center text-white/80">
            <Music className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <p className="text-[10px] font-bold text-white/80 uppercase tracking-widest leading-none mb-1">NOW PLAYING</p>
            <p className="text-xs font-bold text-white">No song is playing right now</p>
          </div>
        </div>
      </div>
    );
  }

  const hasLiked = likes.includes(userId);
  const hasDisliked = dislikes.includes(userId);

  const handleVote = async (isLike: boolean) => {
    if (!roomId || !nowPlaying.videoId) return;
    
    if (isLike) setIsLiking(true);
    else setIsDisliking(true);

    try {
      const ratingRef = doc(db, `global_ratings`, nowPlaying.videoId);
      const docSnap = await getDoc(ratingRef);

      if (!docSnap.exists()) {
        await setDoc(ratingRef, {
          videoId: nowPlaying.videoId,
          title: nowPlaying.title,
          thumbnail: (nowPlaying.coverArt || nowPlaying.thumbnail) || '',
          channel: nowPlaying.channel || '',
          duration: nowPlaying.duration || '',
          seconds: nowPlaying.seconds || 0,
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
            newLikes = newLikes.filter(id => id !== userId);
          } else {
            newLikes.push(userId);
            newDislikes = newDislikes.filter(id => id !== userId);
          }
        } else {
          if (newDislikes.includes(userId)) {
            newDislikes = newDislikes.filter(id => id !== userId);
          } else {
            newDislikes.push(userId);
            newLikes = newLikes.filter(id => id !== userId);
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

  return (
    <div className="w-full h-20 shrink-0 bg-[#ff0000] rounded-none p-4 flex items-center justify-between shadow-sm relative overflow-hidden">
      <div className="flex items-center gap-4 min-w-0 flex-1 pr-4">
        {/* Thumbnail */}
        <div className="relative w-16 h-10 bg-black rounded-lg overflow-hidden shrink-0 border border-white/20 shadow-xs">
          {(nowPlaying.coverArt || nowPlaying.thumbnail) ? (
            <img src={(nowPlaying.coverArt || nowPlaying.thumbnail)} alt={nowPlaying.title || (nowPlaying.trackName ? `${nowPlaying.trackName} - ${nowPlaying.artist}` : "Song")} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full bg-white/20 flex items-center justify-center">
              <Music className="w-4 h-4 text-white" />
            </div>
          )}
        </div>

        {/* Title & Sliding Animation */}
        <div className="flex flex-col min-w-0 flex-1 justify-center">
          <p className="text-[9px] font-black text-white/80 uppercase tracking-wider leading-none mb-1">
            NOW PLAYING
          </p>
          <div className="overflow-hidden whitespace-nowrap w-full relative h-6">
            <motion.div
              className="inline-block whitespace-nowrap animate-marquee"
              animate={{ x: ["0%", "-50%"] }}
              transition={{ ease: "linear", duration: 15, repeat: Infinity }}
            >
              <span className="text-base sm:text-lg font-black text-white pr-10">{nowPlaying.title || (nowPlaying.trackName ? `${nowPlaying.trackName} - ${nowPlaying.artist}` : "Unknown Song")}</span>
              <span className="text-base sm:text-lg font-black text-white pr-10">{nowPlaying.title || (nowPlaying.trackName ? `${nowPlaying.trackName} - ${nowPlaying.artist}` : "Unknown Song")}</span>
            </motion.div>
          </div>
          <p className="text-xs text-white/90 truncate leading-none mt-0.5">
            Added by <span className="font-extrabold text-white">{nowPlaying.addedBy}</span>
          </p>
        </div>
      </div>

      {/* Like / Dislike Icons on the Right */}
      <div className="flex items-center gap-2 shrink-0 border-l border-white/20 pl-4">
        <button
          onClick={() => handleVote(true)}
          disabled={isLiking}
          className={`min-w-[3.5rem] px-3 h-10 flex items-center justify-center rounded-full transition-colors gap-1 cursor-pointer ${
            hasLiked 
              ? 'bg-white text-[#ff0000]' 
              : 'hover:bg-white/20 text-white/80 hover:text-white'
          }`}
          title="Like"
        >
          <ThumbsUp className={`w-4 h-4 shrink-0 ${hasLiked ? 'fill-[#ff0000]' : ''}`} />
          <span className="text-xs font-black">{likes.length}</span>
        </button>

        <button
          onClick={() => handleVote(false)}
          disabled={isDisliking}
          className={`min-w-[3.5rem] px-3 h-10 flex items-center justify-center rounded-full transition-colors gap-1 cursor-pointer ${
            hasDisliked 
              ? 'bg-black/50 text-white' 
              : 'hover:bg-black/20 text-white/80 hover:text-white'
          }`}
          title="Dislike"
        >
          <ThumbsDown className={`w-4 h-4 shrink-0 ${hasDisliked ? 'fill-white' : ''}`} />
          <span className="text-xs font-black">{dislikes.length}</span>
        </button>
      </div>
    </div>
  );
}
