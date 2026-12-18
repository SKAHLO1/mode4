/**
 * Reads files chosen by the user. Everything stays in memory on this device.
 *
 * Mode4 recordings are supported in full. BAND room downloads are recognised and refused:
 * no authorized sample has been inspected, so any mapping would be a guess.
 * See docs/BAND-INTEGRATION.md.
 */
import { RecordingError, parseRecording } from '../domain/schema.ts';
import type { Recording } from '../domain/schema.ts';

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

/** Key names published in the buildathon's own submission checker. */
const BAND_DOWNLOAD_KEYS = ['exportedAt', 'messages', 'room', 'scope'];

const looksLikeBandDownload = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && BAND_DOWNLOAD_KEYS.every((key) => Object.hasOwn(value, key));

export function importText(text: string, name: string): Recording {
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    throw new RecordingError('This file is not valid JSON. It may be incomplete. Export it again and retry.');
  }
  if (looksLikeBandDownload(value))
    throw new RecordingError(
      'This looks like a BAND room download. Mode4 cannot read those yet, because no approved sample has been checked. Import a Mode4 recording instead.',
    );
  return parseRecording(value, name.replace(/\.json$/i, '').slice(0, 80) || 'Imported run');
}

export async function importFile(file: File): Promise<Recording> {
  if (file.size > MAX_IMPORT_BYTES)
    throw new RecordingError(
      `This file is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is 10 MB. Export one stage at a time to make it smaller.`,
    );
  if (file.size === 0) throw new RecordingError('This file is empty.');
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    throw new RecordingError('This file could not be read as text. Choose a JSON recording.');
  }
  return importText(text, file.name);
}
