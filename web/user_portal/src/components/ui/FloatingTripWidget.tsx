import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { FaCar } from 'react-icons/fa';

export default function FloatingTripWidget() {
  const router = useRouter();
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Hide the floating booking launcher while already on the dedicated /book page
  if (!isMounted || router.pathname === '/book') return null;

  const handleLaunchBooking = () => {
    router.push('/book');
  };

  return (
    <aside
      aria-label="Quick Ride Booking"
      className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-50 flex flex-col items-end"
    >
      <button
        type="button"
        onClick={handleLaunchBooking}
        aria-label="Book a Ride"
        title="Book a Ride"
        className="group relative flex items-center justify-center w-14 h-14 sm:w-16 sm:h-16 bg-[#F59E0B] hover:bg-[#D97706] rounded-full shadow-[0_10px_28px_-5px_rgba(245,158,11,0.65)] hover:shadow-[0_14px_34px_-4px_rgba(245,158,11,0.8)] text-black transition-all duration-300 transform hover:scale-110 active:scale-95 cursor-pointer"
      >
        <FaCar className="text-xl sm:text-2xl transition-transform duration-300 group-hover:scale-110" />

        {/* Live Pulse Indicator */}
        <span className="absolute -top-1 -right-1 flex h-4 w-4">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-black opacity-75" />
          <span className="relative inline-flex rounded-full h-4 w-4 bg-black border border-[#F59E0B] text-[8px] font-black items-center justify-center text-[#F59E0B]">
            !
          </span>
        </span>

        {/* Hover Tooltip */}
        <span className="pointer-events-none absolute -top-10 right-0 opacity-0 group-hover:opacity-100 transition-opacity duration-200 text-[11px] font-extrabold uppercase tracking-wider bg-neutral-900/95 dark:bg-black/95 text-[#F59E0B] px-3 py-1.5 rounded-lg shadow-xl whitespace-nowrap border border-[#F59E0B]/30 hidden sm:block">
          Book a Ride
        </span>
      </button>
    </aside>
  );
}
