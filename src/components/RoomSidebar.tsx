import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { QrCode, Link as LinkIcon, Settings, LogOut, Check } from 'lucide-react';
import { useAppStore } from '../store';
import SharedQueue from './SharedQueue';
import ParticipantList from './ParticipantList';
import { Footer } from './Footer';
import { motion, AnimatePresence } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { LiveInteractionsPanel } from './LiveInteractions';
import { usePWAInstall } from './PWAInstallProvider';

import { leaveRoomSafely } from '../lib/roomService';

export default function RoomSidebar({ 
  roomId, 
  onLeaveClick, 
  onSettingsClick 
}: { 
  roomId: string; 
  onLeaveClick?: () => void; 
  onSettingsClick?: () => void; 
}) {
  const { currentRoom, isHost, queue, participants, addToast, userId } = useAppStore();
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<'queue' | 'chat' | 'people' | 'settings'>('queue');
  const navigate = useNavigate();
  const { promptInstall, isInstalled } = usePWAInstall();

  const roomLink = window.location.origin + `/room/${currentRoom?.roomCode || roomId}`;

  const handleCopy = () => {
    navigator.clipboard.writeText(roomLink).then(() => {
      setCopied(true);
      addToast("Room link copied to clipboard!");
      setTimeout(() => setCopied(false), 2000);
    }).catch((err) => {
      console.error(err);
      addToast("Failed to copy link", "error");
    });
  };

  const leaveRoom = async () => {
    if (onLeaveClick) {
      onLeaveClick();
    } else {
      await leaveRoomSafely(roomId, userId, isHost);
      navigate('/');
    }
  };

  return (
    <div className="flex flex-col h-full w-full bg-white select-none">
      {/* QR Section */}
      <div className="p-4 border-b border-gray-200 text-center flex flex-col items-center shrink-0">
        <div className="inline-block p-2 bg-white rounded-2xl mb-3 shadow-md border border-gray-100 hover:scale-105 transition-transform">
          <QRCodeSVG value={roomLink} size={100} fgColor="#000000" />
        </div>
        <p className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-3">SCAN TO JOIN ROOM</p>
        <div className="flex flex-col gap-2 w-full max-w-[280px]">
          {/* Status Label */}
          <div className="flex justify-center w-full mb-1">
            {isHost ? (
              <span className="px-3 py-0.5 bg-red-100 text-red-700 text-[10px] font-bold uppercase tracking-wider rounded border border-red-200">
                Host Mode
              </span>
            ) : (
              <span className="px-3 py-0.5 bg-gray-100 text-gray-600 text-[10px] font-bold uppercase tracking-wider rounded border border-gray-200">
                Guest View
              </span>
            )}
          </div>
          <div className="flex gap-2 w-full">
            <button 
              onClick={handleCopy}
              className="flex-1 flex items-center justify-center gap-1 py-1.5 bg-black hover:bg-gray-800 rounded-xl border border-gray-200 text-[10px] font-bold uppercase text-white transition-all shadow-xs cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-green-400" /> : <LinkIcon className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Link'}
            </button>
            <button 
              onClick={leaveRoom}
              className="flex-1 flex items-center justify-center gap-1 py-1.5 bg-red-50 hover:bg-red-100 rounded-xl border border-red-200 text-[10px] font-bold uppercase text-[#ff0000] transition-all shadow-xs cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Leave
            </button>
          </div>
        </div>
      </div>

      {/* Sidebar Tabs Controls */}
      <div className="flex border-b border-gray-200 bg-gray-50/50 shrink-0">
        <button
          onClick={() => setActiveTab('queue')}
          className={`flex-1 py-3 text-[10px] font-black uppercase tracking-wider border-b-2 text-center transition-all ${
            activeTab === 'queue'
              ? 'border-[#ff0000] text-[#ff0000] bg-white font-black shadow-xs'
              : 'border-transparent text-gray-500 hover:text-black hover:bg-gray-100/30'
          }`}
        >
          Queue ({queue.filter(q => q.status === 'pending').length})
        </button>
        <button
          onClick={() => setActiveTab('chat')}
          className={`flex-1 py-3 text-[10px] font-black uppercase tracking-wider border-b-2 text-center transition-all flex items-center justify-center gap-1 ${
            activeTab === 'chat'
              ? 'border-[#ff0000] text-[#ff0000] bg-white font-black shadow-xs'
              : 'border-transparent text-gray-500 hover:text-black hover:bg-gray-100/30'
          }`}
        >
          Live Chat <span className="w-1.5 h-1.5 bg-[#ff0000] rounded-full" />
        </button>
        <button
          onClick={() => setActiveTab('people')}
          className={`flex-1 py-3 text-[10px] font-black uppercase tracking-wider border-b-2 text-center transition-all ${
            activeTab === 'people'
              ? 'border-[#ff0000] text-[#ff0000] bg-white font-black shadow-xs'
              : 'border-transparent text-gray-500 hover:text-black hover:bg-gray-100/30'
          }`}
        >
          People ({participants.length})
        </button>
      </div>

      {/* Sidebar Tab Contents wrapper */}
      <div className="flex-1 overflow-y-auto flex flex-col min-h-0 bg-white">
        {activeTab === 'queue' && (
          <div className="flex-1 overflow-y-auto custom-scrollbar flex flex-col h-full">
            <SharedQueue roomId={roomId} />
          </div>
        )}
        
        {activeTab === 'chat' && (
          <LiveInteractionsPanel roomId={roomId} isSidebar={true} hideReactions={false} />
        )}
        
        {activeTab === 'people' && (
          <div className="flex-1 overflow-y-auto custom-scrollbar flex flex-col h-full">
            <ParticipantList />
          </div>
        )}
      </div>

      {/* Install Sonata section */}
      <div className="p-4 border-t border-gray-200 bg-gray-50 flex flex-col items-center justify-center shrink-0">
        <p className="text-[10px] font-bold uppercase tracking-widest text-center text-gray-500 mb-2">
          {isInstalled ? "Sonata is ready on your device" : "Install Sonata for the full Karaoke experience"}
        </p>
        <button
          onClick={promptInstall}
          className={`w-full py-2 rounded font-bold text-xs uppercase tracking-wider transition-colors shadow-sm ${
            isInstalled 
              ? "bg-green-600 hover:bg-green-700 text-white" 
              : "bg-[#ff0000] hover:bg-[#cc0000] text-white"
          }`}
        >
          {isInstalled ? "✓ Sonata Installed" : "Install Sonata"}
        </button>
      </div>
      <Footer compact textColor="text-black" className="py-2 bg-gray-50 border-t border-gray-100 shrink-0" />
    </div>
  );
}
