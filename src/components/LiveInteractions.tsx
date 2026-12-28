import React, { useState, useEffect, useRef } from 'react';
import { collection, doc, addDoc, updateDoc, query, orderBy, limit, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAppStore } from '../store';
import { LiveComment, LiveReaction } from '../lib/types';
import { Send, MessageSquare, Flame, Heart, HeartOff, Sparkles, ThumbsUp, PartyPopper, Smile, Radio, User } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// Maps reaction identifier to actual render properties
export const REACTION_TYPES: Record<string, { emoji: string; label: string; color: string; bg: string; code: string }> = {
  love: { emoji: '❤️', label: 'Love', color: 'text-red-500', bg: 'bg-red-50 hover:bg-red-100 border-red-200 text-red-600', code: '2764' },
  fire: { emoji: '🔥', label: 'Fire', color: 'text-orange-500', bg: 'bg-orange-50 hover:bg-orange-100 border-orange-200 text-orange-600', code: '1f525' },
  haha: { emoji: '😂', label: 'Haha', color: 'text-yellow-500', bg: 'bg-yellow-50 hover:bg-yellow-100 border-yellow-200 text-yellow-600', code: '1f602' },
  party: { emoji: '🎉', label: 'Party', color: 'text-purple-500', bg: 'bg-purple-50 hover:bg-purple-100 border-purple-200 text-purple-600', code: '1f389' },
  whoa: { emoji: '😮', label: 'Whoa', color: 'text-yellow-500', bg: 'bg-yellow-50 hover:bg-yellow-100 border-yellow-200 text-yellow-600', code: '1f62e' },
  clap: { emoji: '👏', label: 'Clap', color: 'text-indigo-500', bg: 'bg-indigo-50 hover:bg-indigo-100 border-indigo-200 text-indigo-600', code: '1f44f' },
  like: { emoji: '👍', label: 'Like', color: 'text-blue-500', bg: 'bg-blue-50 hover:bg-blue-100 border-blue-200 text-blue-600', code: '1f44d' }
};

const getTwemojiUrl = (code: string) => `https://cdnjs.cloudflare.com/ajax/libs/twemoji/14.0.2/svg/${code}.svg`;

interface LiveInteractionsPanelProps {
  roomId: string;
  isSidebar?: boolean;
  hideReactions?: boolean;
  hostAvatar?: string;
}

/**
 * 1. LIVE INTERACTIVE PANEL (Sidebar & Mobile)
 * Allows guests/host to view comments, post new comments, and trigger floating reactions.
 */
export function LiveInteractionsPanel({ roomId, isSidebar = false, hideReactions = false, hostAvatar }: LiveInteractionsPanelProps) {
  const { nickname, isHost, avatarUrl, participants, userId } = useAppStore();
  const [activeReactionCommentId, setActiveReactionCommentId] = useState<string | null>(null);
  const [comments, setComments] = useState<LiveComment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [sending, setSending] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Sync Live Comments
  useEffect(() => {
    if (!roomId) return;
    const cQuery = query(
      collection(db, `rooms/${roomId}/comments`),
      orderBy('createdAt', 'asc'),
      limit(50)
    );

    const unsub = onSnapshot(cQuery, (snapshot) => {
      const list: LiveComment[] = [];
      snapshot.forEach((snap) => {
        list.push({ id: snap.id, ...snap.data() } as LiveComment);
      });
      setComments(list);
    }, (error) => {
      console.log("[LiveChat] Comments snapshot info:", error.message || error);
    });

    return () => unsub();
  }, [roomId]);

  // Autoscroll comments when new ones arrive
  useEffect(() => {
    if (chatEndRef.current?.parentElement) {
      chatEndRef.current.parentElement.scrollTo({
        top: chatEndRef.current.parentElement.scrollHeight,
        behavior: 'smooth'
      });
    }
  }, [comments]);

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim() || sending) return;

    setSending(true);
    try {
      const cCollection = collection(db, `rooms/${roomId}/comments`);
      await addDoc(cCollection, {
        senderId: userId || '',
        senderName: nickname || 'Anonymous',
        text: newComment.trim(),
        createdAt: Date.now(),
        role: isHost ? 'host' : 'guest',
        avatarUrl: avatarUrl || ''
      });
      setNewComment('');
    } catch (err) {
      console.error("Error sending live comment:", err);
    } finally {
      setSending(false);
    }
  };

  const handleSendReaction = async (type: string) => {
    try {
      const rCollection = collection(db, `rooms/${roomId}/reactions`);
      await addDoc(rCollection, {
        type,
        senderName: nickname || 'Anonymous',
        createdAt: Date.now(),
        xOffset: Math.floor(Math.random() * 60) + 25 // random percentage 25% - 85%
      });
    } catch (err) {
      console.error("Error triggering reaction:", err);
    }
  };

  const handleQuickReaction = async (type: string) => {
    // 1. Emit reaction for live video overlay floating emitter
    handleSendReaction(type);

    // 2. Post as a reaction chat bubble into the room's comments collection
    const def = REACTION_TYPES[type];
    if (!def) return;

    try {
      const cCollection = collection(db, `rooms/${roomId}/comments`);
      await addDoc(cCollection, {
        senderId: userId || '',
        senderName: nickname || 'Anonymous',
        text: def.emoji,
        type: 'reaction',
        reactionType: type,
        createdAt: Date.now(),
        role: isHost ? 'host' : 'guest',
        avatarUrl: avatarUrl || ''
      });
    } catch (err) {
      console.error("Error posting reaction message:", err);
    }
  };

  const handleReactionClick = async (commentId: string, reactionKey: string) => {
    try {
      if (!commentId) return;
      const commentRef = doc(db, `rooms/${roomId}/comments/${commentId}`);
      await updateDoc(commentRef, {
        [`reactions.${userId || 'unknown'}`]: reactionKey
      });
      setActiveReactionCommentId(null);
      handleSendReaction(reactionKey); // Still trigger the floating effect
    } catch (err) {
      console.error("Error updating reaction:", err);
    }
  };

  const renderReactions = (reactions?: Record<string, string>) => {
    if (!reactions) return null;
    const counts: Record<string, number> = {};
    Object.values(reactions).forEach(r => {
      counts[r] = (counts[r] || 0) + 1;
    });
    if (Object.keys(counts).length === 0) return null;

    return (
      <div className="absolute -bottom-2 -right-2 flex items-center gap-1 bg-white border border-gray-200 shadow-sm rounded-full px-1.5 py-0.5 z-10">
        {Object.entries(counts).map(([type, count]) => {
          const def = REACTION_TYPES[type];
          if (!def) return null;
          return (
            <span key={type} className="text-[10px] flex items-center gap-0.5">
              {def.emoji} {count > 1 && <span className="text-gray-500 font-medium">{count}</span>}
            </span>
          );
        })}
      </div>
    );
  };


  return (
    <div className={`flex flex-col bg-white overflow-hidden ${
      isSidebar ? 'flex-1 h-full w-full border-0 rounded-none shadow-none text-black' : 'h-[320px] sm:h-[400px] border border-gray-205 rounded-3xl shadow-sm text-black border-gray-200'
    }`}>
      {/* Panel Header */}
      {!isSidebar && (
        <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 flex items-center justify-between text-black">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-[#ff0000]" />
            <span className="text-xs font-black uppercase tracking-widest">Live Room Chat</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-gray-500 bg-gray-200/50 px-2 py-0.5 rounded-full flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse"></span>
              {participants?.length || 0} online
            </span>
            <span className="text-[10px] font-bold text-gray-400 bg-gray-200/50 px-2 py-0.5 rounded-full">
              {comments.length} msgs
            </span>
          </div>
        </div>
      )}
      {/* Comment Log */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar bg-slate-50/30">
        {comments.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-gray-400 gap-2 p-4">
            <MessageSquare className="w-8 h-8 opacity-40 text-gray-500" />
            <p className="text-xs font-bold uppercase tracking-wider">No comments yet</p>
            <p className="text-[11px] opacity-75">Send the first shoutout or tap a reaction below!</p>
          </div>
        ) : (
          comments.map((comment, idx) => {
            const isMe = (comment.senderId && comment.senderId === userId) || (!comment.senderId && comment.senderName === nickname);

            // Special Reaction Pop-in Event in Chat
            if (comment.reactionType || comment.type === 'reaction') {
              const def = REACTION_TYPES[comment.reactionType || ''] || { emoji: comment.text || '❤️', label: 'Reaction', color: 'text-red-500', bg: 'bg-red-50 text-red-600 border-red-200' };
              return (
                <motion.div
                  key={`reaction-comment-${comment.id || idx}-${idx}`}
                  initial={{ opacity: 0, scale: 0.7, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  transition={{ type: "spring", stiffness: 450, damping: 22 }}
                  className={`flex flex-col w-full ${isMe ? "items-end" : "items-start"} my-1`}
                >
                  <div 
                    title={def.label}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-2xl border shadow-2xs ${
                      isMe
                        ? 'bg-red-50/90 border-red-200 text-red-950 rounded-tr-xs'
                        : 'bg-white border-zinc-200 text-zinc-900 rounded-tl-xs'
                    }`}
                  >
                    {!isMe && (
                      comment.avatarUrl ? (
                        <img src={comment.avatarUrl} alt={comment.senderName} className="w-4 h-4 rounded-full bg-gray-100 object-cover shrink-0" />
                      ) : (
                        <div className="w-4 h-4 rounded-full bg-zinc-100 flex items-center justify-center text-[9px] font-black text-zinc-600 shrink-0">
                          {comment.senderName ? comment.senderName.charAt(0).toUpperCase() : 'U'}
                        </div>
                      )
                    )}
                    <span className="text-[11px] font-bold text-zinc-800">
                      {isMe ? 'You' : comment.senderName}:
                    </span>
                    <span className="text-xl select-none leading-none animate-bounce" title={def.label}>
                      {def.emoji}
                    </span>
                    <span className="text-[9px] text-zinc-400 ml-1 font-mono shrink-0">
                      {new Date(comment.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </div>
                </motion.div>
              );
            }

            return (
            <div 
              key={`comment-${comment.id || idx}-${idx}`} 
              className={`relative flex flex-col w-full ${isMe ? "items-end" : "items-start"}`}
              onMouseEnter={() => setActiveReactionCommentId(comment.id || null)}
              onMouseLeave={() => setActiveReactionCommentId(null)}
              onContextMenu={(e) => { e.preventDefault(); setActiveReactionCommentId(comment.id || null); }}
            >
              <div className={`text-xs leading-relaxed flex flex-col p-3 rounded-2xl shadow-sm relative max-w-[85%] ${isMe ? "bg-[#ff0000] text-white rounded-tr-sm" : "bg-white border border-gray-100 rounded-tl-sm text-gray-900"}`}>
                {!isMe && (
                  <div className="flex items-center gap-2 mb-1">
                    {comment.role === "host" && hostAvatar ? (
                       <img src={hostAvatar} alt={comment.senderName} className="w-5 h-5 rounded-full bg-gray-100 object-cover shrink-0" />
                    ) : comment.avatarUrl ? (
                       <img src={comment.avatarUrl} alt={comment.senderName} className="w-5 h-5 rounded-full bg-gray-100 object-cover shrink-0" />
                    ) : (
                       <User className="w-4 h-4 text-gray-400 shrink-0" />
                    )}
                    <span className={`font-black tracking-tight truncate ${comment.role === "host" ? "text-[#ff0000]" : "text-gray-950"}`}>
                      {comment.senderName}
                    </span>
                    {comment.role === "host" && (
                      <span className="px-1 bg-[#ff0000]/10 text-[#ff0000] text-[8px] uppercase font-extrabold rounded shrink-0">
                        Host
                      </span>
                    )}
                    <span className="text-[9px] text-gray-400 ml-auto shrink-0 pl-2">
                      {new Date(comment.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </div>
                )}
                
                <p className={`font-sans break-words ${isMe ? "text-white" : "text-gray-700 pl-7"}`}>
                  {comment.text}
                </p>

                {isMe && (
                  <span className="text-[9px] text-white/60 ml-auto mt-1 shrink-0">
                    {new Date(comment.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                )}
                
                {renderReactions(comment.reactions)}
              </div>

              {activeReactionCommentId === comment.id && !hideReactions && (
                <motion.div
                   initial={{ opacity: 0, scale: 0.8, y: 10 }}
                   animate={{ opacity: 1, scale: 1, y: 0 }}
                   className={`absolute -top-10 ${isMe ? "right-0" : "left-0"} bg-white border border-gray-200 shadow-lg rounded-full flex items-center gap-1 p-1 z-20`}
                >
                    {Object.entries(REACTION_TYPES).map(([key, def]) => (
                      <button
                        key={`reaction-picker-${key}`}
                        type="button"
                        onClick={() => { if(comment.id) handleReactionClick(comment.id, key); }}
                        className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 transition-colors hover:scale-125"
                        title={def.label}
                      >
                        <span className="select-none text-base">{def.emoji}</span>
                      </button>
                    ))}
                </motion.div>
              )}
            </div>
          );
        })
        )}
        <div ref={chatEndRef} />
      </div>

      {/* Quick Reaction Bar */}
      {!hideReactions && (
        <div className="px-3 py-2 bg-gray-50/90 border-t border-gray-200 flex items-center justify-between gap-1.5 overflow-x-auto custom-scrollbar">
          {Object.entries(REACTION_TYPES).map(([key, def]) => (
            <div key={`quick-react-bar-${key}`} className="relative group flex-1">
              <button
                type="button"
                onClick={() => handleQuickReaction(key)}
                className="w-full py-2 px-1 bg-white hover:bg-zinc-100 active:scale-90 border border-zinc-200 hover:border-zinc-300 rounded-xl flex items-center justify-center transition-all shadow-2xs cursor-pointer"
                title={def.label}
                aria-label={def.label}
              >
                <span className="text-xl sm:text-2xl leading-none select-none group-hover:scale-125 transition-transform">
                  {def.emoji}
                </span>
              </button>
              {/* Tooltip on hover showing what the emoji is */}
              <div className="absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-0.5 bg-black/90 text-white text-[10px] font-bold rounded-md pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-30 shadow-md">
                {def.label}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Comment Input */}
      <form onSubmit={handleSendComment} className="p-3 border-t border-gray-200 bg-gray-50 flex gap-2 shrink-0">
        <input
          type="text"
          value={newComment}
          onChange={(e) => setNewComment(e.target.value)}
          placeholder="Say something friendly..."
          maxLength={150}
          className="flex-1 px-3 py-1.5 bg-white border-2 border-zinc-200 rounded-xl text-xs placeholder-gray-400 focus:outline-none focus:border-[#ff0000] text-black"
        />
        <button
          type="submit"
          disabled={!newComment.trim() || sending}
          className="p-1 px-3 bg-[#ff0000] hover:bg-[#cc0000] text-white rounded-xl transition-colors disabled:opacity-40 flex items-center justify-center cursor-pointer shadow-xs"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
}


/**
 * 2. LIVE OVERLAY (Floats comments and emojis directly OVER the YouTube Player)
 * Shows up only on Display Devices (or screens displaying YouTube player).
 */
export function LivePlayerOverlay({ roomId }: { roomId: string }) {
  const [activeReactions, setActiveReactions] = useState<Array<LiveReaction & { localId: string; speedMultiplier: number }>>([]);
  const [comments, setComments] = useState<LiveComment[]>([]);
  const commentsEndRef = useRef<HTMLDivElement>(null);
  const mountTime = useRef(Date.now());

  // Log of reaction IDs seen to avoid duplicating on init
  const processedReactionIds = useRef<Set<string>>(new Set());

  // 1. Listen to reactions in real-time
  useEffect(() => {
    if (!roomId) return;

    // Fetch reactions in real-time, order by creation
    const rQuery = query(
      collection(db, `rooms/${roomId}/reactions`),
      orderBy('createdAt', 'desc'),
      limit(20)
    );

    const unsubReactions = onSnapshot(rQuery, (snapshot) => {
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added') {
          const rData = { id: change.doc.id, ...change.doc.data() } as LiveReaction;
          
          // Only show reactions created AFTER component mounts and not already processed
          if (rData.createdAt >= mountTime.current - 6000 && !processedReactionIds.current.has(rData.id)) {
            processedReactionIds.current.add(rData.id);

            // Add reaction with a unique local ID and custom animation qualities
            const localId = `${rData.id}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
            const speedMultiplier = 1.5; // scaled to approximately 6 seconds duration

            setActiveReactions((prev) => [
              ...prev,
              { ...rData, localId, speedMultiplier }
            ]);

            // Automatically purge from React state after animation completes (6 seconds) to save DOM
            setTimeout(() => {
              setActiveReactions((prev) => prev.filter((r) => r.localId !== localId));
            }, 6000);
          }
        }
      });
    }, (error) => {
      console.log("[LiveOverlay] Reactions snapshot info:", error.message || error);
    });

    return () => unsubReactions();
  }, [roomId]);

  // 2. Listen to comments in real-time
  useEffect(() => {
    if (!roomId) return;

    // Fetch comments in real-time, order by creation
    const cQuery = query(
      collection(db, `rooms/${roomId}/comments`),
      orderBy('createdAt', 'desc'),
      limit(20)
    );

    const processedCommentIds = new Set<string>();

    const unsubComments = onSnapshot(cQuery, (snapshot) => {
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added') {
          const cData = { id: change.doc.id, ...change.doc.data() } as LiveComment;
          
          // Only show comments created within the last 6 seconds
          const age = Date.now() - cData.createdAt;
          if (age < 6000 && !processedCommentIds.has(cData.id)) {
            processedCommentIds.add(cData.id);

            // Add to state
            setComments((prev) => {
              if (prev.some((c) => c.id === cData.id)) return prev;
              return [...prev, cData];
            });

            // Automatically clean up after the 6 seconds limit expires from creation
            const displayDuration = 6000 - age;
            setTimeout(() => {
              setComments((prev) => prev.filter((c) => c.id !== cData.id));
            }, displayDuration);
          }
        }
      });
    }, (error) => {
      console.log("[LiveOverlay] Comments snapshot info:", error.message || error);
    });

    return () => unsubComments();
  }, [roomId]);

  // Autoscroll comments overlays
  useEffect(() => {
    if (commentsEndRef.current?.parentElement) {
      commentsEndRef.current.parentElement.scrollTo({
        top: commentsEndRef.current.parentElement.scrollHeight,
        behavior: 'smooth'
      });
    }
  }, [comments]);

  return (
    <div className="absolute inset-0 pointer-events-none z-50 overflow-hidden select-none">
      {/* Floating Reaction Bubble Emitters */}
      <div className="absolute inset-x-0 bottom-0 h-[400px]">
        <AnimatePresence>
          {activeReactions.map((reaction) => {
            const definition = REACTION_TYPES[reaction.type] || REACTION_TYPES.love;
            const startX = Math.min(Math.max(reaction.xOffset, 10), 90);
            const adjustedX = 25 + (startX - 10) * (60 / 80); // shift left side from 10% to 25% and compress to 25%-85%
            
            return (
               <motion.div
                 key={reaction.localId}
                initial={{ 
                  x: `${adjustedX}%`, 
                  y: '100%', 
                  opacity: 0, 
                  scale: 0.4,
                  rotate: 0 
                }}
                animate={{
                  y: [-25, -150, -320, -450],
                  x: [
                    `${adjustedX}%`, 
                    `${adjustedX + (Math.random() * 8 - 4)}%`, 
                    `${adjustedX + (Math.random() * 16 - 8)}%`, 
                    `${adjustedX + (Math.random() * 24 - 12)}%`
                  ],
                  opacity: [0, 1, 1, 0.4, 0],
                  scale: [0.5, 1.4, 1.1, 1.2, 0.8],
                  rotate: [0, (Math.random() * 30 - 15), (Math.random() * 60 - 30), (Math.random() * 20 - 10)]
                }}
                exit={{ opacity: 0 }}
                transition={{
                  duration: 4 * reaction.speedMultiplier,
                  ease: [0.1, 0.6, 0.3, 1], // customized spring-like physics deceleration curve
                }}
                className="absolute bottom-0 flex flex-col items-center select-none"
                style={{ originX: 0.5, originY: 0.5 }}
              >
                {/* Visual Bubble with delicate drop shadow & organic tilt */}
                <div className="relative group">
                  <div className="absolute inset-0 bg-white/20 blur-xl rounded-full scale-150 opacity-0 group-hover:opacity-100 transition-opacity" />
                  <img 
                    src={getTwemojiUrl(definition.code)} 
                    alt={definition.emoji}
                    className="w-12 h-12 sm:w-16 sm:h-16 filter drop-shadow-[0_8px_16px_rgba(0,0,0,0.5)]"
                    referrerPolicy="no-referrer"
                  />
                  <span className="absolute -top-4 left-1/2 -translate-x-1/2 bg-black/85 backdrop-blur-sm text-[8px] sm:text-[10px] text-white px-2 py-0.5 rounded-full font-bold border border-white/20 shadow-xl whitespace-nowrap">
                    {reaction.senderName}
                  </span>
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>

      {/* Sleek Live Comments Overlay pop up from bottom, not exceeding middle */}
      <div className="absolute top-[55%] inset-x-0 bottom-[15%] flex flex-col items-center justify-end pointer-events-none z-20 px-4">
        <div className="max-w-[90%] sm:max-w-[700px] flex flex-col justify-end space-y-3 overflow-hidden h-full">
          <AnimatePresence initial={false}>
            {comments.slice(-6).map((comment, idx) => {
              const isReaction = comment.type === 'reaction' || Boolean(comment.reactionType);
              const reactionDef = isReaction ? REACTION_TYPES[comment.reactionType || ''] : null;
              const emojiDisplay = reactionDef?.emoji || (comment.text && (comment.text.startsWith('❤️') || comment.text.startsWith('🔥') || comment.text.startsWith('😂') || comment.text.startsWith('🎉') || comment.text.startsWith('😮') || comment.text.startsWith('👏') || comment.text.startsWith('👍')) ? comment.text.split(' ')[0] : null);

              return (
                <motion.div
                  key={`overlay-comment-${comment.id || idx}-${idx}-${comment.createdAt || 'ts'}`}
                  initial={{ opacity: 0, y: 50, scale: 0.9 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -20, height: 0, transition: { duration: 0.3 } }}
                  transition={{ type: 'spring', damping: 15, stiffness: 120 }}
                  className="bg-[#ff0000]/90 backdrop-blur-md rounded-full px-6 py-3 mx-auto border border-white/20 flex gap-2 items-center shadow-xl w-auto overflow-hidden text-center justify-center w-full max-w-fit"
                >
                  <div className="whitespace-nowrap overflow-hidden text-ellipsis flex items-center gap-2">
                    <span className="font-extrabold text-sm sm:text-base leading-tight text-white/90">
                      {comment.senderName}:
                    </span>
                    {comment.role === 'host' && (
                      <span className="px-1.5 py-0.5 bg-white/20 text-white text-[10px] tracking-wide uppercase font-extrabold rounded leading-none">
                        Host
                      </span>
                    )}
                    {isReaction || emojiDisplay ? (
                      <span className="text-2xl sm:text-3xl leading-none select-none drop-shadow-md">
                        {emojiDisplay || reactionDef?.emoji || '❤️'}
                      </span>
                    ) : (
                      <span className="text-sm sm:text-base md:text-lg text-white font-medium leading-normal break-words">
                        {comment.text}
                      </span>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
          <div ref={commentsEndRef} />
        </div>
      </div>
    </div>
  );
}
