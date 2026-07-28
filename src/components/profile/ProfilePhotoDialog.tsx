import React, { useEffect, useRef, useState } from 'react';
import { Camera, Pencil, Trash2, Upload } from 'lucide-react';
import { Dialog, ConfirmDialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';
import { AvatarCropper } from './AvatarCropper';
import {
  useUploadProfilePicture, useDeleteProfilePicture,
} from '../../features/profile/queries';

/**
 * Profile photo viewer, in the shape people already know from LinkedIn:
 * tap the avatar → see it large → Edit / Update / Delete.
 *
 * "Edit" re-crops the photo already on file; "Update" starts from a new file.
 * Keeping those separate matters because the common case is not "I have a
 * better photo", it's "this one is cropped badly".
 */

const MAX_BYTES = 8 * 1024 * 1024;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];

interface Props {
  open: boolean;
  onClose: () => void;
  /** Current photo URL, or null if none is set. */
  photoUrl: string | null;
  /** Fallback shown when there is no photo. */
  initials: string;
  name: string;
}

export function ProfilePhotoDialog({ open, onClose, photoUrl, initials, name }: Props) {
  const toast = useToast();
  const upload = useUploadProfilePicture();
  const remove = useDeleteProfilePicture();

  const fileInput = useRef<HTMLInputElement>(null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // Object URLs are a manual-memory API: the browser keeps the blob alive
  // until revoked. Without this the tab leaks a few MB per edit.
  useEffect(() => () => { if (cropSrc) URL.revokeObjectURL(cropSrc); }, [cropSrc]);

  const openCropper = (url: string) => {
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(url);
  };

  const closeCropper = () => {
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(null);
  };

  /** "Update" — pick a new file. */
  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';                       // so re-picking the same file fires
    if (!file) return;

    // Checked here as well as on the server. This one is about telling the
    // user immediately rather than after a 20-second upload; the server's
    // check is the one that actually enforces anything.
    if (!ACCEPTED.includes(file.type)) {
      toast.error('Unsupported file', 'Choose a JPEG, PNG or WebP image.');
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error('File too large', 'Photos must be under 8 MB.');
      return;
    }
    openCropper(URL.createObjectURL(file));
  };

  /**
   * "Edit" — re-crop the photo already on file.
   *
   * Fetched into a blob rather than pointed at directly, because an <img>
   * loaded from a URL can taint the canvas and make the export throw at the
   * final step. A blob URL is same-origin by construction, so it never can.
   */
  const handleEditExisting = async () => {
    if (!photoUrl) return;
    try {
      const res = await fetch(photoUrl, { credentials: 'include' });
      if (!res.ok) throw new Error('Could not load your current photo.');
      openCropper(URL.createObjectURL(await res.blob()));
    } catch (err) {
      toast.error('Could not open photo', err instanceof Error ? err.message : undefined);
    }
  };

  const handleSaveCrop = async (blob: Blob) => {
    try {
      await upload.mutateAsync(new File([blob], 'avatar.jpg', { type: 'image/jpeg' }));
      closeCropper();
      onClose();
      toast.success('Photo updated');
    } catch (err) {
      toast.error('Upload failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDelete = async () => {
    try {
      await remove.mutateAsync();
      setConfirmingDelete(false);
      onClose();
      toast.success('Photo removed');
    } catch (err) {
      toast.error('Could not remove photo', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <>
      <Dialog
        open={open && !cropSrc}
        onOpenChange={(o) => !o && onClose()}
        title="Profile photo"
        description={photoUrl ? undefined : 'You have not added a photo yet.'}
        size="md"
      >
        <div className="flex flex-col items-center gap-6">
          {photoUrl ? (
            <img
              src={photoUrl}
              alt={`Profile photo of ${name}`}
              className="h-56 w-56 rounded-full bg-surface-3 object-cover"
            />
          ) : (
            <span
              aria-hidden="true"
              className="flex h-56 w-56 items-center justify-center rounded-full bg-accent-50
                text-6xl font-medium text-accent-800"
            >
              {initials || '?'}
            </span>
          )}

          <p className="max-w-sm text-center text-footnote text-fg-muted">
            {photoUrl
              ? 'A recognisable photo helps researchers and community members know who they are talking to.'
              : 'Adding a photo is optional. Nothing on this platform requires it.'}
          </p>

          <div className="flex w-full flex-wrap items-center justify-center gap-2 border-t border-line pt-5">
            {photoUrl && (
              <Button onClick={handleEditExisting}>
                <Pencil className="h-4 w-4" aria-hidden="true" />
                Edit
              </Button>
            )}

            <Button onClick={() => fileInput.current?.click()}>
              {photoUrl
                ? <Upload className="h-4 w-4" aria-hidden="true" />
                : <Camera className="h-4 w-4" aria-hidden="true" />}
              {photoUrl ? 'Update' : 'Add photo'}
            </Button>

            {photoUrl && (
              <Button
                variant="ghost"
                className="text-danger-solid hover:bg-danger-tint"
                onClick={() => setConfirmingDelete(true)}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Delete
              </Button>
            )}
          </div>

          <input
            ref={fileInput}
            type="file"
            accept={ACCEPTED.join(',')}
            onChange={handleFile}
            className="sr-only"
          />
        </div>
      </Dialog>

      <AvatarCropper
        open={Boolean(cropSrc)}
        src={cropSrc}
        onCancel={closeCropper}
        onSave={handleSaveCrop}
        saving={upload.isPending}
      />

      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title="Remove your photo?"
        message="Your profile will show your initials instead. You can add a photo again at any time."
        confirmLabel="Remove photo"
        destructive
        pending={remove.isPending}
        onConfirm={handleDelete}
      />
    </>
  );
}

export default ProfilePhotoDialog;
