import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../api/client.js';
import { Panel } from '../components/Panels.jsx';
import { Input, Select } from '../components/FormControls.jsx';
import { ErrorBanner } from '../components/Feedback.jsx';
import Button from '../components/Button.jsx';

export default function CustomerRegister() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ fullName: '', phone: '', customerCode: '', community: '', savingsPlan: 'standard', smsNotificationsEnabled: false });
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Phones are allowed to be shared (household members often use one
  // phone), so instead of a hard block we warn the worker when the
  // number is already on file and make them explicitly confirm this
  // really is a different person before the button is enabled.
  const [phoneMatches, setPhoneMatches] = useState([]);
  const [checkingPhone, setCheckingPhone] = useState(false);
  const [confirmedDifferentPerson, setConfirmedDifferentPerson] = useState(false);
  const debounceRef = useRef(null);

  useEffect(() => {
    const phone = form.phone.trim().replace(/\s+/g, '');
    setConfirmedDifferentPerson(false);
    setPhoneMatches([]);
    if (phone.length < 9) return undefined;

    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      setCheckingPhone(true);
      try {
        const { matches } = await apiFetch(`/api/customers/by-phone/${encodeURIComponent(phone)}`);
        setPhoneMatches(matches || []);
      } catch {
        // Non-critical — if the check fails (e.g. offline), just let
        // registration proceed without the warning rather than block it.
        setPhoneMatches([]);
      } finally {
        setCheckingPhone(false);
      }
    }, 500);

    return () => clearTimeout(debounceRef.current);
  }, [form.phone]);

  const needsConfirmation = phoneMatches.length > 0;

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true); setError(null);
    try {
      const customer = await apiFetch('/api/customers', { method: 'POST', body: form });
      navigate(`/customers/${customer.customer_code}`);
    } catch (err) {
      setError(Array.isArray(err.error) ? 'Check the form — some fields are invalid.' : err.error);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <h1 className="mb-1 text-xl font-semibold text-teal-dark">Register Customer</h1>
      <p className="mb-5 text-sm text-muted">Only the minimum information needed is collected.</p>
      <Panel className="max-w-lg">
        <ErrorBanner message={error} />
        <form onSubmit={handleSubmit}>
          <div className="grid gap-x-4 sm:grid-cols-2">
            <Input label="Full name" required value={form.fullName} onChange={e => setForm({ ...form, fullName: e.target.value })} />
            <Input label="Phone number" required placeholder="024 000 0000" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} />
            <Input label="Community / Address" value={form.community} onChange={e => setForm({ ...form, community: e.target.value })} />
            <Input
              label="Card ID (from the customer's old card)"
              placeholder="e.g. OS-1042 — blank = auto-generate"
              value={form.customerCode}
              onChange={e => setForm({ ...form, customerCode: e.target.value.toUpperCase() })}
              autoCapitalize="characters"
            />
            <Select label="Savings plan" value={form.savingsPlan} onChange={e => setForm({ ...form, savingsPlan: e.target.value })}>
              <option value="standard">Standard</option>
              <option value="flexible">Flexible</option>
            </Select>
          </div>

          {checkingPhone && (
            <p className="mb-3 text-xs text-muted">Checking phone number…</p>
          )}

          {needsConfirmation && (
            <div className="mb-4 rounded border border-amber-300 bg-amber-50 p-3.5">
              <p className="text-sm font-semibold text-amber-800">This phone number is already registered</p>
              <ul className="mt-1 list-disc pl-5 text-sm text-amber-800">
                {phoneMatches.map(m => (
                  <li key={m.customer_code}>
                    {m.full_name} ({m.customer_code}){m.status !== 'active' ? ` — ${m.status}` : ''}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-amber-700">
                It's fine for household members to share one phone — but double-check this isn't
                the same person being registered twice under a different name.
              </p>
              <label className="mt-2 flex items-start gap-2 text-sm text-amber-800">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={confirmedDifferentPerson}
                  onChange={e => setConfirmedDifferentPerson(e.target.checked)}
                />
                <span>Yes, this is a different person — go ahead and register them.</span>
              </label>
            </div>
          )}

          <div className="mb-4 mt-1 rounded border border-line bg-paper p-3.5">
            <label className="flex items-start gap-2.5 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={form.smsNotificationsEnabled}
                onChange={e => setForm({ ...form, smsNotificationsEnabled: e.target.checked })}
              />
              <span>
                <strong>Send SMS notification after each deposit</strong>
                <br />
                <span className="text-xs text-muted">
                  The customer will be charged <strong>GHS 0.20 per message</strong>, deducted directly from their own balance —
                  this is not a cost to the business. Only enable this with the customer's clear agreement. They (or an admin)
                  can turn this off again at any time from their profile.
                </span>
              </span>
            </label>
          </div>

          <Button type="submit" loading={submitting} disabled={needsConfirmation && !confirmedDifferentPerson}>
            Register Customer
          </Button>
        </form>
      </Panel>
    </div>
  );
}
