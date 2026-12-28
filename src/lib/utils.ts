import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Generate random room code
export function generateRoomCode(length = 6): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export function generatePlaylistCover(name: string, isSonata: boolean = false): string {
  // Deterministic color based on name string
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  
  const h1 = Math.abs(hash % 360);
  const h2 = (h1 + 60) % 360;
  
  const color1 = `hsl(${h1}, 70%, 40%)`;
  const color2 = `hsl(${h2}, 80%, 20%)`;

  const words = name.toUpperCase().split(' ');
  const lines: string[] = [];
  let currentLine = '';
  for (const word of words) {
    if ((currentLine + word).length > 12) {
      if (currentLine) lines.push(currentLine.trim());
      currentLine = word + ' ';
    } else {
      currentLine += word + ' ';
    }
  }
  if (currentLine) lines.push(currentLine.trim());

  // Max 3 lines
  const displayLines = lines.slice(0, 3);
  
  let textElements = '';
  displayLines.forEach((line, idx) => {
    const y = 350 - 45 * (displayLines.length - 1 - idx);
    textElements += `<text x="30" y="${y}" font-family="sans-serif" font-weight="900" font-size="44" fill="white">${line}</text>`;
  });

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">
      <defs>
        <linearGradient id="grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${color1}" />
          <stop offset="100%" stop-color="${color2}" />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill="url(#grad)" />
      
      <!-- Abstract shapes for branding -->
      <circle cx="400" cy="0" r="250" fill="white" opacity="0.05" />
      <circle cx="0" cy="400" r="200" fill="white" opacity="0.05" />
      <path d="M 350 350 L 400 300 L 400 400 Z" fill="white" opacity="0.05" />
      
      <!-- Sonata branding -->
      ${isSonata ? '<text x="30" y="45" font-family="sans-serif" font-weight="900" font-size="14" fill="white" opacity="0.8" letter-spacing="3">SONATA PLAYLIST</text>' : ''}
      
      <!-- Playlist Name -->
      ${textElements}
    </svg>
  `;
  
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg.trim())))}`;
}
