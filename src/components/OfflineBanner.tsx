import React from 'react';
import { WifiOff, Loader2 } from 'lucide-react';
import { useAppStore } from '../store';
import { motion, AnimatePresence } from 'motion/react';

export function OfflineBanner() {
  const { isOnline } = useAppStore();

  return (
    <AnimatePresence>
      {!isOnline && (
        <motion.div
          key="offline-banner"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          className="bg-amber-500 text-black px-4 py-2.5 text-xs font-bold flex items-center justify-center gap-2.5 shadow-md border-b border-amber-600/30 z-50 shrink-0 select-none"
        >
          <div className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 text-black animate-pulse shrink-0" />
            <Loader2 className="w-3.5 h-3.5 text-black animate-spin shrink-0" />
            <span className="uppercase tracking-wider font-extrabold text-[11px] sm:text-xs">
              Waiting for connection...
            </span>
          </div>
          <span className="hidden md:inline text-[10px] opacity-80 font-medium border-l border-black/20 pl-2">
            Search and song requests disabled. Queue kept intact.
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default OfflineBanner;
