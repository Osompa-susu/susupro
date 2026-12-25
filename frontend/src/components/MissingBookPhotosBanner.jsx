import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { apiFetch } from '../api/client.js';
import { BOOK_PHOTOS_CHANGED } from '../utils/bookPhotoEvents.js';

// A standing reminder shown on every page while the logged-in person has
// recorded transactions whose susu-book photo has not been added yet.
// It refreshes after every page change, when the app comes back to the
// front, when a photo is added or skipped, and once a minute.
export default function MissingBookPhotosBanner() {
  const [count, setCount] = useState(0);
  const { pathname } = useLocation();

  const load = useCallback(() => {
    apiFetch('/api/book-photos/missing/mine')
      .then((d) => setCount(d.missing.length))
      .catch(() => { /* a reminder must never get in the way of the work */ });
  }, []);

  useEffect(() => { load(); }, [load, pathname]);
  useEffect(() => {
    const timer = setInterval(load, 60000);
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    window.addEventListener(BOOK_PHOTOS_CHANGED, load);
    window.addEventListener('focus', load);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener(BOOK_PHOTOS_CHANGED, load);
      window.removeEventListener('focus', load);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  if (!count || pathname === '/book-photos') return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gold bg-gold-soft px-6 py-2.5 text-sm text-teal-dark">
      <span>
        <strong>{count}</strong> {count === 1 ? 'transaction has' : 'transactions have'} no photo of the susu book yet.
      </span>
      <Link to="/book-photos" className="font-semibold underline">Add photos</Link>
    </div>
  );
}
