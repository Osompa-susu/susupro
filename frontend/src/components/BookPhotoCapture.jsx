import React, { useEffect, useRef, useState } from 'react';
import { apiUploadJpeg } from '../api/client.js';
import { compressPhoto } from '../utils/compressPhoto.js';
import { notifyBookPhotosChanged } from '../utils/bookPhotoEvents.js';
import Button from './Button.jsx';
import { ErrorBanner } from './Feedback.jsx';

// Take (or choose) a photo of the susu book page, check it, and upload it
// against one transaction. Used right after a deposit, from the reminder
// page, and from a customer's history.
//
// The photo is only held in memory while this is open. If the upload
// fails (poor network) the worker can retry here, or skip — the
// transaction then stays on their "missing book photo" list.
export default function BookPhotoCapture({ transactionCode, onDone, onSkip, skipLabel = 'Skip for now' }) {
  const inputRef = useRef(null);
  const [blob, setBlob] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  async function onPick(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = ''; // lets the same file be picked again after "Retake"
    if (!file) return;
    setError(null); setProcessing(true);
    try {
      const jpeg = await compressPhoto(file);
      setBlob(jpeg);
      setPreviewUrl(URL.createObjectURL(jpeg));
    } catch {
      setError('Could not read that photo. Please take it again.');
    } finally {
      setProcessing(false);
    }
  }

  function finish() {
    notifyBookPhotosChanged();
    onDone && onDone();
  }

  async function upload() {
    setUploading(true); setError(null);
    try {
      await apiUploadJpeg(`/api/book-photos/${transactionCode}`, blob);
      finish();
    } catch (err) {
      if (err.httpStatus === 409) { finish(); return; } // an earlier attempt already got through
      if (err.code === 'NETWORK_ERROR') {
        setError('No connection right now. Try again when the network is back, or skip — it will stay on your reminder list.');
      } else {
        setError(err.error || 'Could not upload the photo. Please try again.');
      }
    } finally {
      setUploading(false);
    }
  }

  function retake() {
    setBlob(null); setPreviewUrl(null); setError(null);
    inputRef.current && inputRef.current.click();
  }

  return (
    <div className="rounded border border-gold bg-gold-soft p-3.5">
      <p className="mb-1 text-sm font-semibold text-teal-dark">Photograph the susu book</p>
      <p className="mb-3 text-xs text-muted">
        Take a clear photo of the page you just wrote in, so the book and the system can be matched. Transaction {transactionCode}.
      </p>
      <input ref={inputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onPick} />
      <ErrorBanner message={error} />

      {!previewUrl ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="gold" loading={processing} onClick={() => inputRef.current && inputRef.current.click()}>
            {processing ? 'Preparing photo…' : 'Take photo'}
          </Button>
          {onSkip && <Button variant="ghost" disabled={processing} onClick={onSkip}>{skipLabel}</Button>}
        </div>
      ) : (
        <>
          <img src={previewUrl} alt="Preview of the susu book page" className="mb-3 max-h-72 w-full rounded border border-line bg-white object-contain" />
          <p className="mb-3 text-xs text-muted">Can you read the date, the name and the amount? If not, retake it.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="gold" loading={uploading} onClick={upload}>Upload photo</Button>
            <Button variant="ghost" disabled={uploading} onClick={retake}>Retake</Button>
            {onSkip && <Button variant="ghost" disabled={uploading} onClick={onSkip}>{skipLabel}</Button>}
          </div>
        </>
      )}
    </div>
  );
}
