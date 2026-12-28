import React from 'react';
import { Link } from 'react-router-dom';
import { openCrispChat } from '../lib/crisp';

interface FooterProps {
  className?: string;
  textColor?: string;
  compact?: boolean;
}

export const Footer: React.FC<FooterProps> = ({ className = "", compact = false, textColor = "text-white" }) => {
  const handleContactClick = (e: React.MouseEvent) => {
    e.preventDefault();
    openCrispChat();
  };

  return (
    <footer className={`${compact ? 'py-2 px-2 text-[10px] mb-2' : 'py-8 px-4 text-xs mt-auto mb-6'} w-full text-center flex flex-col items-center justify-center select-none ${className}`}>
      <div className={`inline-flex flex-wrap items-center justify-center gap-x-2 sm:gap-x-2.5 gap-y-1 font-bold ${textColor} text-center`}>
        <Link to="/terms" className="hover:opacity-75 transition-opacity cursor-pointer">
          Terms & Conditions
        </Link>
        <span className={`${textColor} opacity-40`}>•</span>
        <Link to="/privacy" className="hover:opacity-75 transition-opacity cursor-pointer">
          Privacy Policy
        </Link>
        <span className={`${textColor} opacity-40`}>•</span>
        <button 
          onClick={handleContactClick} 
          type="button"
          className={`hover:opacity-75 transition-opacity cursor-pointer font-bold ${textColor} bg-transparent border-none p-0 inline-flex items-center gap-1`}
        >
          Contact Support
        </button>
      </div>
    </footer>
  );
};

