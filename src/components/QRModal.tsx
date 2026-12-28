import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, QrCode, Copy, Check, Printer } from 'lucide-react';
import { QRCodeSVG, QRCodeCanvas } from 'qrcode.react';

interface QRModalProps {
  isOpen: boolean;
  onClose: () => void;
  roomLink: string;
  roomCode: string;
  description?: string;
  showPrint?: boolean;
}

export const QRModal: React.FC<QRModalProps> = ({ isOpen, onClose, roomLink, roomCode, description, showPrint }) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const handleCopy = async (text: string, type: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 2000);
      } else {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2000);
      }
    } catch (err) {
      console.error('Failed to copy text: ', err);
    }
  };

  const handleDownloadQR = () => {
    const qrCanvas = document.getElementById('qr-modal-canvas-hidden') as HTMLCanvasElement;
    if (!qrCanvas) return;

    const printableCanvas = document.createElement('canvas');
    const ctx = printableCanvas.getContext('2d');
    if (!ctx) return;

    printableCanvas.width = 1400; // 1400
    printableCanvas.height = 1650; // Total height

    // Red background with a subtle gradient
    const gradient = ctx.createLinearGradient(0, 0, 0, printableCanvas.height);
    gradient.addColorStop(0, '#ff0000');
    gradient.addColorStop(1, '#b30000');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, printableCanvas.width, printableCanvas.height);

    // Decorative background shapes to make it not boring
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.beginPath();
    ctx.arc(printableCanvas.width, 0, 600, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(0, printableCanvas.height, 800, 0, Math.PI * 2);
    ctx.fill();
    
    // Abstract musical-like diagonal lines
    ctx.lineWidth = 15;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.beginPath();
    ctx.moveTo(0, printableCanvas.height / 2);
    ctx.lineTo(printableCanvas.width, printableCanvas.height / 2 - 400);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, printableCanvas.height / 2 + 100);
    ctx.lineTo(printableCanvas.width, printableCanvas.height / 2 - 300);
    ctx.stroke();

    // Draw Title (Bigger and with more spacing)
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 140px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    
    // Text drop shadow for better readability
    ctx.shadowColor = 'rgba(0, 0, 0, 0.3)';
    ctx.shadowBlur = 15;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 8;
    
    ctx.fillText('SCAN TO', printableCanvas.width / 2, 260);
    ctx.fillText('REQUEST SONGS', printableCanvas.width / 2, 420);

    // Subtle shadow for the QR Code border
    ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 15;
    ctx.shadowOffsetX = 0;

    // Draw white border for QR
    const qrBorderSize = 860;
    const qrBorderX = (printableCanvas.width - qrBorderSize) / 2;
    const qrBorderY = 560;
    
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(qrBorderX, qrBorderY, qrBorderSize, qrBorderSize, 40);
    ctx.fill();

    // Reset shadow so QR and text don't have this box shadow
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.shadowColor = 'transparent';

    // Draw QR Code
    // Make QR smaller inside the white border
    const qrDrawSize = 780; 
    const qrDrawX = qrBorderX + 40;
    const qrDrawY = qrBorderY + 40;
    ctx.drawImage(qrCanvas, qrDrawX, qrDrawY, qrDrawSize, qrDrawSize);

    // Draw "Powered by Sonata" at the bottom
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.font = '600 40px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Powered by Sonata', printableCanvas.width / 2, printableCanvas.height - 80);

    const dataUrl = printableCanvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `request-songs-qr-${roomCode}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div key="qr-modal-wrapper" className="fixed inset-0 z-[99999] overflow-y-auto p-4 sm:p-6 flex min-h-full items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-md z-0"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            className="relative z-10 w-full max-w-sm bg-white text-black rounded-[2.5rem] border-2 border-zinc-200 shadow-2xl p-6 sm:p-8 flex flex-col items-center my-auto max-h-[85vh] sm:max-h-[90vh] overflow-y-auto custom-scrollbar shrink-0"
          >
            <button 
              onClick={onClose}
              className="absolute top-5 right-5 p-2 hover:bg-gray-100 rounded-full transition-colors text-gray-800 z-20 cursor-pointer"
            >
              <X className="w-6 h-6" />
            </button>

            <div className="w-16 h-16 sm:w-20 sm:h-20 bg-[#ff0000] rounded-3xl flex items-center justify-center mb-4 sm:mb-6 shadow-lg shadow-[#ff0000]/20 shrink-0">
              <QrCode className="w-8 h-8 sm:w-10 sm:h-10 text-white" />
            </div>

            <h2 className="text-xl sm:text-2xl font-display font-black tracking-tighter uppercase mb-2 text-black shrink-0">Scan to Join</h2>
            <p className="text-xs sm:text-sm text-black mb-6 text-center px-2 shrink-0">{description || "Share this code with your friends to let them join the karaoke session."}</p>

            <div className="p-4 sm:p-6 bg-white rounded-3xl border-2 border-gray-200 mb-6 shrink-0 flex items-center justify-center relative">
              <QRCodeSVG value={roomLink} size={180} fgColor="#000000" className="w-44 h-44 sm:w-48 sm:h-48" />
              {/* Hidden high-res canvas for downloading */}
              <div style={{ display: 'none' }}>
                <QRCodeCanvas id="qr-modal-canvas-hidden" value={roomLink} size={1000} fgColor="#000000" bgColor="transparent" />
              </div>
            </div>

            <div className="w-full space-y-3 shrink-0">
              {/* Room Number Row */}
              <div className="flex items-center justify-between p-3.5 bg-gray-50 rounded-2xl border border-gray-100">
                <div className="text-left">
                  <p className="text-[10px] font-black text-gray-800 uppercase tracking-widest mb-0.5">Room Number</p>
                  <p className="text-base sm:text-lg font-mono font-black text-black tracking-wide">{roomCode}</p>
                </div>
                <button
                  onClick={() => handleCopy(roomCode, 'code')}
                  className="p-2.5 hover:bg-gray-200/60 active:scale-95 text-black hover:text-black rounded-xl transition-all flex items-center justify-center border border-gray-200/30 bg-white shadow-xs cursor-pointer"
                  title="Copy Room Code"
                >
                  {copiedCode ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>

              {/* Room Link Row */}
              <div className="flex items-center justify-between p-3.5 bg-gray-50 rounded-2xl border border-gray-100">
                <div className="text-left overflow-hidden mr-2 flex-1">
                  <p className="text-[10px] font-black text-gray-800 uppercase tracking-widest mb-0.5">Room Link</p>
                  <p className="text-xs font-mono text-black truncate">{roomLink}</p>
                </div>
                <button
                  onClick={() => handleCopy(roomLink, 'link')}
                  className="p-2.5 hover:bg-gray-200/60 active:scale-95 text-black hover:text-black rounded-xl transition-all flex items-center justify-center border border-gray-200/30 bg-white shadow-xs shrink-0 cursor-pointer"
                  title="Copy Room Link"
                >
                  {copiedLink ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>

              {showPrint && (
                <button
                  onClick={handleDownloadQR}
                  className="w-full flex items-center justify-center gap-2 p-3 mt-4 bg-gray-900 hover:bg-black text-white rounded-2xl transition-colors font-bold text-sm cursor-pointer shadow-md"
                >
                  <Printer className="w-5 h-5" />
                  Print QR Code
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
