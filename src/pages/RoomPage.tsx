import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useRoomSync } from '../lib/useRoomSync';
import { useAppStore } from '../store';
import NicknameModal from '../components/NicknameModal';
import { SettingsModal } from '../components/SettingsModal';
import { QRModal } from '../components/QRModal';
import { SocialShare } from '../components/SocialShare';
import AppYoutubePlayer from '../components/YoutubePlayer';
import SongSearch from '../components/SongSearch';
import SharedQueue from '../components/SharedQueue';
import ParticipantList from '../components/ParticipantList';
import RoomSidebar from '../components/RoomSidebar';
import { KaraokeScoreModal } from '../components/KaraokeScoreModal';
import { Footer } from '../components/Footer';
import { SLogo } from '../components/SLogo';
import { OfflineBanner } from '../components/OfflineBanner';
import { getRoomByCode, leaveRoomSafely } from '../lib/roomService';
import { LiveInteractionsPanel } from '../components/LiveInteractions';
import { Settings as SettingsIcon, Monitor, QrCode, User, Share2, LogOut, X, Crown, Sparkles } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { usePWAInstall } from '../components/PWAInstallProvider';

export default function RoomPage() {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const { 
    currentRoom, 
    nickname, 
    avatarUrl, 
    isHost, 
    isDisplayDevice, 
    userId, 
    playbackState,
    queue,
    participants
  } = useAppStore();
  const { promptInstall, isInstalled } = usePWAInstall();
  const [actualRoomId, setActualRoomId] = useState<string | null>(null);
  const [showNickModal, setShowNickModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showQRModal, setShowQRModal] = useState(false);
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [isTheater, setIsTheater] = useState(false);
  const [mobileActiveTab, setMobileActiveTab] = useState<'queue' | 'chat' | 'people'>('queue');
  const [pageLoadTime] = useState(() => Date.now());
  const [lastNotificationTime, setLastNotificationTime] = useState<number>(0);
  const [isMounted, setIsMounted] = useState(false);

  const isSearchOpenRef = useRef(false);
  const intentionalLeaveRef = useRef(false);
  const showSettingsModalRef = useRef(showSettingsModal);
  const showQRModalRef = useRef(showQRModal);
  const isTheaterRef = useRef(isTheater);
  const showLeaveModalRef = useRef(showLeaveModal);

  useEffect(() => {
    showSettingsModalRef.current = showSettingsModal;
  }, [showSettingsModal]);

  useEffect(() => {
    showQRModalRef.current = showQRModal;
  }, [showQRModal]);

  useEffect(() => {
    isTheaterRef.current = isTheater;
  }, [isTheater]);

  useEffect(() => {
    showLeaveModalRef.current = showLeaveModal;
  }, [showLeaveModal]);

  // Subscription States
  const subStatus = 'premium_active';
  const subPlan = 'none';
  const subRemainingFormatted = 'Unlimited';
  const subExpirationDate = 0;

  // Sync persistent userId across cookies and storage to prevent trial reset fraud
  useEffect(() => {
    const syncUserId = () => {
      const current = useAppStore.getState().userId;
      const cookieMatch = document.cookie.match(/(?:^|; )sonata_persistent_userId=([^;]*)/);
      const cookieUserId = cookieMatch ? cookieMatch[1] : null;
      if (cookieUserId && cookieUserId !== current) {
        useAppStore.setState({ userId: cookieUserId });
      } else if (!cookieUserId && current) {
        document.cookie = `sonata_persistent_userId=${current}; max-age=315360000; path=/`;
      }
    };
    syncUserId();
  }, []);

  const handleLeaveRoom = () => {
    setShowLeaveModal(true);
  };

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const roomLink = window.location.origin + `/room/${currentRoom?.roomCode || actualRoomId}`;

  // Resolve room code to actual roomId if necessary, or just use roomId
  useEffect(() => {
    if (!roomId) return;
    
    // Check if it's a 6 char code or a doc ID
    if (roomId.length === 6) {
      getRoomByCode(roomId.toUpperCase()).then(room => {
        if (room) {
           setActualRoomId(room.id);
        } else {
           navigate('/');
        }
      }).catch(() => navigate('/'));
    } else {
      setActualRoomId(roomId);
    }
  }, [roomId, navigate]);

  useRoomSync(actualRoomId || undefined);

  useEffect(() => {
    if (actualRoomId && !nickname) {
       setShowNickModal(true);
    }
  }, [actualRoomId, nickname]);

  // Prevent browser/phone back button from logging the user out of the room
  useEffect(() => {
    if (!actualRoomId || showNickModal) return;

    if (!window.history.state?.sonataRoomGuard) {
      window.history.pushState({ ...(window.history.state || {}), sonataRoomGuard: true }, '', window.location.href);
    }

    const handlePopState = () => {
      if (intentionalLeaveRef.current) return;

      // Immediately re-push guard so the user stays in the room URL
      window.history.pushState({ sonataRoomGuard: true }, '', window.location.href);

      if (isSearchOpenRef.current) {
        window.dispatchEvent(new CustomEvent('sonata_close_search'));
      } else if (showSettingsModalRef.current) {
        setShowSettingsModal(false);
      } else if (showQRModalRef.current) {
        setShowQRModal(false);
      } else if (isTheaterRef.current) {
        setIsTheater(false);
      } else if (!showLeaveModalRef.current) {
        setShowLeaveModal(true);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [actualRoomId, showNickModal]);

  // Handle theater mode toggle (simplified)
  useEffect(() => {
     const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 't' && e.altKey) setIsTheater(t => !t);
     };
     window.addEventListener('keydown', handleKeyDown);
     return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const [showYourTurn, setShowYourTurn] = useState(false);

  // Handle "Your Turn" notification
  useEffect(() => {
    if (!currentRoom?.notifyTimestamp || !currentRoom?.notifyUserId) return;
    
    // Only process if this is a newer notification than what we have already seen in this component instance
    if (currentRoom.notifyTimestamp > lastNotificationTime) {
       // Only trigger active flash alert if it wasn't triggered long before loading the page (generous 10s buffer)
       const isRecent = currentRoom.notifyTimestamp > pageLoadTime - 10000;
       
       if (isRecent) {
          const matchesUser = 
             currentRoom.notifyUserId === userId || 
             (nickname && currentRoom.notifyUserId.toLowerCase() === nickname.toLowerCase());

          if (matchesUser) {
             setShowYourTurn(true);
             const t = setTimeout(() => setShowYourTurn(false), 5000);
             setLastNotificationTime(currentRoom.notifyTimestamp);
             return () => clearTimeout(t);
          }
       }
       setLastNotificationTime(currentRoom.notifyTimestamp);
    }
  }, [currentRoom?.notifyTimestamp, currentRoom?.notifyUserId, userId, nickname, lastNotificationTime, pageLoadTime]);

  if (!actualRoomId) {
    return <div className="min-h-screen bg-white flex items-center justify-center text-black font-sans">Loading...</div>;
  }


  return (
    <div className="h-[100dvh] bg-white text-black font-sans flex flex-col overflow-hidden selection:bg-red-200 selection:text-black">
      <AnimatePresence>
        {showYourTurn && (
          <motion.div 
            key="your-turn-overlay"
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.1 }}
            className="fixed inset-0 z-[99999] flex items-center justify-center bg-green-500/90 backdrop-blur-sm pointer-events-auto"
          >
            {/* Circular X Close Button in top right */}
            <button 
              onClick={() => setShowYourTurn(false)}
              className="absolute top-6 right-6 p-3 bg-white/20 hover:bg-white/30 text-white rounded-full transition-all hover:scale-110 active:scale-95 cursor-pointer z-50"
              aria-label="Close"
            >
              <X className="w-6 h-6" />
            </button>

            <div className="text-center px-6">
              <h1 className="text-6xl sm:text-8xl font-black text-white tracking-widest uppercase drop-shadow-2xl">
                Your Turn!
              </h1>
              <p className="text-white text-xl sm:text-2xl font-bold mt-4 mb-8">Get ready to sing 🎤</p>
              
              <button
                onClick={() => setShowYourTurn(false)}
                className="px-8 py-3 bg-white hover:bg-green-50 text-green-600 rounded-full font-bold text-sm uppercase tracking-wider shadow-lg transition-all hover:scale-105 active:scale-95 cursor-pointer"
              >
                Let's Go!
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <NicknameModal 
        isOpen={showNickModal} 
        roomId={actualRoomId} 
        onJoined={() => setShowNickModal(false)} 
      />

      <SettingsModal 
        isOpen={showSettingsModal}
        onClose={() => setShowSettingsModal(false)}
        roomId={actualRoomId}
      />

      <QRModal 
        isOpen={showQRModal}
        onClose={() => setShowQRModal(false)}
        roomLink={roomLink}
        roomCode={currentRoom?.roomCode || roomId || '------'}
      />

      {!showNickModal && (
        <>
          <OfflineBanner />
          {/* Top Navigation Bar */}
          <header className="h-16 px-3 sm:px-6 border-b border-[#ff0000]/30 flex items-center justify-between bg-[#ff0000] z-20 shrink-0 sticky top-0">
            <div className="flex items-center gap-2 sm:gap-3">
              <div className="w-8 h-8 bg-[#FFFFFF] rounded-full flex items-center justify-center shadow-lg shrink-0">
                <SLogo className="w-4 h-4 text-black" />
              </div>
              <div className="flex flex-col hidden sm:flex">
                <h1 className="text-xl font-serif font-bold tracking-wider text-white leading-none">SONATA</h1>
                {isDisplayDevice && (
                  <div className="flex items-center gap-1 text-[9px] text-white/70 font-bold uppercase tracking-wider mt-0.5">
                    <Monitor className="w-2 h-2" />
                    Display
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-full border border-gray-100 shadow-sm shrink-0">
                <span className="text-[9px] font-display font-bold text-gray-400 uppercase tracking-widest hidden md:inline">Room Code:</span>
                <span className="text-[10px] sm:text-[11px] font-mono font-bold tracking-wider text-[#ff0000]">{currentRoom?.roomCode || '------'}</span>
              </div>
              
              <button 
                onClick={() => setShowQRModal(true)}
                className="p-1.5 sm:p-2 bg-white/10 hover:bg-white/20 rounded-full transition-colors text-white shrink-0"
                title="Room QR"
              >
                <QrCode className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>

              <button 
                onClick={() => setShowSettingsModal(true)}
                className="p-1.5 sm:p-2 bg-white/10 hover:bg-white/20 rounded-full transition-colors text-white relative shrink-0"
                title="Settings"
              >
                <SettingsIcon className="w-4 h-4 sm:w-5 sm:h-5" />
                {isHost && currentRoom?.pendingDisplayRequests && currentRoom.pendingDisplayRequests.length > 0 && (
                  <span className="absolute top-0.5 right-0.5 w-2 h-2 bg-yellow-400 border border-[#ff0000] rounded-full"></span>
                )}
              </button>
            </div>
          </header>

          {/* White spacing below the header */}
          <div className="h-[6px] bg-white border-b border-gray-100 shrink-0 select-none" />

          <main className="flex-1 flex flex-col lg:flex-row overflow-hidden">
            {/* Desktop Left / Mobile Main Stack */}
            <div className={`flex-1 flex flex-col min-w-0 ${!isTheater ? 'lg:border-r border-gray-200' : ''} h-full overflow-hidden`}>
              <div className={`flex-1 flex flex-col ${isTheater ? 'overflow-hidden bg-black' : 'overflow-y-auto custom-scrollbar bg-gray-50/50'}`}>
                
                {/* Mobile Profile Banner */}
                {!isTheater && (
                  <div className="lg:hidden p-4 bg-white border-b border-gray-100 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <button onClick={() => setShowSettingsModal(true)}>
                        {avatarUrl ? (
                           <div className="w-10 h-10 rounded-full overflow-hidden border border-black/10 bg-gray-50 flex items-center justify-center shadow-sm">
                              <img src={avatarUrl} alt={nickname} className="w-full h-full object-cover p-1 hover:scale-105 transition-transform" />
                           </div>
                        ) : (
                           <div className="w-10 h-10 bg-gray-100 rounded-full flex items-center justify-center text-[#ff0000] shadow-sm hover:scale-105 transition-transform">
                             <User className="w-5 h-5" />
                           </div>
                        )}
                      </button>
                      <button onClick={() => setShowSettingsModal(true)} className="text-left">
                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-0.5">Profile</p>
                        <p className="text-sm font-bold text-black">{nickname}</p>
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      {isHost ? (
                        <span className="px-2 py-0.5 bg-red-100 text-red-700 text-[9px] font-bold uppercase rounded border border-red-200">
                          Host
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 bg-gray-100 text-gray-600 text-[9px] font-bold uppercase rounded border border-gray-200">
                          Guest View
                        </span>
                      )}
                      <button 
                        onClick={handleLeaveRoom}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 rounded-xl transition-colors border border-red-200"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span className="text-[10px] font-bold uppercase tracking-wider">Leave</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Content Stack */}
                <div className={`flex flex-col ${isTheater ? 'gap-0 pb-0 h-full flex-1' : 'gap-6 pb-4'} lg:pt-0`}>
                  <div className={`flex flex-col ${isTheater ? 'gap-0 h-full flex-1' : 'gap-[10px]'}`}>
                    
                    {/* Search Section */}
                    {!isTheater && (
                      <div className="bg-white lg:bg-transparent px-0 lg:px-0 pt-0 pb-0">
                        <SongSearch 
                          roomId={actualRoomId} 
                          layoutMode="search" 
                          subStatus={subStatus}
                          onRequirePremium={() => {}}
                          onSearchOpenChange={(open) => { isSearchOpenRef.current = open; }}
                        />
                      </div>
                    )}

                    {/* Player */}
                    <div className={`${isTheater ? 'flex-1 h-full' : 'shrink-0'} bg-black flex flex-col`}>
                      <AppYoutubePlayer 
                        roomId={actualRoomId} 
                        isTheater={isTheater} 
                        onToggleTheater={() => setIsTheater(t => !t)} 
                        subStatus={subStatus}
                        onRequirePremium={() => {}}
                      />
                    </div>
                  </div>

                  {/* Mobile Only: Tabbed Queue, Chat, and People (Queue as default) */}
                  {!isTheater && (
                    <div className="lg:hidden flex flex-col px-4">
                      <div className="bg-white rounded-3xl border border-gray-200 shadow-sm overflow-hidden flex flex-col">
                        {/* Tab Header */}
                        <div className="flex border-b border-gray-200 bg-gray-50/80 shrink-0">
                          <button
                            onClick={() => setMobileActiveTab('queue')}
                            className={`flex-1 py-3 text-xs font-black uppercase tracking-wider border-b-2 text-center transition-all cursor-pointer ${
                              mobileActiveTab === 'queue'
                                ? 'border-[#ff0000] text-[#ff0000] bg-white font-black shadow-xs'
                                : 'border-transparent text-gray-500 hover:text-black hover:bg-gray-100/40'
                            }`}
                          >
                            Queue ({queue.filter(q => q.status === 'pending').length})
                          </button>
                          <button
                            onClick={() => setMobileActiveTab('chat')}
                            className={`flex-1 py-3 text-xs font-black uppercase tracking-wider border-b-2 text-center transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                              mobileActiveTab === 'chat'
                                ? 'border-[#ff0000] text-[#ff0000] bg-white font-black shadow-xs'
                                : 'border-transparent text-gray-500 hover:text-black hover:bg-gray-100/40'
                            }`}
                          >
                            Chat <span className="w-1.5 h-1.5 bg-[#ff0000] rounded-full animate-pulse" />
                          </button>
                          <button
                            onClick={() => setMobileActiveTab('people')}
                            className={`flex-1 py-3 text-xs font-black uppercase tracking-wider border-b-2 text-center transition-all cursor-pointer ${
                              mobileActiveTab === 'people'
                                ? 'border-[#ff0000] text-[#ff0000] bg-white font-black shadow-xs'
                                : 'border-transparent text-gray-500 hover:text-black hover:bg-gray-100/40'
                            }`}
                          >
                            People ({participants.length})
                          </button>
                        </div>

                        {/* Tab Body */}
                        <div className="min-h-[300px]">
                          {mobileActiveTab === 'queue' && (
                            <SharedQueue roomId={actualRoomId} />
                          )}
                          {mobileActiveTab === 'chat' && (
                            <div className="p-2">
                              <LiveInteractionsPanel roomId={actualRoomId} isSidebar={true} hideReactions={false} />
                            </div>
                          )}
                          {mobileActiveTab === 'people' && (
                            <div className="p-2">
                              <ParticipantList />
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Desktop Only: Recommendations */}
                  <div className="hidden lg:block lg:bg-transparent lg:px-0 lg:py-0">
                    {!isTheater && (
                      <SongSearch 
                        roomId={actualRoomId} 
                        layoutMode="recommendations" 
                        subStatus={subStatus}
                        onRequirePremium={() => {}}
                      />
                    )}
                  </div>

                  {/* Mobile Only: recommendations, social share, install, footer */}
                  {!isTheater && (
                    <div className="lg:hidden flex flex-col gap-6 px-[14px]">
                      {/* Recommendations */}
                      <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden pb-4 pt-1">
                        <SongSearch 
                          roomId={actualRoomId} 
                          layoutMode="recommendations" 
                          subStatus={subStatus}
                          onRequirePremium={() => {}}
                        />
                      </div>
                      
                      {/* Social Share Icons */}
                      <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
                        <SocialShare roomLink={roomLink} />
                      </div>

                      {/* Install Sonata */}
                      <div className="bg-gradient-to-br from-[#ff0000] to-[#cc0000] p-6 rounded-3xl shadow-lg text-white flex flex-col items-center text-center gap-4">
                        <div className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center shadow-inner">
                          <SLogo className="w-6 h-6 text-[#ff0000]" />
                        </div>
                        <div>
                          <p className="text-xs font-bold uppercase tracking-widest opacity-80 mb-1">
                            {isInstalled ? "App Installed" : "Get the app"}
                          </p>
                          <p className="text-sm font-medium mb-4">
                            {isInstalled ? "Sonata is ready on your device!" : "Install Sonata for the full Karaoke experience"}
                          </p>
                          <button
                            onClick={promptInstall}
                            className={`w-full py-3 rounded-xl font-bold text-xs uppercase tracking-wider transition-all hover:scale-[1.02] shadow-lg ${
                              isInstalled 
                                ? "bg-emerald-500 text-white hover:bg-emerald-600 shadow-emerald-500/10" 
                                : "bg-white text-[#ff0000] shadow-white/20"
                            }`}
                          >
                            {isInstalled ? "✓ Sonata Installed" : "Install Sonata"}
                          </button>
                        </div>
                      </div>
                      <Footer compact textColor="text-gray-400" className="mt-2 pb-6 opacity-80" />
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Right Sidebar: Desktop Only */}
            {!isTheater && (
              <aside className="hidden lg:flex w-full lg:w-80 xl:w-96 flex-col bg-white shrink-0 h-full overflow-hidden border-l border-gray-200 pb-4">
                <div className="flex-1 overflow-y-auto custom-scrollbar flex flex-col h-full">
                  {actualRoomId && (
                    <RoomSidebar 
                      roomId={actualRoomId} 
                      onLeaveClick={handleLeaveRoom} 
                      onSettingsClick={() => setShowSettingsModal(true)}
                    />
                  )}
                </div>
              </aside>
            )}
          </main>
        </>
      )}

      {/* Leave Confirmation Modal */}
      <AnimatePresence>
        {showLeaveModal && (
          <div key="room-leave-modal-wrapper" className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-md select-none">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl border border-gray-100 flex flex-col gap-4 text-center"
            >
              <div className="w-12 h-12 rounded-2xl bg-red-50 text-[#ff0000] flex items-center justify-center mx-auto mb-1 border border-red-100 shadow-inner">
                <LogOut className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-black text-gray-900 uppercase tracking-tight">Leave Room?</h3>
              <p className="text-xs text-gray-500 leading-relaxed font-medium">
                Are you sure you want to leave this Karaoke session? If you are the host, permissions will automatically be transferred to another active participant.
              </p>
              <div className="flex gap-3 mt-2">
                <button
                  onClick={() => setShowLeaveModal(false)}
                  className="flex-1 py-3 px-4 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs uppercase tracking-wider transition-colors"
                >
                  Stay
                </button>
                <button
                  onClick={async () => {
                    intentionalLeaveRef.current = true;
                    setShowLeaveModal(false);
                    if (actualRoomId) {
                      await leaveRoomSafely(actualRoomId, userId, isHost);
                    }
                    navigate('/', { replace: true });
                  }}
                  className="flex-1 py-3 px-4 rounded-xl bg-[#ff0000] hover:bg-[#cc0000] text-white font-bold text-xs uppercase tracking-wider transition-colors shadow-lg shadow-red-500/20 flex items-center justify-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" /> Leave
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Karaoke Score Popup for Guests and Host */}
      <KaraokeScoreModal roomId={actualRoomId} />
    </div>
  );
}
