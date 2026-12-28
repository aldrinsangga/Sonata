import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Lock, Check, Music } from 'lucide-react';
import { Footer } from '../components/Footer';

export default function PrivacyPage() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-black text-champagne flex flex-col font-sans">
      {/* Navigation Header */}
      <header className="sticky top-0 z-50 bg-black/80 backdrop-blur-md border-b border-b-zinc-900 px-6 py-4 flex items-center justify-between">
        <button
          onClick={() => navigate('/')}
          className="text-zinc-400 hover:text-white transition-colors text-sm font-bold flex items-center gap-2 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Home</span>
        </button>
        <div className="flex items-center gap-2">
          <Music className="w-5 h-5 text-[#ff0000]" />
          <span className="font-display font-black tracking-widest text-white text-sm uppercase">Sonata</span>
        </div>
        <div className="w-20"></div> {/* Spacer for symmetry */}
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-12 sm:py-16">
        <div className="space-y-4 mb-10 text-center sm:text-left">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#ff0000]/10 border border-[#ff0000]/20 text-[#ff0000] text-[10px] font-black uppercase tracking-widest">
            <Lock className="w-3 h-3" /> PRIVACY STATEMENT
          </div>
          <h1 className="text-3xl sm:text-4xl font-serif font-black text-white uppercase tracking-wider">
            Privacy Policy
          </h1>
          <p className="text-xs text-zinc-500">
            Last Updated: July 24, 2026
          </p>
        </div>

        <div className="prose prose-invert max-w-none text-zinc-300 text-sm leading-relaxed space-y-8">
          <p className="text-zinc-400 text-base">
            Your privacy is of paramount importance to us. This Privacy Policy describes how Sonata ("we", "us", or "our") collects, uses, processes, and shares personal data from hosts and guests of our interactive karaoke Service.
          </p>

          {/* Section 1 */}
          <section className="space-y-3 pt-4 border-t border-zinc-900">
            <h2 className="text-lg font-bold text-white uppercase tracking-tight font-display flex items-center gap-2">
              <span className="text-xs px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[#ff0000] font-mono">01</span>
              Information We Collect
            </h2>
            <p>
              We collect minimal information to supply, optimize, and support the Service:
            </p>
            <ul className="list-disc pl-5 space-y-2 text-zinc-400 text-xs">
              <li>
                <strong>Guest & Host Nicknames:</strong> When creating or joining a karaoke room, you provide a display nickname and optional avatar so participants can see who queued each song and track karaoke scores.
              </li>
              <li>
                <strong>Usage & Device Metrics:</strong> We collect session info, cookie states, and active room codes to maintain persistent connections and synchronize room playback.
              </li>
              <li>
                <strong>Song Choices & Ratings:</strong> We collect details about queued songs, upvotes, and likes used to power room queues, trending lists, and recommendations.
              </li>
            </ul>
          </section>

          {/* Section 2 */}
          <section className="space-y-3 pt-4 border-t border-zinc-900">
            <h2 className="text-lg font-bold text-white uppercase tracking-tight font-display flex items-center gap-2">
              <span className="text-xs px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[#ff0000] font-mono">02</span>
              How We Share Your Information
            </h2>
            <p>
              We do not sell your personal data to third-party brokers.
            </p>
            <p className="text-xs text-zinc-400 mt-2">
              <strong>Service Providers:</strong> We utilize secure database subprocessors (such as Google Firebase/Firestore) to host real-time room and queue data.
            </p>
          </section>

          {/* Section 3 */}
          <section className="space-y-3 pt-4 border-t border-zinc-900">
            <h2 className="text-lg font-bold text-white uppercase tracking-tight font-display flex items-center gap-2">
              <span className="text-xs px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[#ff0000] font-mono">03</span>
              Security of Data
            </h2>
            <p>
              We employ robust administrative, technical, and physical security measures designed to protect the integrity and safety of all collected data. This includes secure database access controls and standard SSL/TLS transmission encryption. However, no transmission over the Internet can be guaranteed as 100% secure.
            </p>
          </section>

          {/* Section 4 */}
          <section className="space-y-3 pt-4 border-t border-zinc-900">
            <h2 className="text-lg font-bold text-white uppercase tracking-tight font-display flex items-center gap-2">
              <span className="text-xs px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[#ff0000] font-mono">04</span>
              Cookies and Persistent Sessions
            </h2>
            <p>
              We use local storage and standard session cookies to remember who you are inside active room queues, store user authentication tokens, and persist preferences. You can configure your browser to reject cookies, but doing so may limit your ability to use certain features.
            </p>
          </section>

          {/* Section 5 */}
          <section className="space-y-3 pt-4 border-t border-zinc-900">
            <h2 className="text-lg font-bold text-white uppercase tracking-tight font-display flex items-center gap-2">
              <span className="text-xs px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[#ff0000] font-mono">05</span>
              Your Rights (GDPR / CCPA / Data Deletion)
            </h2>
            <p>
              Depending on your location, you may have the following rights regarding your personal information:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-zinc-400 text-xs">
              <li>The right to access and receive a copy of your personal data held by us.</li>
              <li>The right to request rectification of inaccurate personal information.</li>
              <li>The right to request the deletion or complete erasure of your data from our servers.</li>
              <li>The right to withdraw consent to any data processing at any time.</li>
            </ul>
            <p className="text-xs text-zinc-400 pt-2">
              To exercise these rights or request immediate erasure of your data, please contact us at the address provided below.
            </p>
          </section>

        </div>
      </main>

      <Footer className="border-t border-zinc-950 bg-black mt-auto" />
    </div>
  );
}
