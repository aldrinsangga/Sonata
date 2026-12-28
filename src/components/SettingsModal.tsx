import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Settings, User, Monitor, Search, Shield, LifeBuoy, Check } from 'lucide-react';
import { useAppStore, ANIMAL_AVATARS } from '../store';
import { doc, updateDoc, setDoc, getDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { openCrispChat } from '../lib/crisp';
import { upsertUserProfile } from '../lib/roomService';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  roomId: string;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose, roomId }) => {
  const { nickname, setNickname, avatarUrl, setAvatarUrl, userId, setIsDisplayDevice, autoKaraoke, setAutoKaraoke, isHost, currentRoom, addToast } = useAppStore();
  const [tempNickname, setTempNickname] = useState(nickname);
  const [tempAvatarUrl, setTempAvatarUrl] = useState(avatarUrl);
  const [tempAutoKaraoke, setTempAutoKaraoke] = useState(autoKaraoke);
  const [tempMaxPending, setTempMaxPending] = useState(currentRoom?.settings?.maxPendingPerUser?.toString() || '3');
  const [tempMaxConsecutive, setTempMaxConsecutive] = useState(currentRoom?.settings?.maxConsecutivePerUser?.toString() || '4');
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState('');

  const hasChanges =
    tempNickname.trim() !== nickname ||
    tempAvatarUrl !== avatarUrl ||
    tempAutoKaraoke !== autoKaraoke ||
    (isHost && (
      tempMaxPending !== (currentRoom?.settings?.maxPendingPerUser?.toString() || '3') ||
      tempMaxConsecutive !== (currentRoom?.settings?.maxConsecutivePerUser?.toString() || '4')
    ));

  React.useEffect(() => {
    if (isOpen) {
      setTempNickname(nickname);
      setTempAvatarUrl(avatarUrl);
      setTempAutoKaraoke(autoKaraoke);
      if (currentRoom?.settings) {
        setTempMaxPending(currentRoom.settings.maxPendingPerUser?.toString() || '3');
        setTempMaxConsecutive(currentRoom.settings.maxConsecutivePerUser?.toString() || '4');
      }
      setSaveSuccess(false);
      setSaveError('');
    }
  }, [isOpen, nickname, avatarUrl, autoKaraoke, currentRoom?.settings]);

  const handleSaveAllSettings = async () => {
    if (!hasChanges || isSaving) return;
    setIsSaving(true);
    setSaveSuccess(false);
    setSaveError('');
    try {
      // 1. Profile / Nickname / Avatar
      const participantUpdates: Record<string, any> = { lastSeen: Date.now() };
      let participantChanged = false;
      if (tempNickname.trim() && tempNickname.trim() !== nickname) {
        participantUpdates.nickname = tempNickname.trim();
        setNickname(tempNickname.trim());
        participantChanged = true;
      }
      if (tempAvatarUrl && tempAvatarUrl !== avatarUrl) {
        participantUpdates.avatarUrl = tempAvatarUrl;
        setAvatarUrl(tempAvatarUrl);
        participantChanged = true;
      }
      if (participantChanged) {
        const participantDocRef = doc(db, `rooms/${roomId}/participants`, userId);
        await setDoc(participantDocRef, participantUpdates, { merge: true });
        await upsertUserProfile({
          userId,
          nickname: participantUpdates.nickname || nickname,
          role: isHost ? 'host' : 'guest',
          avatarUrl: participantUpdates.avatarUrl || avatarUrl,
          roomId,
        });
      }

      // 2. Auto Karaoke search filter
      if (tempAutoKaraoke !== autoKaraoke) {
        setAutoKaraoke(tempAutoKaraoke);
      }

      // 3. Host room settings
      if (isHost && currentRoom) {
        const roomRef = doc(db, `rooms/${roomId}`);
        const newMaxPending = Math.min(20, Math.max(1, parseInt(tempMaxPending) || 3));
        const newMaxConsecutive = Math.min(20, Math.max(1, parseInt(tempMaxConsecutive) || 4));

        await updateDoc(roomRef, {
          'settings.maxPendingPerUser': newMaxPending,
          'settings.maxConsecutivePerUser': newMaxConsecutive
        });
      }

      setSaveSuccess(true);
      addToast("Settings saved successfully!", "success");
      setTimeout(() => setSaveSuccess(false), 2500);
    } catch (err) {
      console.error("Error saving all settings:", err);
      setSaveError("Failed to save settings");
      addToast("Failed to save settings.", "error");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveNickname = async () => {
    if (!tempNickname.trim()) return;

    setIsSaving(true);
    setSaveSuccess(false);
    setSaveError('');
    try {
      const participantDocRef = doc(db, `rooms/${roomId}/participants`, userId);
      await setDoc(participantDocRef, { nickname: tempNickname.trim(), lastSeen: Date.now() }, { merge: true });
      await upsertUserProfile({
        userId,
        nickname: tempNickname.trim(),
        role: isHost ? 'host' : 'guest',
        avatarUrl,
        roomId,
      });

      setNickname(tempNickname.trim());
      setSaveSuccess(true);
      addToast("Nickname updated.");

      setTimeout(() => setSaveSuccess(false), 2000);
    } catch (error) {
      console.error("Error updating nickname:", error);
      setSaveError("Failed to save name. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateRoomSetting = async (key: string, value: any) => {
    if (!isHost || !currentRoom) return;
    try {
      const roomRef = doc(db, `rooms/${roomId}`);
      await updateDoc(roomRef, {
        [`settings.${key}`]: value
      });
    } catch (error) {
      console.error(`Error updating room setting ${key}:`, error);
    }
  };

  const handleRequestDisplayDevice = async () => {
    if (isHost) {
      return;
    }

    try {
      const roomRef = doc(db, `rooms/${roomId}`);
      const currentRequests = currentRoom?.pendingDisplayRequests || [];
      if (!currentRequests.some(r => r.userId === userId)) {
        await setDoc(roomRef, {
          pendingDisplayRequests: [...currentRequests, {
            userId,
            nickname,
            timestamp: Date.now()
          }]
        }, { merge: true });
        addToast("Host request sent to current host.", "info");
      } else {
        addToast("Request already sent.", "info");
      }
    } catch (error) {
      console.error(error);
      addToast("Failed to send request.", "error");
    }
  };

  const adjustSetting = (key: 'maxPendingPerUser' | 'maxConsecutivePerUser', delta: number) => {
    if (!currentRoom) return;
    const currentVal = parseInt(key === 'maxPendingPerUser' ? tempMaxPending : tempMaxConsecutive) || (key === 'maxPendingPerUser' ? 3 : 4);
    const newVal = Math.min(20, Math.max(1, currentVal + delta));

    if (key === 'maxPendingPerUser') setTempMaxPending(newVal.toString());
    else setTempMaxConsecutive(newVal.toString());
  };

  const handleApproveDisplayRequest = async (reqUserId: string) => {
    if (!isHost || !currentRoom) return;
    try {
      const roomRef = doc(db, `rooms/${roomId}`);
      const currentRequests = currentRoom?.pendingDisplayRequests || [];

      const oldHostRef = doc(db, `rooms/${roomId}/participants`, userId);
      await updateDoc(oldHostRef, { role: 'guest' });

      const newHostRef = doc(db, `rooms/${roomId}/participants`, reqUserId);
      await updateDoc(newHostRef, { role: 'host' });

      let newHostIsPremium = false;
      try {
        const userSnap = await getDoc(doc(db, "users", reqUserId));
        if (userSnap.exists()) {
          const uData = userSnap.data();
          if (uData?.subscription?.status === "premium_active") {
            newHostIsPremium = true;
          }
        }
      } catch (e) {
        console.error("Error checking new host premium status:", e);
      }

      await updateDoc(roomRef, {
        hostId: reqUserId,
        isPremium: newHostIsPremium,
        "settings.queueLimit": newHostIsPremium ? 200 : 50,
        pendingDisplayRequests: currentRequests.filter(r => r.userId !== reqUserId)
      });

      await upsertUserProfile({
        userId: reqUserId,
        role: 'host',
        roomId,
        forceRole: true,
      });

      useAppStore.getState().setIsHost(false);
      setIsDisplayDevice(false);

      addToast("Host request approved. You are now a guest.", "info");
      onClose();
    } catch (error) {
      console.error(error);
      addToast("Failed to approve request.", "error");
    }
  };

  const handleDenyDisplayRequest = async (reqUserId: string) => {
    if (!isHost) return;
    try {
      const roomRef = doc(db, `rooms/${roomId}`);
      const currentRequests = currentRoom?.pendingDisplayRequests || [];

      await setDoc(roomRef, {
        pendingDisplayRequests: currentRequests.filter(r => r.userId !== reqUserId)
      }, { merge: true });
      addToast("Host request denied.", "info");
    } catch (error) {
      console.error(error);
      addToast("Failed to deny request.", "error");
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div key="settings-modal-wrapper" className="fixed inset-0 z-[99999] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/60 backdrop-blur-md"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            className="relative w-full max-w-md bg-white text-black border-2 border-zinc-200 rounded-3xl overflow-hidden shadow-sm flex flex-col max-h-[90vh]"
          >
            {/* Header */}
            <div className="bg-[#ff0000] p-4 sm:p-6 flex items-center justify-between shrink-0 sticky top-0 z-30 shadow-xs">
              <div className="flex items-center gap-2.5 sm:gap-3 text-white min-w-0">
                <Settings className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
                <h2 className="text-lg sm:text-xl font-display font-black tracking-tighter uppercase truncate">Settings</h2>
              </div>
              <div className="flex items-center gap-2">
                {saveSuccess && (
                  <span className="text-white text-xs font-bold bg-green-600 px-2.5 py-1 rounded-lg">Saved!</span>
                )}
                {saveError && (
                  <span className="text-white text-xs font-bold bg-black/60 px-2.5 py-1 rounded-lg">{saveError}</span>
                )}
                <button
                  onClick={handleSaveAllSettings}
                  disabled={!hasChanges || isSaving}
                  className={`px-3.5 sm:px-4 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all shadow-sm flex items-center gap-1.5 ${
                    hasChanges && !isSaving
                      ? "bg-white text-[#ff0000] hover:bg-gray-100 hover:scale-105 active:scale-95 cursor-pointer shadow-md"
                      : "bg-white/20 text-white/50 cursor-not-allowed border border-white/20"
                  }`}
                  title={hasChanges ? "Save all changes" : "No changes to save"}
                >
                  {isSaving ? "Saving..." : saveSuccess ? "Saved ✓" : "Save Changes"}
                </button>
                <button
                  onClick={onClose}
                  className="p-1.5 sm:p-2 hover:bg-white/10 rounded-full transition-colors text-white cursor-pointer"
                  title="Close Settings"
                >
                  <X className="w-5 h-5 sm:w-6 sm:h-6" />
                </button>
              </div>
            </div>

            {/* Content */}
            <div className="overflow-y-auto custom-scrollbar flex-1 relative">
              <div className="p-6 space-y-8">
                {/* Profile */}
                <section className="space-y-4">
                  <div className="flex items-center gap-2 text-gray-400">
                    <User className="w-4 h-4" />
                    <span className="text-xs font-bold uppercase tracking-widest">Profile</span>
                  </div>
                  <div className="space-y-3">
                    <label className="block text-sm font-medium text-gray-700">Your Name:</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={tempNickname}
                        onChange={(e) => setTempNickname(e.target.value)}
                        onBlur={() => {
                          if (tempNickname !== nickname) {
                            handleSaveNickname();
                          }
                        }}
                        className="flex-1 px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:border-[#ff0000] text-black"
                        placeholder="Enter new name"
                        maxLength={20}
                      />
                      <button
                        onClick={handleSaveNickname}
                        disabled={isSaving || !tempNickname.trim() || (tempNickname === nickname && !saveSuccess)}
                        className={`px-6 py-2 text-white font-bold rounded-xl transition-all ${
                          saveSuccess ? 'bg-green-500' : 'bg-[#ff0000] hover:bg-[#cc0000]'
                        } disabled:opacity-50 min-w-[80px]`}
                      >
                        {isSaving ? '...' : saveSuccess ? '✓' : 'Save'}
                      </button>
                    </div>
                    {saveError && (
                      <p className="text-xs text-red-500 mt-1">{saveError}</p>
                    )}
                  </div>

                  <div className="space-y-3 mt-6">
                    <label className="block text-sm font-medium text-gray-700">Choose Avatar:</label>
                    <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                      {ANIMAL_AVATARS.map((url, i) => (
                        <div
                          key={`avatar-${i}`}
                          onClick={() => {
                            setTempAvatarUrl(url);
                          }}
                          className={`relative cursor-pointer rounded-xl overflow-hidden aspect-square border-2 transition-all ${(tempAvatarUrl || avatarUrl) === url ? 'border-[#ff0000] scale-105 shadow-md shadow-[#ff0000]/20' : 'border-transparent opacity-60 hover:opacity-100 hover:scale-105 bg-black/5'}`}
                        >
                          <img src={url} alt={`Avatar ${i + 1}`} className="w-full h-full object-cover p-1" />
                          {(tempAvatarUrl || avatarUrl) === url && (
                            <div className="absolute inset-0 bg-[#ff0000]/10 flex items-center justify-center">
                              <Check className="w-4 h-4 sm:w-6 sm:h-6 text-[#ff0000] drop-shadow-md" />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </section>

                {/* Display Device Toggle */}
                <section className="space-y-4">
                  <div className="flex items-center gap-2 text-gray-400">
                    <Monitor className="w-4 h-4" />
                    <span className="text-xs font-bold uppercase tracking-widest">Display Mode</span>
                  </div>
                  <div className="flex items-center justify-between p-4 bg-gray-50 rounded-2xl border border-gray-100">
                    <div className="space-y-1">
                      <p className="font-bold text-gray-900">Become a Host</p>
                      <p className="text-xs text-gray-500 max-w-[200px]">
                        {(!isHost && currentRoom?.pendingDisplayRequests?.some(r => r.userId === userId))
                          ? "Request pending host approval..."
                          : "Submit a request to become a host. The current host must approve your request before the host role is activated and visible on your account."}
                      </p>
                    </div>
                    <button
                      onClick={handleRequestDisplayDevice}
                      disabled={isHost || currentRoom?.pendingDisplayRequests?.some(r => r.userId === userId)}
                      className={`relative w-12 h-6 rounded-full transition-colors disabled:opacity-50 ${isHost ? 'bg-[#ff0000]' : 'bg-gray-300'}`}
                    >
                      <motion.div
                        animate={{ x: isHost ? 24 : 4 }}
                        className="absolute top-1 w-4 h-4 bg-white rounded-full shadow-sm"
                      />
                    </button>
                  </div>
                </section>

                {/* Auto Search Toggle */}
                <section className="space-y-4">
                  <div className="flex items-center gap-2 text-gray-400">
                    <Search className="w-4 h-4" />
                    <span className="text-xs font-bold uppercase tracking-widest">Search Options</span>
                  </div>
                  <div className="flex items-center justify-between p-4 bg-gray-50 rounded-2xl border border-gray-100">
                    <div className="space-y-1">
                      <p className="font-bold text-gray-900">Only Search for Karaoke Videos</p>
                      <div className="text-xs text-gray-500 max-w-[200px] space-y-2">
                        <p>Enable this option to show only karaoke videos in search results. When disabled, you can search for and play both karaoke and non-karaoke videos.</p>
                        <p>Note: Some videos may not appear in search results due to privacy settings set by the uploader.</p>
                      </div>
                    </div>
                    <button
                      onClick={() => setTempAutoKaraoke(!tempAutoKaraoke)}
                      className={`relative w-12 h-6 rounded-full transition-colors ${tempAutoKaraoke ? 'bg-[#ff0000]' : 'bg-gray-200'}`}
                    >
                      <motion.div
                        animate={{ x: tempAutoKaraoke ? 24 : 4 }}
                        className="absolute top-1 w-4 h-4 bg-white rounded-full shadow-sm"
                      />
                    </button>
                  </div>
                </section>

                {/* Host Settings */}
                {isHost && currentRoom && (
                  <section className="space-y-4">
                    <div className="flex flex-col gap-1 border-t border-gray-100 pt-6">
                      <div className="flex items-center gap-2 text-[#ff0000]">
                        <Shield className="w-4 h-4" />
                        <span className="text-xs font-bold uppercase tracking-widest">Host Settings</span>
                      </div>
                    </div>

                    <div className="space-y-4">
                      {/* Pending Host Requests */}
                      {currentRoom?.pendingDisplayRequests && currentRoom.pendingDisplayRequests.length > 0 && (
                        <div className="p-4 bg-orange-50/50 rounded-2xl border border-orange-100">
                          <div className="flex flex-col gap-3">
                            <div className="space-y-1">
                              <p className="font-bold text-gray-900 leading-tight">Pending Host Requests</p>
                              <p className="text-xs text-gray-500">
                                These guests want to become the host. Approving will transfer your host role.
                              </p>
                            </div>
                            <div className="space-y-2 mt-2">
                              {currentRoom.pendingDisplayRequests.map((req, idx) => (
                                <div key={`pending-req-${req.userId}-${idx}`} className="flex items-center justify-between p-3 bg-white border border-orange-200 rounded-xl">
                                  <span className="text-sm font-bold">{req.nickname}</span>
                                  <div className="flex items-center gap-2">
                                    <button onClick={() => handleDenyDisplayRequest(req.userId)} className="px-3 py-1.5 text-xs font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-lg">Deny</button>
                                    <button onClick={() => handleApproveDisplayRequest(req.userId)} className="px-3 py-1.5 text-xs font-bold text-white bg-green-500 hover:bg-green-600 rounded-lg">Accept</button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Max Pending per user */}
                      <div className="p-4 bg-red-50/50 rounded-2xl border border-red-100">
                        <div className="flex flex-col gap-3">
                          <div className="space-y-1">
                            <p className="font-bold text-gray-900 leading-tight">Maximum pending songs per user</p>
                            <p className="text-xs text-gray-500">
                              Limit the number of songs a single user can have pending in the queue.
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button onClick={() => adjustSetting('maxPendingPerUser', -1)} className="w-8 h-8 flex items-center justify-center bg-white border border-red-200 rounded-lg text-red-500 font-bold hover:bg-red-50 active:scale-95 transition-transform">-</button>
                            <input
                              type="number"
                              min="1"
                              max="20"
                              value={tempMaxPending}
                              onChange={(e) => {
                                setTempMaxPending(e.target.value);
                                if (parseInt(e.target.value)) handleUpdateRoomSetting('maxPendingPerUser', Math.min(20, Math.max(1, parseInt(e.target.value))));
                              }}
                              className="w-14 px-1 py-1.5 bg-white border border-red-200 rounded-lg focus:outline-none focus:border-[#ff0000] text-black font-bold text-center no-spinners"
                            />
                            <button onClick={() => adjustSetting('maxPendingPerUser', 1)} className="w-8 h-8 flex items-center justify-center bg-white border border-red-200 rounded-lg text-red-500 font-bold hover:bg-red-50 active:scale-95 transition-transform">+</button>
                          </div>
                        </div>
                      </div>

                      {/* Max Consecutive per user */}
                      <div className="p-4 bg-red-50/50 rounded-2xl border border-red-100">
                        <div className="flex flex-col gap-3">
                          <div className="space-y-1">
                            <p className="font-bold text-gray-900 leading-tight">Maximum consecutive songs</p>
                            <p className="text-xs text-gray-500">
                              Limit how many songs a user can queue back-to-back before someone else must play.
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button onClick={() => adjustSetting('maxConsecutivePerUser', -1)} className="w-8 h-8 flex items-center justify-center bg-white border border-red-200 rounded-lg text-red-500 font-bold hover:bg-red-50 active:scale-95 transition-transform">-</button>
                            <input
                              type="number"
                              min="1"
                              max="20"
                              value={tempMaxConsecutive}
                              onChange={(e) => {
                                setTempMaxConsecutive(e.target.value);
                                if (parseInt(e.target.value)) handleUpdateRoomSetting('maxConsecutivePerUser', Math.min(20, Math.max(1, parseInt(e.target.value))));
                              }}
                              className="w-14 px-1 py-1.5 bg-white border border-red-200 rounded-lg focus:outline-none focus:border-[#ff0000] text-black font-bold text-center no-spinners"
                            />
                            <button onClick={() => adjustSetting('maxConsecutivePerUser', 1)} className="w-8 h-8 flex items-center justify-center bg-white border border-red-200 rounded-lg text-red-500 font-bold hover:bg-red-50 active:scale-95 transition-transform">+</button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </section>
                )}
              </div>
            </div>

            <div className="p-6 border-t border-gray-100 bg-gray-50 shrink-0">
              <button
                onClick={() => openCrispChat()}
                className="w-full py-4 bg-[#ff0000] hover:bg-[#cc0000] text-white rounded-xl font-bold transition-colors flex items-center justify-center gap-2 text-sm shadow-sm cursor-pointer"
              >
                <LifeBuoy className="w-4 h-4 text-white" />
                <span>Contact Support (Live Chat)</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
