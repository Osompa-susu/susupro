// Lets any page tell the reminder banner "the list of missing photos just
// changed" so it refreshes straight away instead of waiting for its timer.
export const BOOK_PHOTOS_CHANGED = 'bookphotos:changed';
export function notifyBookPhotosChanged() {
  window.dispatchEvent(new Event(BOOK_PHOTOS_CHANGED));
}
