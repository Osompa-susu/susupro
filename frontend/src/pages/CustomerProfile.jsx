import React, { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { apiFetch, apiFetchBlob } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useNotify } from '../context/NotificationContext.jsx';
import { Panel, StatCard, StatCardRow } from '../components/Panels.jsx';
import { Skeleton, ErrorBanner, EmptyState } from '../components/Feedback.jsx';
import DataTable from '../components/DataTable.jsx';
import Button from '../components/Button.jsx';
import Modal from '../components/Modal.jsx';
import BookPhotoCapture from '../components/BookPhotoCapture.jsx';
import { Input } from '../components/FormControls.jsx';
import { fmtGHS, fmtDate } from '../utils/format.js';

export default function CustomerProfile() {
  const { customerCode } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const notify = useNotify();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [correctionTarget, setCorrectionTarget] = useState(null);
  const [correctedAmount, setCorrectedAmount] = useState('');
  const [reason, setReason] = useState('');
  const [correctionError, setCorrectionError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [togglingConsent, setTogglingConsent] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({ fullName: '', phone: '', community: '', newCustomerCode: '' });
  const [editError, setEditError] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [photoView, setPhotoView] = useState(null); // { code, url, error, loading }
  const [photoAddFor, setPhotoAddFor] = useState(null); // transaction code

  function load() {
    setLoading(true); setError(null);
    apiFetch(`/api/customers/${customerCode}`).then(setData).catch(err => setError(err.error)).finally(() => setLoading(false));
  }
  useEffect(load, [customerCode]);

  async function toggleSmsConsent(nextEnabled) {
    setTogglingConsent(true);
    try {
      await apiFetch(`/api/customers/${customerCode}/sms-notifications`, { method: 'PATCH', body: { enabled: nextEnabled } });
      notify(nextEnabled ? 'SMS notifications enabled.' : 'SMS notifications disabled.');
      load();
    } catch (err) {
      notify(err.error || 'Could not update this setting.', 'error');
    } finally {
      setTogglingConsent(false);
    }
  }

  async function viewPhoto(code) {
    setPhotoView({ code, loading: true });
    try {
      const blob = await apiFetchBlob(`/api/book-photos/${code}`);
      setPhotoView({ code, url: URL.createObjectURL(blob) });
    } catch (err) {
      setPhotoView({ code, error: err.error || 'Could not load the photo.' });
    }
  }
  function closePhotoView() {
    if (photoView && photoView.url) URL.revokeObjectURL(photoView.url);
    setPhotoView(null);
  }

  function openEdit(c) {
    setEditForm({ fullName: c.full_name, phone: c.phone, community: c.community || '', newCustomerCode: c.customer_code });
    setEditError(null);
    setEditing(true);
  }

  async function saveEdit() {
    setSavingEdit(true); setEditError(null);
    const c = data.customer;
    // Send only what actually changed.
    const body = {};
    if (editForm.fullName.trim() !== c.full_name) body.fullName = editForm.fullName;
    if (editForm.phone.trim() !== c.phone) body.phone = editForm.phone;
    if (editForm.community.trim() !== (c.community || '')) body.community = editForm.community;
    if (editForm.newCustomerCode.trim() !== c.customer_code) body.newCustomerCode = editForm.newCustomerCode;
    if (Object.keys(body).length === 0) { setEditing(false); setSavingEdit(false); return; }
    try {
      const updated = await apiFetch(`/api/customers/${customerCode}`, { method: 'PATCH', body });
      notify('Customer details updated.');
      setEditing(false);
      if (updated.customer_code !== customerCode) {
        // The card ID itself changed, so the page's address changes too.
        navigate(`/customers/${updated.customer_code}`, { replace: true });
      } else {
        load();
      }
    } catch (err) {
      setEditError(Array.isArray(err.error) ? 'Check the form — some fields are invalid.' : err.error);
    } finally {
      setSavingEdit(false);
    }
  }

  function openCorrection(row) {
    setCorrectionTarget(row);
    setCorrectedAmount(String(row.signed_amount));
    setReason('');
    setCorrectionError(null);
  }

  async function submitCorrection() {
    setSubmitting(true); setCorrectionError(null);
    try {
      await apiFetch('/api/transactions/corrections', {
        method: 'POST',
        body: { originalTransactionCode: correctionTarget.transaction_code, correctedAmount: Number(correctedAmount), reason },
      });
      notify('Correction applied.');
      setCorrectionTarget(null);
      load();
    } catch (err) {
      setCorrectionError(Array.isArray(err.error) ? 'Check the form.' : err.error);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <Skeleton rows={6} />;
  if (error) return (
    <div>
      <ErrorBanner message={error} onRetry={load} />
      <Link to="/customers" className="text-sm text-teal underline">← Back to Customers</Link>
    </div>
  );

  const { customer: c, history } = data;
  const deposits = history.filter(h => h.entry_type === 'deposit').reduce((s, h) => s + Number(h.signed_amount), 0);
  const withdrawals = Math.abs(history.filter(h => h.entry_type === 'withdrawal').reduce((s, h) => s + Number(h.signed_amount), 0));
  const isAdmin = user.role === 'admin';

  return (
    <div>
      <h1 className="mb-1 text-xl font-semibold text-teal-dark">{c.full_name}</h1>
      <p className="mb-5 text-sm text-muted">{c.customer_code} · {c.phone} · {c.community || '—'} · Registered {fmtDate(c.created_at)}</p>
      <StatCardRow>
        <StatCard label="Current Balance" value={fmtGHS(c.balance)} gold />
        <StatCard label="Total Deposited" value={fmtGHS(deposits)} />
        <StatCard label="Total Withdrawn" value={fmtGHS(withdrawals)} />
        <StatCard label="Status" value={c.status} />
      </StatCardRow>
      <div className="mb-5 flex flex-wrap gap-3">
        <Link to={`/deposit?customer=${c.customer_code}`}><Button variant="gold">Record Deposit</Button></Link>
        <Link to={`/withdraw?customer=${c.customer_code}`}><Button variant="ghost">Request Withdrawal</Button></Link>
        {isAdmin && <Button variant="ghost" onClick={() => openEdit(c)}>Edit Details</Button>}
      </div>
      <Panel title="SMS Deposit Notifications">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm">
              Status: <strong className={c.sms_notifications_enabled ? 'text-good' : 'text-muted'}>
                {c.sms_notifications_enabled ? 'Enabled' : 'Disabled'}
              </strong>
            </p>
            <p className="text-xs text-muted mt-0.5">
              When enabled, the customer is charged GHS 0.20 per message, deducted from their own balance. Only change this with their agreement.
            </p>
          </div>
          <Button
            variant={c.sms_notifications_enabled ? 'danger' : 'gold'}
            loading={togglingConsent}
            onClick={() => toggleSmsConsent(!c.sms_notifications_enabled)}
          >
            {c.sms_notifications_enabled ? 'Disable' : 'Enable'}
          </Button>
        </div>
      </Panel>
      <Panel title="Transaction History">
        {history.length === 0 ? <EmptyState message="No transactions yet for this customer." /> : (
          <DataTable keyField="transaction_code" rows={history} columns={[
            { key: 'created_at', label: 'Date', render: r => fmtDate(r.created_at) },
            { key: 'entry_type', label: 'Type', render: r => <span className="capitalize">{r.entry_type}</span> },
            { key: 'signed_amount', label: 'Amount', render: r => <span className={`num ${r.signed_amount < 0 ? 'text-bad' : 'text-good'}`}>{fmtGHS(r.signed_amount)}</span> },
            { key: 'worker_name', label: 'Worker' },
            { key: 'transaction_code', label: 'Txn ID' },
            { key: 'book_photo', label: 'Book photo', render: r => {
              if (r.entry_type !== 'deposit' && r.entry_type !== 'withdrawal') return <span className="text-muted">—</span>;
              if (r.has_book_photo) return <Button variant="ghost" className="!px-2.5 !py-1 text-xs" onClick={() => viewPhoto(r.transaction_code)}>View</Button>;
              if (isAdmin || r.performed_by === user.id) return <Button variant="gold" className="!px-2.5 !py-1 text-xs" onClick={() => setPhotoAddFor(r.transaction_code)}>Add</Button>;
              return <span className="text-xs text-bad">Missing</span>;
            } },
            ...(isAdmin ? [{ key: 'actions', label: '', render: r => r.entry_type !== 'correction'
              ? <Button variant="ghost" className="!px-2.5 !py-1 text-xs" onClick={() => openCorrection(r)}>Correct</Button>
              : null }] : []),
          ]} />
        )}
      </Panel>
      <Link to="/customers" className="text-sm text-teal underline">← Back to Customers</Link>

      <Modal open={!!photoView} title={`Susu book photo — ${photoView ? photoView.code : ''}`} onClose={closePhotoView}>
        {photoView && photoView.loading && <Skeleton rows={3} />}
        {photoView && photoView.error && <ErrorBanner message={photoView.error} />}
        {photoView && photoView.url && <img src={photoView.url} alt="Photo of the susu book page" className="max-h-[70vh] w-full rounded border border-line bg-white object-contain" />}
      </Modal>

      <Modal open={!!photoAddFor} title="Add susu book photo" onClose={() => setPhotoAddFor(null)}>
        {photoAddFor && (
          <BookPhotoCapture
            transactionCode={photoAddFor}
            onDone={() => { setPhotoAddFor(null); notify('Book photo saved.'); load(); }}
            onSkip={() => setPhotoAddFor(null)}
            skipLabel="Cancel"
          />
        )}
      </Modal>

      <Modal open={editing} title="Edit Customer Details" onClose={() => setEditing(false)}>
        <p className="mb-3 text-sm text-muted">
          Use this to fix typing mistakes. The change is recorded in the audit log with the old and new values.
          Money history stays attached to the customer, even if the card ID changes.
        </p>
        <ErrorBanner message={editError} />
        <Input label="Full name" value={editForm.fullName} onChange={e => setEditForm({ ...editForm, fullName: e.target.value })} />
        <Input label="Phone number" value={editForm.phone} onChange={e => setEditForm({ ...editForm, phone: e.target.value })} />
        <Input label="Community / Address" value={editForm.community} onChange={e => setEditForm({ ...editForm, community: e.target.value })} />
        <Input label="Card ID" value={editForm.newCustomerCode} onChange={e => setEditForm({ ...editForm, newCustomerCode: e.target.value.toUpperCase() })} />
        <Button loading={savingEdit} disabled={editForm.fullName.trim().length < 2 || editForm.phone.trim().length < 9} onClick={saveEdit} className="w-full">Save Changes</Button>
      </Modal>

      <Modal open={!!correctionTarget} title="Correct Transaction" onClose={() => setCorrectionTarget(null)}>
        {correctionTarget && (
          <>
            <p className="mb-3 text-sm text-muted">
              Original: <strong className="num">{fmtGHS(correctionTarget.signed_amount)}</strong> ({correctionTarget.transaction_code}).
              This will not edit the original — it records a linked correction so the history stays auditable.
            </p>
            <ErrorBanner message={correctionError} />
            <Input label="Corrected amount (GHS)" type="number" step="0.01" value={correctedAmount} onChange={e => setCorrectedAmount(e.target.value)} />
            <Input label="Reason (required)" value={reason} onChange={e => setReason(e.target.value)} />
            <Button loading={submitting} disabled={!reason.trim() || reason.trim().length < 5} onClick={submitCorrection} className="w-full">Apply Correction</Button>
          </>
        )}
      </Modal>
    </div>
  );
}
