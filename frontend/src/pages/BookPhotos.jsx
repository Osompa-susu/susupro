import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Panel } from '../components/Panels.jsx';
import { Skeleton, EmptyState, ErrorBanner } from '../components/Feedback.jsx';
import Button from '../components/Button.jsx';
import BookPhotoCapture from '../components/BookPhotoCapture.jsx';
import { fmtGHS, fmtDate } from '../utils/format.js';

function ageLabel(createdAt) {
  const hours = Math.floor((Date.now() - new Date(createdAt).getTime()) / 3600000);
  if (hours < 1) return { text: 'just now', late: false };
  if (hours < 24) return { text: `${hours}h ago`, late: false };
  const days = Math.floor(hours / 24);
  return { text: `${days} day${days === 1 ? '' : 's'} ago`, late: true };
}

function PendingRow({ row, showWorker, onDone }) {
  const [open, setOpen] = useState(false);
  const age = ageLabel(row.created_at);
  return (
    <div className="mb-2.5 rounded border border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm">
          <div>
            <strong>{row.customer_name}</strong> <span className="text-muted">({row.customer_code})</span>
          </div>
          <div className="text-xs text-muted">
            <span className="capitalize">{row.entry_type}</span> · <span className="num">{fmtGHS(Math.abs(row.signed_amount))}</span> · {fmtDate(row.created_at)}
            {' · '}<span className={age.late ? 'font-semibold text-bad' : ''}>{age.text}</span>
            {showWorker && <> · recorded by {row.worker_name}</>}
          </div>
        </div>
        {!open && <Button variant="gold" className="!px-3 !py-1.5 text-xs" onClick={() => setOpen(true)}>Take photo</Button>}
      </div>
      {open && (
        <div className="mt-3">
          <BookPhotoCapture transactionCode={row.transaction_code} onDone={onDone} onSkip={() => setOpen(false)} skipLabel="Cancel" />
        </div>
      )}
    </div>
  );
}

export default function BookPhotos() {
  const { user } = useAuth();
  const isAdmin = user.role === 'admin';
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  function load() {
    setError(null);
    const path = isAdmin ? '/api/book-photos/missing' : '/api/book-photos/missing/mine';
    apiFetch(path)
      .then((d) => setData(isAdmin ? { rows: d.rows, summary: d.summary } : { rows: d.missing, summary: [] }))
      .catch((err) => setError(err.error));
  }
  useEffect(load, []);

  return (
    <div>
      <h1 className="mb-1 text-xl font-semibold text-teal-dark">Susu Book Photos</h1>
      <p className="mb-5 text-sm text-muted">
        {isAdmin
          ? 'Deposits and withdrawals that have no photo of the customer\'s susu book. Each one should be matched against the book.'
          : 'Transactions you recorded that still need a photo of the susu book page. Add them when you have the book with you.'}
      </p>
      <ErrorBanner message={error} onRetry={load} />

      {isAdmin && data && data.summary.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {data.summary.map((s) => (
            <span key={s.workerName} className="rounded-full border border-gold bg-gold-soft px-3 py-1 text-xs text-teal-dark">
              {s.workerName}: <strong>{s.count}</strong> missing
            </span>
          ))}
        </div>
      )}

      <Panel title={isAdmin ? 'Missing book photos — everyone' : 'Still needed'}>
        {!data ? <Skeleton rows={4} /> : data.rows.length === 0 ? (
          <EmptyState message="Nothing missing — every transaction has its book photo." />
        ) : (
          data.rows.map((row) => <PendingRow key={row.transaction_code} row={row} showWorker={isAdmin} onDone={load} />)
        )}
      </Panel>
    </div>
  );
}
