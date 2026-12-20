'use client'; // Runs in the browser — static content, consistent with other sections

import { Mail } from 'lucide-react'; // Email icon used next to the email address

// ─────────────────────────────────────────────
// CONTACT SECTION
// The last section of the page.
// Contains:
//   - A background image with a dark overlay
//   - A decorative helicopter GIF
//   - An email contact card
//   - The site footer with copyright
// ─────────────────────────────────────────────

export default function Contact() {
  return (
    // id="contact" is the anchor target for the [ CONTACT ] button in Hero.tsx
    <section id="contact" className="relative py-16 px-6 overflow-hidden">

      {/* ── BACKGROUND IMAGE ── */}
      <div
        className="absolute inset-0 z-0 bg-slate-800"
        style={{
          backgroundImage:
            'url(/images/contact-background.jpg)',
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      >
        <img
          src="/images/contact-background.jpg"
          alt=""
          className="w-full h-full object-cover"
          loading="eager"
          decoding="async"
        />

        {/* Dark overlay */}
        <div className="absolute inset-0 bg-slate-900/70" />
      </div>


      {/* Keep the shared frame free of a stacking context so the blur sits between the two images. */}
      <div className="pointer-events-none absolute -right-16 sm:right-0 -bottom-[50px] sm:bottom-auto sm:top-16 md:top-12 aspect-[606/536] max-w-full h-[600px] sm:h-[400px] md:h-[500px] lg:h-[600px]">
        <img
          src="/images/contact-helicopter.gif"
          alt=""
          className="absolute inset-0 z-10 w-full h-full"
        />
        <img
          src="/images/contact-mixer.jpg"
          alt="Behringer X Air digital mixer"
          width={225}
          height={225}
          loading="lazy"
          className="absolute z-40 left-[54%] top-[65%] sm:top-[55%] -translate-x-1/2 -translate-y-1/2 w-28 sm:w-32 md:w-40 lg:w-48"
        />
      </div>


      {/* ── BLUR LAYER ── */}
      {/* Размывает фон + анимированную картинку */}
      <div className="absolute inset-0 z-20 backdrop-blur-[5px] pointer-events-none" />


      {/* ── CONTENT ── */}
      <div className="relative z-30 max-w-4xl mx-auto">

        <h2 className="text-4xl font-bold mb-4 text-slate-100/80 tracking-widest font-mono">
          // CONTACT
        </h2>

        <p className="text-slate-400 mb-16 text-sm font-mono tracking-wider">
          FOR INQUIRIES & COLLABORATIONS
        </p>


        {/* ── CONTACT CARD ── */}
        <div className="border border-slate-600/40 p-8 md:p-12 bg-slate-950/60 backdrop-blur-sm">

          <div className="space-y-8">

            <div>

              <h3 className="text-xl font-mono text-slate-100/90 mb-4 tracking-wider">
                EMAIL
              </h3>

              <a
                href="mailto:zorkertorker@gmail.com"
                className="flex items-center gap-3 text-slate-300 hover:text-blue-200/80 transition-colors group font-mono text-sm"
              >

                <div className="p-2 border border-slate-500/40 group-hover:border-blue-300/40 transition-colors bg-slate-900/40">
                  <Mail className="w-5 h-5" />
                </div>

                <span>zorkertorker@gmail.com</span>

              </a>

              <p className="mt-3 text-slate-400 font-mono text-sm tracking-wider">
                @zorker_torker
              </p>

            </div>

          </div>

        </div>


        {/* ── FOOTER ── */}
        <footer className="mt-44 sm:mt-16 text-center text-slate-300 text-[8px] font-mono tracking-wider">

          <p className="inline-block px-2 py-1 bg-slate-900/15 backdrop-blur-sm rounded">
            © 2026 ALEXEI BAGMUT / ALL RIGHTS RESERVED
          </p>

          <p className="mt-2 text-slate-700"></p>

        </footer>

      </div>

    </section>
  );
}
