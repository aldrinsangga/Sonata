import React, { useEffect, useState } from 'react';
import { Scanner } from '@yudiel/react-qr-scanner';
import { X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface QRScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScan: (code: string) => void;
}

export const QRScannerModal: React.FC<QRScannerModalProps> = ({ isOpen, onClose, onScan }) => {
  return (
    <AnimatePresence>
      {isOpen && (
        <div key="qr-scanner-modal-wrapper" className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-md">
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            className="relative w-full max-w-md bg-zinc-950 border-2 border-zinc-900 rounded-3xl overflow-hidden flex flex-col items-center"
          >
            <div className="w-full flex items-center justify-between p-4 border-b-2 border-zinc-900">
              <h3 className="font-bold text-white text-lg px-2">Scan QR Code</h3>
              <button 
                onClick={onClose}
                className="p-2 hover:bg-white/10 rounded-full transition-colors text-white/70 hover:text-white"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="w-full aspect-square bg-black relative">
              <Scanner 
                onScan={(result) => {
                  const text = Array.isArray(result) ? result[0]?.rawValue : (result as any)?.rawValue || result;
                  if (text && typeof text === 'string') {
                    onScan(text);
                  }
                }}
                onError={(err: any) => console.log('QR Scanner Error:', err)}
                components={{
                  audio: false,
                  onOff: false,
                  finder: true,
                }}
                styles={{
                  container: { width: '100%', height: '100%' }
                }}
              />
            </div>
            
            <div className="p-6 text-center text-champagne/70 text-sm">
              Point your camera at the room's QR code to join instantly.
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
