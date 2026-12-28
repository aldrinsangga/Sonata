import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Users, ArrowRight, QrCode, X, Mic, Star, Check, Plus, Minus } from 'lucide-react';
import { SLogo } from '../components/SLogo';
import { Footer } from '../components/Footer';
import { createRoom, getRoomByCode, joinRoomParticipant } from '../lib/roomService';
import { useAppStore, ANIMAL_AVATARS } from '../store';
import { motion, AnimatePresence } from 'motion/react';
import { QRScannerModal } from '../components/QRScannerModal';

import karaokePartyImg from "../assets/images/karaoke_party_unlimited_1787819630054.jpg";
import karaokeTvImg from "../assets/images/karaoke_tv_display_1787819649977.jpg";
import karaokeMobileImg from "../assets/images/karaoke_mobile_queue_1787819668897.jpg";
import karaokeFriendsImg from "../assets/images/karaoke_friends_singing_1787819692234.jpg";
import karaokeQueueImg from "../assets/images/karaoke_queue_voting_1787819710967.jpg";

export default function LandingPage() {
  const navigate = useNavigate();
  const { userId, setIsHost, setNickname, setIsDisplayDevice, setAvatarUrl } = useAppStore();

  const [joinCode, setJoinCode] = useState('');
  const [error, setError] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [isJoining, setIsJoining] = useState(false);
  const [showCreatePrompt, setShowCreatePrompt] = useState(false);
  const [nicknameInput, setNicknameInput] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null);

  const karaokeFaqs = [
    {
      question: "How do my friends join the karaoke room?",
      answer: "It's completely friction-free! Your friends simply scan the custom QR code on your TV or enter the unique 6-character room code on our web app. There are no app store downloads or account registrations required."
    },
    {
      question: "What hardware is required for Karaoke Room?",
      answer: "No special hardware is needed. You can run the main karaoke player on a smart TV, laptop, or PC, while everyone joins and requests songs from their own mobile phones."
    },
    {
      question: "Are there any song limits or paywalls?",
      answer: "No! The Karaoke Room is completely free with no limits on song requests, no priority tips, and no paywalls. You can sing as much as you want."
    },
    {
      question: "Can I control the song queue?",
      answer: "Yes! As the host, you have full control to approve, decline, skip, or re-order pending tracks in the queue to keep the party flowing."
    },
    {
      question: "Does it support synchronized lyrics?",
      answer: "Yes, because it plays directly from YouTube's massive karaoke catalog, you get the official karaoke videos complete with synchronized lyrics and backing tracks."
    }
  ];

  useEffect(() => {
    setNickname('');
    setAvatarUrl('');
    setIsHost(false);
  }, [setNickname, setIsHost, setAvatarUrl]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nicknameInput.trim()) return;

    setIsCreating(true);
    setError('');
    try {
      const roomId = await createRoom(userId);
      const activeAvatar = ANIMAL_AVATARS[Math.floor(Math.random() * ANIMAL_AVATARS.length)];
      setIsHost(true);
      setIsDisplayDevice(true);
      setNickname(nicknameInput.trim());
      setAvatarUrl(activeAvatar);
      await joinRoomParticipant(roomId, userId, nicknameInput.trim(), true, activeAvatar);

      navigate(`/room/${roomId}`);
    } catch (err) {
      console.error(err);
      setError('Failed to create room. Please try again.');
      setIsCreating(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;

    setIsJoining(true);
    setError('');
    try {
      const room = await getRoomByCode(joinCode.toUpperCase());
      if (!room) {
        setError('Room not found or closed.');
        return;
      }
      setIsHost(false);
      setIsDisplayDevice(false);
      navigate(`/room/${room.id}`);
    } catch (err) {
      console.error(err);
      setError('Failed to join room.');
    } finally {
      setIsJoining(false);
    }
  };

  const handleScan = async (text: string) => {
    setIsScanning(false);
    try {
      let code = text;
      try {
        const url = new URL(text);
        if (url.origin === window.location.origin || text.includes('/room/')) {
          const parts = url.pathname.split('/');
          const possibleCode = parts[parts.length - 1];
          if (possibleCode) {
            code = possibleCode;
          }
        }
      } catch (e) {
        // Not a URL, use text as code
      }

      setJoinCode(code.toUpperCase());

      setIsJoining(true);
      setError('');
      const room = await getRoomByCode(code.toUpperCase());
      if (!room) {
        setIsHost(false);
        setIsDisplayDevice(false);
        navigate(`/room/${code}`);
        return;
      }
      setIsHost(false);
      setIsDisplayDevice(false);
      navigate(`/room/${room.id}`);
    } catch (err) {
      console.error(err);
      setError('Failed to join room from QR scan.');
    } finally {
      setIsJoining(false);
    }
  };

  if (isCreating) {
    return (
      <div className="fixed inset-0 bg-[#ff0000] z-[99999] flex flex-col items-center justify-center text-white font-sans select-none">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="flex flex-col items-center"
        >
          <div className="w-24 h-24 rounded-3xl bg-white/20 flex items-center justify-center shadow-2xl mb-6 border border-white/25">
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ repeat: Infinity, duration: 2, ease: "linear" }}
            >
              <SLogo className="w-12 h-12 text-white" />
            </motion.div>
          </div>
          <h2 className="text-3xl font-serif font-bold tracking-widest uppercase mb-2 text-white">
            SONATA
          </h2>
          <p className="text-white/85 font-medium tracking-wider text-sm animate-pulse">
            Creating Room..
          </p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-champagne flex flex-col items-center p-4 sm:p-8 font-sans selection:bg-accent selection:text-black">

      <main className="w-full max-w-7xl flex flex-col items-center justify-center flex-1 px-4 sm:px-6">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center mb-16 flex flex-col items-center pt-[60px]"
        >
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-[#ff0000] flex items-center justify-center shadow-2xl shadow-[#ff0000]/40 mb-6">
            <SLogo className="w-8 h-8 sm:w-10 sm:h-10 text-accent" />
          </div>
          <h1 className="text-5xl sm:text-7xl font-serif font-bold tracking-wider mb-3 text-white uppercase">
            SONATA
          </h1>
          <p className="text-base sm:text-lg text-champagne/70 max-w-2xl mx-auto">
            The ultimate home karaoke experience. Start a private room, let your friends scan a QR code to join, and sing along to your favorite hits without limits.
          </p>
        </motion.div>

        {error && (
          <div className="mb-6 p-4 bg-[#ff0000]/50 border border-[#ff0000]/50 text-[#ff0000] rounded-lg w-full max-w-xl text-center">
            {error}
          </div>
        )}

        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="flex flex-col gap-8 w-full max-w-4xl mx-auto"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full">
            {/* Host a Karaoke Room Card */}
            <motion.div
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              className="bg-[#ff0000] rounded-3xl p-8 flex flex-col items-center text-center hover:bg-[#cc0000] transition-colors shadow-xl shadow-[#ff0000]/20 min-h-[260px] justify-between group"
            >
              <div className="flex flex-col items-center">
                <div className="w-16 h-16 rounded-2xl bg-white/20 flex items-center justify-center mb-6">
                  <Mic className="w-8 h-8 text-white" />
                </div>
                <h3 className="text-2xl font-display font-bold mb-3 text-white">Host a Karaoke Room</h3>
                <p className="text-white/80 text-sm max-w-[280px]">Start a private singing session with friends. Queue up tracks and sing along.</p>
              </div>
              <button
                onClick={() => setShowCreatePrompt(true)}
                className="mt-6 w-full py-3.5 px-4 rounded-xl bg-white text-[#ff0000] font-black uppercase tracking-wider text-xs hover:bg-white/90 transition-all shadow-lg cursor-pointer"
              >
                Start Party
              </button>
            </motion.div>

            {/* Join a Room Card */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-zinc-950 border-2 border-zinc-900 rounded-3xl p-8 flex flex-col items-center text-center hover:bg-zinc-900 transition-colors w-full shadow-xl"
            >
              <div className="w-16 h-16 rounded-2xl bg-white/5 flex items-center justify-center mb-6">
                <Users className="w-8 h-8 text-white" />
              </div>
              <h3 className="text-2xl font-display font-bold mb-3 text-white">Join a Room</h3>
              <p className="text-champagne/60 text-sm mb-6 max-w-[320px]">Enter the room code to start adding songs to the queue.</p>

              <form onSubmit={handleJoinRoom} className="w-full flex flex-col gap-3">
                <div className="relative w-full">
                  <input
                    type="text"
                    placeholder="Enter Room Code"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value)}
                    className="w-full py-3 px-4 pr-12 rounded-xl bg-black border-2 border-zinc-800 text-center text-sm uppercase tracking-widest focus:outline-none focus:border-[#ff0000] font-mono placeholder:normal-case placeholder:tracking-normal placeholder:text-sm text-champagne"
                    maxLength={6}
                  />
                  <button
                    type="button"
                    onClick={() => setIsScanning(true)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 hover:bg-white/10 rounded-lg text-champagne/70 hover:text-champagne transition-colors cursor-pointer"
                    title="Scan QR Code"
                  >
                    <QrCode className="w-5 h-5" />
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={isJoining || joinCode.length < 3}
                  className="w-full py-3.5 px-4 rounded-xl bg-[#ff0000] text-white font-black uppercase tracking-wider text-xs hover:bg-[#cc0000] transition-all disabled:opacity-50 flex flex-row items-center justify-center gap-2 cursor-pointer shadow-lg shadow-[#ff0000]/20"
                >
                  {isJoining ? 'Joining...' : 'Join Room'}
                </button>
              </form>
            </motion.div>
          </div>
        </motion.div>

        {/* Karaoke Room Showcase */}
        <div className="w-full max-w-6xl mt-32 space-y-28">

          {/* Testimonial Section */}
          <div className="space-y-12">
            <div className="text-center space-y-4">
              <div className="inline-block px-4 py-1 rounded-md bg-yellow-500 text-black text-[10px] font-black uppercase tracking-widest">
                LOVED BY SINGERS EVERYWHERE
              </div>
              <h3 className="text-2xl sm:text-3xl font-serif font-bold text-white uppercase tracking-wider">
                What Party Hosts Say
              </h3>
              <p className="text-champagne/60 text-sm max-w-xl mx-auto">
                Discover how friends, families, and party planners use Sonata to make karaoke nights unforgettable.
              </p>
            </div>

            <div className="w-full overflow-hidden relative py-4 animate-marquee-container">
              <div className="absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-black to-transparent z-10 pointer-events-none" />
              <div className="absolute inset-y-0 right-0 w-24 bg-gradient-to-l from-black to-transparent z-10 pointer-events-none" />

              <div className="flex gap-8 w-max animate-marquee">
                {[
                  {
                    initials: "SJ",
                    name: "Sarah Jenkins",
                    role: "Party Host",
                    text: "The easiest karaoke setup ever. Everyone just scans the QR code and adds songs from their phones. No passing around a dirty tablet!",
                    stars: 5,
                  },
                  {
                    initials: "DK",
                    name: "David Kim",
                    role: "Birthday Boy",
                    text: "I hosted a birthday party and we used Sonata on the living room TV. The synchronized lyrics and queue management were a massive hit.",
                    stars: 5,
                  },
                  {
                    initials: "CD",
                    name: "Chloe Dupont",
                    role: "Event Planner",
                    text: "Perfect for our weekend get-togethers. The fact that anyone can search YouTube and add it directly to the queue is game-changing.",
                    stars: 5,
                  },
                  {
                    initials: "RP",
                    name: "Raj Patel",
                    role: "Weekend Singer",
                    text: "No more fighting over what to sing next. The queue is fair, and everyone sees exactly when their turn is coming up.",
                    stars: 5,
                  },
                  {
                    initials: "AA",
                    name: "Amina Al-Mansoor",
                    role: "Team Leader",
                    text: "We used it for a team-building event and it was flawless. It turns any smart TV into a professional karaoke machine instantly.",
                    stars: 5,
                  },
                  {
                    initials: "LM",
                    name: "Leo Moretti",
                    role: "Karaoke Fanatic",
                    text: "It's completely free and works beautifully. We just connected a laptop to our TV and everyone joined from their couches.",
                    stars: 5,
                  },
                ].concat([
                  {
                    initials: "SJ",
                    name: "Sarah Jenkins",
                    role: "Party Host",
                    text: "The easiest karaoke setup ever. Everyone just scans the QR code and adds songs from their phones. No passing around a dirty tablet!",
                    stars: 5,
                  },
                  {
                    initials: "DK",
                    name: "David Kim",
                    role: "Birthday Boy",
                    text: "I hosted a birthday party and we used Sonata on the living room TV. The synchronized lyrics and queue management were a massive hit.",
                    stars: 5,
                  },
                  {
                    initials: "CD",
                    name: "Chloe Dupont",
                    role: "Event Planner",
                    text: "Perfect for our weekend get-togethers. The fact that anyone can search YouTube and add it directly to the queue is game-changing.",
                    stars: 5,
                  },
                  {
                    initials: "RP",
                    name: "Raj Patel",
                    role: "Weekend Singer",
                    text: "No more fighting over what to sing next. The queue is fair, and everyone sees exactly when their turn is coming up.",
                    stars: 5,
                  },
                  {
                    initials: "AA",
                    name: "Amina Al-Mansoor",
                    role: "Team Leader",
                    text: "We used it for a team-building event and it was flawless. It turns any smart TV into a professional karaoke machine instantly.",
                    stars: 5,
                  },
                  {
                    initials: "LM",
                    name: "Leo Moretti",
                    role: "Karaoke Fanatic",
                    text: "It's completely free and works beautifully. We just connected a laptop to our TV and everyone joined from their couches.",
                    stars: 5,
                  },
                ]).map((testi, idx) => (
                  <div
                    key={`testi-${idx}`}
                    className="w-[350px] shrink-0 bg-zinc-900/60 border border-zinc-800 p-8 rounded-3xl space-y-6 flex flex-col justify-between"
                  >
                    <div className="flex gap-1 text-yellow-500">
                      {Array.from({ length: testi.stars }).map((_, i) => (
                        <Star key={i} className="w-4 h-4 fill-current text-yellow-500" />
                      ))}
                    </div>
                    <p className="text-champagne/80 text-sm italic leading-relaxed">
                      "{testi.text}"
                    </p>
                    <div className="flex items-center gap-3 pt-2">
                      <div className="w-10 h-10 rounded-full bg-zinc-800 flex items-center justify-center text-white font-black text-xs uppercase">
                        {testi.initials}
                      </div>
                      <div>
                        <h5 className="text-white text-xs font-bold">{testi.name}</h5>
                        <p className="text-champagne/40 text-[10px]">{testi.role}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Section: Host Epic Karaoke Nights Without Limits */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-16 lg:gap-24 items-center">
            <div className="lg:col-span-7 order-last lg:order-first">
              <div className="relative group rounded-3xl overflow-hidden border border-zinc-800 bg-zinc-900 p-2 shadow-2xl">
                <img
                  src={karaokePartyImg}
                  alt="Singers enjoying karaoke"
                  referrerPolicy="no-referrer"
                  className="w-full h-auto aspect-[4/3] object-cover rounded-2xl group-hover:scale-[1.02] transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent pointer-events-none rounded-2xl" />
              </div>
            </div>
            <div className="lg:col-span-5 space-y-6">
              <div className="inline-block px-4 py-1.5 rounded-md bg-[#ff0000] text-white text-[10px] font-black uppercase tracking-widest">
                COMPLETELY FREE
              </div>
              <h2 className="text-3xl sm:text-4xl font-serif font-bold text-white tracking-tight leading-tight">
                Host Epic Karaoke Nights Without Limits
              </h2>
              <p className="text-champagne/70 text-sm sm:text-base leading-relaxed">
                Enjoy an unrestricted, ad-free singing experience. Create a private room, cast it to your screen, and let the good times roll without worrying about subscription fees or paywalls.
              </p>
              <div className="space-y-3 pt-2">
                <div className="flex items-start gap-3">
                  <div className="p-1 rounded-md bg-[#ff0000] text-white mt-1">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="font-bold text-white text-sm">Unlimited Song Queue</h5>
                    <p className="text-champagne/50 text-xs">Queue up as many tracks as you want with no limits or interruptions.</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="p-1 rounded-md bg-[#ff0000] text-white mt-1">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="font-bold text-white text-sm">Free Forever</h5>
                    <p className="text-champagne/50 text-xs">No hidden charges, premium tiers, or annoying restrictions during your party.</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Section: An Elegant Karaoke Experience at Home */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-16 lg:gap-24 items-center">
            <div className="lg:col-span-5 space-y-6">
              <div className="inline-block px-4 py-1.5 rounded-md bg-[#ff0000] text-white text-[10px] font-black uppercase tracking-widest">
                EVERYONE INVOLVED
              </div>
              <h2 className="text-3xl sm:text-4xl font-serif font-bold text-white tracking-tight leading-tight">
                An Elegant Karaoke Experience at Home
              </h2>
              <p className="text-champagne/70 text-sm sm:text-base leading-relaxed">
                Transform your living room or private space with Sonata Karaoke Room. Keep your friends engaged and singing along by letting them interactively participate in the queue right from their own phones.
              </p>
              <div className="space-y-3 pt-2">
                <div className="flex items-start gap-3">
                  <div className="p-1 rounded-md bg-[#ff0000] text-white mt-1">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="font-bold text-white text-sm">Instant Crowd Curation</h5>
                    <p className="text-champagne/50 text-xs">Let your friends search and queue their favorite YouTube karaoke videos instantly.</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="p-1 rounded-md bg-[#ff0000] text-white mt-1">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="font-bold text-white text-sm">Professional Display Signage</h5>
                    <p className="text-champagne/50 text-xs">Cast beautiful digital backgrounds and live lyrics onto any TV or projector.</p>
                  </div>
                </div>
              </div>
            </div>
            <div className="lg:col-span-7">
              <div className="relative group rounded-3xl overflow-hidden border border-zinc-800 bg-zinc-900 p-2 shadow-2xl">
                <img
                  src={karaokeTvImg}
                  alt="Elegant Home Karaoke Experience"
                  referrerPolicy="no-referrer"
                  className="w-full h-auto aspect-[4/3] object-cover rounded-2xl group-hover:scale-[1.02] transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent pointer-events-none rounded-2xl" />
              </div>
            </div>
          </div>

          {/* Section: Zero-friction Mobile Song Requests */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-16 lg:gap-24 items-center">
            <div className="lg:col-span-7 order-last lg:order-first">
              <div className="relative group rounded-3xl overflow-hidden border border-zinc-800 bg-zinc-900 p-2 shadow-2xl">
                <img
                  src={karaokeMobileImg}
                  alt="Sleek Mobile Song Request Application"
                  referrerPolicy="no-referrer"
                  className="w-full h-auto aspect-[4/3] object-cover rounded-2xl group-hover:scale-[1.02] transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent pointer-events-none rounded-2xl" />
              </div>
            </div>
            <div className="lg:col-span-5 space-y-6">
              <div className="inline-block px-4 py-1.5 rounded-md bg-[#ff0000] text-white text-[10px] font-black uppercase tracking-widest">
                ZERO-FRICTION QR CODES
              </div>
              <h2 className="text-3xl sm:text-4xl font-serif font-bold text-white tracking-tight leading-tight">
                Smart & Safe Mobile Song Requests
              </h2>
              <p className="text-champagne/70 text-sm sm:text-base leading-relaxed">
                Skip the complicated app store downloads and login friction. Your guests simply scan your room's custom QR code, select an available song, and submit their requests directly.
              </p>
              <div className="space-y-3 pt-2">
                <div className="flex items-start gap-3">
                  <div className="p-1 rounded-md bg-[#ff0000] text-white mt-1">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="font-bold text-white text-sm">No App Needed</h5>
                    <p className="text-champagne/50 text-xs">Works instantly in any mobile browser so anyone can join the fun immediately.</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="p-1 rounded-md bg-[#ff0000] text-white mt-1">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="font-bold text-white text-sm">Host-Controlled Moderation</h5>
                    <p className="text-champagne/50 text-xs">Approve, decline, or re-order pending tracks to keep the party flowing smoothly.</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Stats Section */}
          <div className="space-y-12 pb-16">
            <div className="text-center space-y-4">
              <div className="inline-block px-4 py-1 rounded-md bg-[#ff0000] text-white text-[10px] font-black uppercase tracking-widest">
                TRUSTED GLOBALLY
              </div>
              <h3 className="text-2xl sm:text-3xl font-serif font-bold text-white uppercase tracking-wider">
                Join 100,000+ Singers Creating Better Parties
              </h3>
              <p className="text-champagne/60 text-sm max-w-xl mx-auto">
                From intimate living room sessions to large private events, people use Sonata to let guests request songs while staying in complete control.
              </p>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6 max-w-4xl mx-auto">
              <motion.div
                whileHover={{ y: -8, scale: 1.05 }}
                className="bg-zinc-900 border border-zinc-800 hover:border-[#ff0000]/50 rounded-3xl p-6 flex flex-col items-center text-center transition-colors shadow-lg hover:shadow-[#ff0000]/20 cursor-default"
              >
                <span className="text-3xl font-display font-black text-[#ff0000] mb-1">100k+</span>
                <span className="text-xs font-bold text-champagne/60 uppercase tracking-widest">Parties Hosted</span>
              </motion.div>
              <motion.div
                whileHover={{ y: -8, scale: 1.05 }}
                className="bg-zinc-900 border border-zinc-800 hover:border-[#ff0000]/50 rounded-3xl p-6 flex flex-col items-center text-center transition-colors shadow-lg hover:shadow-[#ff0000]/20 cursor-default"
              >
                <span className="text-3xl font-display font-black text-[#ff0000] mb-1">500k+</span>
                <span className="text-xs font-bold text-champagne/60 uppercase tracking-widest">Songs Sung</span>
              </motion.div>
              <motion.div
                whileHover={{ y: -8, scale: 1.05 }}
                className="bg-zinc-900 border border-zinc-800 hover:border-[#ff0000]/50 rounded-3xl p-6 flex flex-col items-center text-center transition-colors shadow-lg hover:shadow-[#ff0000]/20 cursor-default"
              >
                <span className="text-3xl font-display font-black text-[#ff0000] mb-1">1M+</span>
                <span className="text-xs font-bold text-champagne/60 uppercase tracking-widest">QR Scans</span>
              </motion.div>
              <motion.div
                whileHover={{ y: -8, scale: 1.05 }}
                className="bg-zinc-900 border border-zinc-800 hover:border-[#ff0000]/50 rounded-3xl p-6 flex flex-col items-center text-center transition-colors shadow-lg hover:shadow-[#ff0000]/20 cursor-default"
              >
                <span className="text-3xl font-display font-black text-[#ff0000] mb-1">2M+</span>
                <span className="text-xs font-bold text-champagne/60 uppercase tracking-widest">Minutes Played</span>
              </motion.div>
            </div>
          </div>

          {/* Section: Drive Endless Fun with Musical Nights */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-16 lg:gap-24 items-center">
            <div className="lg:col-span-5 space-y-6">
              <div className="inline-block px-4 py-1.5 rounded-md bg-[#ff0000] text-white text-[10px] font-black uppercase tracking-widest">
                HIGH ENGAGEMENT PARTIES
              </div>
              <h2 className="text-3xl sm:text-4xl font-serif font-bold text-white tracking-tight leading-tight">
                Drive Endless Fun with Musical Nights
              </h2>
              <p className="text-champagne/70 text-sm sm:text-base leading-relaxed">
                Turn boring evenings into highly entertaining, memorable experiences. From lively Friday night karaoke to cozy acoustic sing-alongs, Sonata equips your party with beautiful visual displays.
              </p>
              <div className="space-y-3 pt-2">
                <div className="flex items-start gap-3">
                  <div className="p-1 rounded-md bg-[#ff0000] text-white mt-1">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="font-bold text-white text-sm">Theme-Night Customization</h5>
                    <p className="text-champagne/50 text-xs">Host 90s hits, Disney classics, or rock anthems easily with built-in queue controls.</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="p-1 rounded-md bg-[#ff0000] text-white mt-1">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="font-bold text-white text-sm">Seamless YouTube Integration</h5>
                    <p className="text-champagne/50 text-xs">Access millions of karaoke tracks directly from YouTube's massive library.</p>
                  </div>
                </div>
              </div>
            </div>
            <div className="lg:col-span-7">
              <div className="relative group rounded-3xl overflow-hidden border border-zinc-800 bg-zinc-900 p-2 shadow-2xl">
                <img
                  src={karaokeFriendsImg}
                  alt="Lively Karaoke Party"
                  referrerPolicy="no-referrer"
                  className="w-full h-auto aspect-[4/3] object-cover rounded-2xl group-hover:scale-[1.02] transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent pointer-events-none rounded-2xl" />
              </div>
            </div>
          </div>

          {/* Section: Smooth Queue Management & Voting */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-16 lg:gap-24 items-center">
            <div className="lg:col-span-7 order-last lg:order-first">
              <div className="relative group rounded-3xl overflow-hidden border border-zinc-800 bg-zinc-900 p-2 shadow-2xl">
                <img
                  src={karaokeQueueImg}
                  alt="Sonata Interactive Queue"
                  referrerPolicy="no-referrer"
                  className="w-full h-auto aspect-[4/3] object-cover rounded-2xl group-hover:scale-[1.02] transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent pointer-events-none rounded-2xl" />
              </div>
            </div>
            <div className="lg:col-span-5 space-y-6">
              <div className="inline-block px-4 py-1.5 rounded-md bg-[#ff0000] text-white text-[10px] font-black uppercase tracking-widest">
                INTERACTIVE & FUN
              </div>
              <h2 className="text-3xl sm:text-4xl font-serif font-bold text-white tracking-tight leading-tight">
                Smooth Queue Management & Voting
              </h2>
              <p className="text-champagne/70 text-sm sm:text-base leading-relaxed">
                Unlock powerful interactivity right inside the song queue interface. Gather likes and dislikes, manage the flow of the night, and give everyone a voice in what gets sung next.
              </p>
              <div className="space-y-3 pt-2">
                <div className="flex items-start gap-3">
                  <div className="p-1 rounded-md bg-[#ff0000] text-white mt-1">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="font-bold text-white text-sm">Democratic Voting</h5>
                    <p className="text-champagne/50 text-xs">Guests can upvote their favorite tracks to influence the vibe of the party.</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="p-1 rounded-md bg-[#ff0000] text-white mt-1">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="font-bold text-white text-sm">Synchronized Lyrics</h5>
                    <p className="text-champagne/50 text-xs">Everyone can follow along with the active lyrics on the main screen.</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="p-1 rounded-md bg-[#ff0000] text-white mt-1">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="font-bold text-white text-sm">Easy Re-ordering</h5>
                    <p className="text-champagne/50 text-xs">The host has full control to pause, skip, or bump songs as needed.</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* How It Works Section */}
          <div className="bg-zinc-950 border border-zinc-900 rounded-3xl p-10 sm:p-14 text-center space-y-12">
            <div className="max-w-2xl mx-auto space-y-4">
              <h3 className="text-2xl sm:text-3xl font-serif font-bold text-white uppercase tracking-wider">
                How Sonata Karaoke Works
              </h3>
              <p className="text-champagne/60 text-sm">
                Set up a professional interactive karaoke experience for your party in four easy steps.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
              <div className="space-y-4">
                <div className="w-10 h-10 bg-[#ff0000] text-white font-black text-sm flex items-center justify-center mx-auto rounded-lg">
                  01
                </div>
                <h4 className="font-bold text-white text-base">Create a Room</h4>
                <p className="text-champagne/50 text-xs">Click 'Start Party' and enter a nickname to instantly generate your private room.</p>
              </div>
              <div className="space-y-4">
                <div className="w-10 h-10 bg-[#ff0000] text-white font-black text-sm flex items-center justify-center mx-auto rounded-lg">
                  02
                </div>
                <h4 className="font-bold text-white text-base">Display Main Player</h4>
                <p className="text-champagne/50 text-xs">Cast our elegant visual player with active lyrics onto your main TV or screen.</p>
              </div>
              <div className="space-y-4">
                <div className="w-10 h-10 bg-[#ff0000] text-white font-black text-sm flex items-center justify-center mx-auto rounded-lg">
                  03
                </div>
                <h4 className="font-bold text-white text-base">Share QR Codes</h4>
                <p className="text-champagne/50 text-xs">Let your friends scan the room QR code to join from their phones.</p>
              </div>
              <div className="space-y-4">
                <div className="w-10 h-10 bg-[#ff0000] text-white font-black text-sm flex items-center justify-center mx-auto rounded-lg">
                  04
                </div>
                <h4 className="font-bold text-white text-base">Sing Your Heart Out</h4>
                <p className="text-champagne/50 text-xs">Guests scan, search, and queue songs. Watch the engagement skyrocket!</p>
              </div>
            </div>
          </div>

          {/* FAQ Section */}
          <div className="bg-zinc-950/40 border border-zinc-900 rounded-3xl p-10 sm:p-14 space-y-12">
            <div className="text-center space-y-4 max-w-2xl mx-auto">
              <div className="inline-block px-4 py-1 rounded-md bg-[#ff0000] text-white text-[10px] font-black uppercase tracking-widest">
                COMMON QUESTIONS
              </div>
              <h3 className="text-2xl sm:text-3xl font-serif font-bold text-white uppercase tracking-wider">
                Frequently Asked Questions
              </h3>
              <p className="text-champagne/60 text-sm">
                Got questions about how Sonata works? Find quick answers about setup and song queues below.
              </p>
            </div>

            <div className="max-w-3xl mx-auto divide-y divide-zinc-900">
              {karaokeFaqs.map((faq, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <div
                    key={`faq-item-${idx}`}
                    className="py-4 first:pt-0 last:pb-0"
                  >
                    <button
                      onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                      className="w-full py-3 flex items-center justify-between text-left group cursor-pointer focus:outline-none"
                    >
                      <span className="font-bold text-white group-hover:text-[#ff0000] text-sm sm:text-base transition-colors duration-200">
                        {faq.question}
                      </span>
                      <span className="ml-4 flex-shrink-0 w-6 h-6 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center text-champagne/60 group-hover:text-white group-hover:border-[#ff0000]/50 transition-all duration-200">
                        {isOpen ? (
                          <Minus className="w-3 h-3 text-[#ff0000]" />
                        ) : (
                          <div className="border border-solid border-[#ff0000] p-0.5 rounded-sm flex items-center justify-center">
                            <Plus className="w-2 h-2 text-[#ff0000]" />
                          </div>
                        )}
                      </span>
                    </button>

                    <motion.div
                      initial={false}
                      animate={{ height: isOpen ? 'auto' : 0, opacity: isOpen ? 1 : 0 }}
                      transition={{ duration: 0.2, ease: 'easeInOut' }}
                      className="overflow-hidden"
                    >
                      <p className="text-xs sm:text-sm text-champagne/70 leading-relaxed pb-3 pr-8">
                        {faq.answer}
                      </p>
                    </motion.div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

      </main>

      <Footer className="mt-auto pt-16 max-w-5xl" />

      <QRScannerModal
        isOpen={isScanning}
        onClose={() => setIsScanning(false)}
        onScan={handleScan}
      />

      {/* Host Nickname Popup Modal */}
      <AnimatePresence>
        {showCreatePrompt && (
          <div key="host-nickname-prompt-wrapper" className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="bg-zinc-950 border-2 border-zinc-900 p-6 sm:p-8 rounded-3xl w-full max-w-md flex flex-col items-center relative max-h-[90vh] overflow-y-auto custom-scrollbar"
            >
              <button
                onClick={() => setShowCreatePrompt(false)}
                className="absolute top-4 right-4 p-1.5 hover:bg-white/10 rounded-full text-champagne/70 hover:text-champagne transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="w-16 h-16 shrink-0 rounded-2xl bg-[#ff0000] flex items-center justify-center mb-6 shadow-lg shadow-[#ff0000]/20">
                <SLogo className="w-8 h-8 text-accent" />
              </div>
              <h2 className="text-3xl font-bold text-champagne mb-2 text-center">Host a Room</h2>
              <p className="text-champagne/60 text-center mb-6 text-sm">Choose a nickname before starting your Karaoke room.</p>

              <form onSubmit={handleCreateRoom} className="w-full flex flex-col gap-6">
                <div className="space-y-3">
                  <label className="text-sm font-bold text-champagne/80 tracking-widest uppercase block">Your Nickname</label>
                  <input
                    type="text"
                    required
                    placeholder="Your Nickname"
                    value={nicknameInput}
                    onChange={(e) => setNicknameInput(e.target.value)}
                    className="w-full py-4 px-6 rounded-xl bg-black border-2 border-zinc-800 text-center text-xl focus:outline-none focus:border-[#ff0000] text-champagne"
                    maxLength={20}
                    autoFocus
                  />
                </div>

                <button
                  type="submit"
                  disabled={isCreating || !nicknameInput.trim()}
                  className="w-full py-4 px-6 rounded-xl bg-[#ff0000] hover:bg-[#cc0000] text-white font-bold text-lg transition-colors disabled:opacity-50 mt-2 flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-[#ff0000]/20"
                >
                  Start Party
                  <ArrowRight className="w-5 h-5" />
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
