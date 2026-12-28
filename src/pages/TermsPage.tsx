import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Shield, Check, Music } from 'lucide-react';
import { Footer } from '../components/Footer';

export default function TermsPage() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-black text-champagne flex flex-col font-sans">
      {/* Navigation Header */}
      <header className="sticky top-0 z-50 bg-black/80 backdrop-blur-md border-b border-zinc-900 px-6 py-4 flex items-center justify-between">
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
            <Shield className="w-3 h-3" /> LEGAL AGREEMENT
          </div>
          <h1 className="text-3xl sm:text-4xl font-serif font-black text-white uppercase tracking-wider">
            Terms & Conditions
          </h1>
          <p className="text-xs text-zinc-500">
            Last Updated: July 24, 2026
          </p>
        </div>

        <div className="prose prose-invert max-w-none text-zinc-300 text-sm leading-relaxed space-y-8">
          <p className="text-zinc-400 text-base">
            Please read these Terms and Conditions ("Terms") carefully before using the Sonata interactive karaoke platform (the "Service") operated by Sonata ("us", "we", or "our"). Your access to and use of the Service is conditioned on your acceptance of and compliance with these Terms.
          </p>

          {/* Section 1 */}
          <section className="space-y-3 pt-4 border-t border-zinc-900">
            <h2 className="text-lg font-bold text-white uppercase tracking-tight font-display flex items-center gap-2">
              <span className="text-xs px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[#ff0000] font-mono">01</span>
              Acceptance of Terms
            </h2>
            <p>
              By accessing, registering, or hosting rooms on Sonata, you agree to be bound by these Terms, all applicable laws and regulations, and agree that you are responsible for compliance with any applicable local laws. If you do not agree with any of these terms, you are prohibited from using or accessing this Service.
            </p>
          </section>

          {/* Section 2 */}
          <section className="space-y-3 pt-4 border-t border-zinc-900">
            <h2 className="text-lg font-bold text-white uppercase tracking-tight font-display flex items-center gap-2">
              <span className="text-xs px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[#ff0000] font-mono">02</span>
              Third-Party Media & Host Responsibility
            </h2>
            <div className="p-4 bg-zinc-950 border border-zinc-900 rounded-2xl space-y-3">
              <p className="font-bold text-[#ff0000] text-xs uppercase tracking-wide">
                NOTICE TO KARAOKE ROOM HOSTS
              </p>
              <p className="text-xs text-zinc-400">
                Sonata is a free interactive karaoke queue manager that plays publicly available videos via YouTube embeds. Sonata does not host, own, or license third-party music or karaoke recordings.
              </p>
              <p className="text-xs text-zinc-400">
                As a room host, you are responsible for ensuring your use of the Service complies with applicable local laws and third-party terms of service.
              </p>
            </div>
          </section>

          {/* Section 3 */}
          <section className="space-y-3 pt-4 border-t border-zinc-900">
            <h2 className="text-lg font-bold text-white uppercase tracking-tight font-display flex items-center gap-2">
              <span className="text-xs px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[#ff0000] font-mono">03</span>
              Rules of Conduct and Content Moderation
            </h2>
            <p>
              You agree not to use the Service to search, request, or distribute content that is illegal, offensive, explicit, or copyright-infringing. The host and Sonata reserve the right to remove any song, participant, or room at any time for any reason without prior notice.
            </p>
          </section>

          {/* Section 4 */}
          <section className="space-y-3 pt-4 border-t border-zinc-900">
            <h2 className="text-lg font-bold text-white uppercase tracking-tight font-display flex items-center gap-2">
              <span className="text-xs px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[#ff0000] font-mono">04</span>
              Limitation of Liability
            </h2>
            <p className="text-xs text-zinc-400">
              IN NO EVENT SHALL SONATA, ITS DEVELOPERS, OR ITS SUPPLIERS BE LIABLE FOR ANY CONSEQUENTIAL, INDIRECT, SPECIAL, INCIDENTAL, PUNITIVE, OR EXEMPLARY DAMAGES (INCLUDING, WITHOUT LIMITATION, DAMAGES FOR LOSS OF PROFITS, INTERRUPTION, LOSS OF DATA, OR LOSS OF GOODWILL) ARISING OUT OF THE USE OR INABILITY TO USE THE SERVICE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGES.
            </p>
          </section>

          {/* Section 5 */}
          <section className="space-y-3 pt-4 border-t border-zinc-900">
            <h2 className="text-lg font-bold text-white uppercase tracking-tight font-display flex items-center gap-2">
              <span className="text-xs px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[#ff0000] font-mono">05</span>
              Governing Law
            </h2>
            <p>
              These Terms shall be governed by and construed in accordance with the laws of the jurisdiction in which the Service owner resides, without giving effect to any principles of conflicts of law.
            </p>
          </section>

        </div>
      </main>

      <Footer className="border-t border-zinc-950 bg-black mt-auto" />
    </div>
  );
}
