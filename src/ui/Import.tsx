import { useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { importFile } from '../adapters/room.ts';
import { RecordingError } from '../domain/schema.ts';
import type { Recording } from '../domain/schema.ts';
import { plural } from './parts.tsx';

const SHOWN = 8;

interface ImportProps {
  open: boolean;
  importedCount: number;
  onClose: () => void;
  onImport: (recording: Recording) => void;
  onClear: () => void;
}

export function Import({ open, importedCount, onClose, onImport, onClear }: ImportProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<RecordingError | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);

  useEffect(() => {
    const node = dialog.current;
    if (open && !node?.open) {
      setError(null);
      node?.showModal();
    } else if (!open && node?.open) node.close();
  }, [open]);

  const read = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      onImport(await importFile(file));
    } catch (problem) {
      setError(problem instanceof RecordingError ? problem : new RecordingError('This file could not be opened. Try exporting it again.'));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    void read(event.dataTransfer.files[0]);
  };

  return (
    <dialog ref={dialog} className="import" aria-labelledby="import-title" onClose={onClose}>
      <div className="panel-head">
        <h2 id="import-title">Open a recording</h2>
        <button type="button" className="quiet" onClick={onClose}>
          Close
        </button>
      </div>
      <p>Choose a Mode4 recording or a full-session room download from BAND, up to 10 MB. It stays on this device and is forgotten when you reload.</p>
      <div
        className={`drop ${over ? 'over' : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
      >
        <input
          ref={input}
          id="recording-file"
          type="file"
          accept=".json,application/json"
          className="visually-hidden"
          onChange={(event) => void read(event.target.files?.[0])}
        />
        <label htmlFor="recording-file" className="primary">
          {busy ? 'Reading…' : 'Choose a file'}
        </label>
        <span>or drop it here</span>
      </div>
      <div role="alert">
        {error && (
          <div className="import-error">
            <p>{error.message}</p>
            {error.issues.length > 0 && (
              <ul>
                {error.issues.slice(0, SHOWN).map((issue) => (
                  <li key={issue.path + issue.message}>
                    <code>{issue.path}</code> {issue.message}
                  </li>
                ))}
              </ul>
            )}
            {error.issues.length > SHOWN && <p>And {plural(error.issues.length - SHOWN, 'more problem')}.</p>}
          </div>
        )}
      </div>
      {importedCount > 0 && (
        <div className="clear-data">
          <p>{plural(importedCount, 'imported run')} in memory.</p>
          <button type="button" className="quiet" onClick={onClear}>
            Clear imported data
          </button>
        </div>
      )}
    </dialog>
  );
}
