/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { NeonCoastCanvas } from './components/NeonCoastCanvas';

export default function App() {
  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#1e0b36]">
      {/* 100% Unobstructed Interactive 3D City Viewport */}
      <NeonCoastCanvas />

      {/* Clean, minimal UI: Title in the top-left corner only */}
      <header className="pointer-events-none absolute top-6 left-7 z-10 select-none">
        <h1
          className="text-2xl md:text-3xl font-extrabold tracking-[0.14em] uppercase text-[#fff5f8]"
          style={{
            fontFamily: "'Outfit', sans-serif",
            textShadow:
              '0 2px 14px rgba(255, 42, 133, 0.55), 0 1px 3px rgba(18, 6, 34, 0.85)',
          }}
        >
          NEON COAST
        </h1>
        <div className="mt-1 h-[2px] w-16 bg-gradient-to-r from-[#ff2a85] via-[#ff8c42] to-[#00f0ff] opacity-90" />
      </header>
    </main>
  );
}
