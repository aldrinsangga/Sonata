import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { SLogo } from './SLogo';
import { useAppStore, ANIMAL_AVATARS } from '../store';
import { joinRoomParticipant } from '../lib/roomService';
import { Check } from 'lucide-react';

interface NicknameModalProps {
  isOpen: boolean;
  roomId: string;
  onJoined: () => void;
}

export default function NicknameModal({ isOpen, roomId, onJoined }: NicknameModalProps) {
  const { userId, nickname, setNickname, avatarUrl, setAvatarUrl, isHost, setIsDisplayDevice } = useAppStore();
  const [localName, setLocalName] = useState(nickname);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [isJoining, setIsJoining] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!localName.trim() || !agreedToTerms) return;
    setIsJoining(true);
    try {
      const activeAvatar = avatarUrl || ANIMAL_AVATARS[Math.floor(Math.random() * ANIMAL_AVATARS.length)];
      setNickname(localName);
      setAvatarUrl(activeAvatar);
      if (!isHost) setIsDisplayDevice(false);
      await joinRoomParticipant(roomId, userId, localName, isHost, activeAvatar);
      onJoined();
    } catch (err) {
      console.error('Failed to join room', err);
    } finally {
      setIsJoining(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/60 backdrop-blur-md p-4">
      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="bg-zinc-950 border-2 border-zinc-900 p-6 sm:p-8 rounded-3xl w-full max-w-md flex flex-col items-center max-h-[90vh] overflow-y-auto custom-scrollbar"
      >
        <div className="w-16 h-16 shrink-0 rounded-2xl bg-[#ff0000] flex items-center justify-center mb-6 shadow-lg shadow-primary/20">
          <SLogo className="w-8 h-8 text-accent" />
        </div>
        <h2 className="text-3xl font-bold text-champagne mb-2 text-center">Join the Party</h2>
        <p className="text-champagne/60 text-center mb-6 text-sm">Enter a nickname to let others know who is singing.</p>

        <form onSubmit={handleSubmit} className="w-full flex flex-col gap-6">
          <div className="space-y-3">
            <label className="text-sm font-bold text-champagne/80 tracking-widest uppercase">Nickname</label>
            <input 
              type="text" 
              placeholder="Your Nickname" 
              value={localName}
              onChange={(e) => setLocalName(e.target.value)}
              className="w-full py-4 px-6 rounded-xl bg-black border-2 border-zinc-800 text-center text-xl focus:outline-none focus:border-accent text-champagne"
              maxLength={20}
            />
          </div>

          <div className="flex items-start gap-3 text-left">
            <input 
              type="checkbox"
              id="terms-agree"
              checked={agreedToTerms}
              onChange={(e) => setAgreedToTerms(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-zinc-800 bg-black text-accent focus:ring-accent accent-amber-400 shrink-0 cursor-pointer"
            />
            <label htmlFor="terms-agree" className="text-xs text-champagne/80 leading-snug cursor-pointer select-none">
              I have read and agree to the{' '}
              <a 
                href="/terms" 
                target="_blank" 
                rel="noopener noreferrer" 
                className="underline text-accent hover:text-white font-semibold"
                onClick={(e) => e.stopPropagation()}
              >
                Terms & Conditions
              </a>{' '}
              and{' '}
              <a 
                href="/privacy" 
                target="_blank" 
                rel="noopener noreferrer" 
                className="underline text-accent hover:text-white font-semibold"
                onClick={(e) => e.stopPropagation()}
              >
                Privacy Policy
              </a>.
            </label>
          </div>

          <button 
            type="submit"
            disabled={isJoining || localName.trim().length === 0 || !agreedToTerms}
            className="w-full py-4 px-6 rounded-xl bg-accent text-black font-bold text-lg hover:bg-yellow-400 transition-colors disabled:opacity-50 cursor-pointer"
          >
            {isJoining ? 'Joining...' : "Let's Sing"}
          </button>
        </form>
      </motion.div>
    </div>
  );
}
