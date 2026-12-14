import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { AlertCircle, FolderOpen, Loader2, Upload, X } from 'lucide-react';
import { Badge, Button, useToastStore } from '@/components';
import { useLibraryStore, type ImportFilesResult } from '@/store/libraryStore';
import type { Track } from '@/types/track';

export interface FileImporterProps {
  onImportComplete?: (result: ImportFilesResult) => void;
  className?: string;
}

export function FileImporter({ onImportComplete, className = '' }: FileImporterProps) {
  const isImporting = useLibraryStore((state) => state.isImporting);
  const importProgress = useLibraryStore((state) => state.importProgress);
  const importErrors = useLibraryStore((state) => state.importErrors);
  const errorMessage = useLibraryStore((state) => state.errorMessage);
  const importFiles = useLibraryStore((state) => state.importFiles);
  const clearImportErrors = useLibraryStore((state) => state.clearImportErrors);

  const showToast = useToastStore((state) => state.showToast);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [recentTracks, setRecentTracks] = useState<Track[]>([]);

  useEffect(() => {
    const folderInput = folderInputRef.current;
    if (folderInput) {
      folderInput.setAttribute('webkitdirectory', '');
      folderInput.setAttribute('directory', '');
    }
  }, []);

  const processFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0 || isImporting) {
      return;
    }

    const result = await importFiles(files);
    if (result.importedTracks.length > 0) {
      setRecentTracks(result.importedTracks.slice(0, 6));
    }
    onImportComplete?.(result);

    const trackCount = result.importedTracks.length;
    const lyricsCount = result.updatedLyricsCount;
    const errorCount = result.errors.length;

    if (trackCount > 0 || lyricsCount > 0) {
      const parts: string[] = [];
      if (trackCount > 0) {
        parts.push(`${trackCount} ${trackCount === 1 ? 'track' : 'tracks'} added`);
      }
      if (lyricsCount > 0) {
        parts.push(`${lyricsCount} ${lyricsCount === 1 ? 'lyric file' : 'lyric files'} paired`);
      }
      if (errorCount > 0) {
        parts.push(`${errorCount} failed`);
      }

      showToast({
        title: parts.join(' • '),
        description:
          errorCount > 0
            ? 'Review the error summary below for skipped files.'
            : 'Saved locally for offline playback.',
        variant: errorCount > 0 ? 'warning' : 'success',
      });
      return;
    }

    if (errorCount > 0) {
      showToast({
        title: `Could not import ${errorCount} ${errorCount === 1 ? 'file' : 'files'}`,
        description: 'Only audio, video, .kar/.mid, and .lrc/.elrc/.txt files are supported.',
        variant: 'error',
      });
    }
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files ? Array.from(event.target.files) : null;
    event.target.value = '';
    void processFiles(selected);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!isImporting) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return;
    }
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    void processFiles(event.dataTransfer.files);
  };

  const totalCount = Math.max(1, importProgress.total);
  const completedCount = Math.min(totalCount, importProgress.completed);

  return (
    <div className={['flex flex-col gap-3', className].filter(Boolean).join(' ')}>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="audio/*,video/*,.kar,.mid,.midi,.lrc,.elrc,.txt"
        onChange={handleFileInputChange}
        disabled={isImporting}
        className="sr-only"
        aria-label="Import audio, video, or lyrics files"
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        onChange={handleFileInputChange}
        disabled={isImporting}
        className="sr-only"
        aria-label="Import folder of media and lyrics files"
      />

      <div
        role="region"
        aria-label="Local media importer"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={[
          'rounded-xl border border-dashed p-4 sm:p-5 transition-colors',
          isDragging ? 'border-accent bg-amber-tint/40' : 'border-seam bg-chrome/70',
        ].join(' ')}
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className={[
                'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border',
                isDragging
                  ? 'border-accent/50 bg-accent text-accent-ink'
                  : 'border-seam bg-deck text-accent',
              ].join(' ')}
              aria-hidden="true"
            >
              {isImporting ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Upload className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-ink">
                {isDragging ? 'Drop files to import' : 'Import songs and lyrics'}
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-muted leading-relaxed">
                Drop audio, video, <span className="font-mono text-ink">.kar</span>/
                <span className="font-mono text-ink">.mid</span>, or dual-stem{' '}
                <span className="font-mono text-ink">*_vocals.*</span> files. Matching{' '}
                <span className="font-mono text-ink">.lrc</span> or{' '}
                <span className="font-mono text-ink">.elrc</span> lyrics pair automatically.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              variant="primary"
              size="md"
              className="min-h-12 flex-1 sm:flex-initial"
              disabled={isImporting}
              loading={isImporting}
              leftIcon={<Upload className="h-4 w-4" aria-hidden="true" />}
              onClick={() => fileInputRef.current?.click()}
            >
              Select files
            </Button>
            <Button
              variant="secondary"
              size="md"
              className="min-h-12 flex-1 sm:flex-initial"
              disabled={isImporting}
              leftIcon={<FolderOpen className="h-4 w-4" aria-hidden="true" />}
              onClick={() => folderInputRef.current?.click()}
            >
              Import folder
            </Button>
          </div>
        </div>

        {isImporting && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 pt-3.5 border-t border-seam flex flex-col gap-2"
          >
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-ink font-medium truncate">
                {importProgress.currentFile
                  ? `Importing ${importProgress.currentFile}`
                  : 'Preparing files...'}
              </span>
              <span className="kf-tabular text-muted shrink-0">
                {completedCount} / {totalCount}
              </span>
            </div>
            <progress
              className="kf-slider-progress h-2"
              max={totalCount}
              value={completedCount}
              aria-label="File import progress"
            />
          </div>
        )}

        {recentTracks.length > 0 && !isImporting && (
          <div className="mt-3.5 pt-3 border-t border-seam flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-muted">Imported:</span>
            {recentTracks.map((track) => (
              <div
                key={track.id}
                className="inline-flex items-center gap-1.5 rounded-lg border border-seam bg-deck px-2 py-1 text-xs"
              >
                <span className="kf-led-code px-1.5 py-0.5 text-xs">{track.songCode}</span>
                <span className="text-ink font-medium max-w-36 truncate">{track.title}</span>
                {track.sourceType === 'local-midi-kar' && <Badge variant="sky">MIDI</Badge>}
                {track.guideVocalBlobKey && <Badge variant="emerald">Dual Stem</Badge>}
              </div>
            ))}
          </div>
        )}
      </div>

      {(importErrors.length > 0 || errorMessage) && (
        <div
          role="alert"
          className="rounded-xl border border-crimson/40 bg-crimson-tint/40 p-3.5 sm:p-4 flex items-start justify-between gap-3"
        >
          <div className="flex items-start gap-3 min-w-0">
            <AlertCircle className="h-5 w-5 text-crimson shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink">
                {importErrors.length > 0
                  ? `${importErrors.length} ${importErrors.length === 1 ? 'file' : 'files'} could not be imported`
                  : errorMessage}
              </p>
              {importErrors.length > 0 && (
                <ul className="mt-1.5 flex flex-col gap-1 text-xs text-muted">
                  {importErrors.map((err, index) => (
                    <li key={`${err.fileName}-${index}`} className="break-words">
                      <span className="font-medium text-ink">{err.fileName}:</span> {err.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <Button
            variant="ghost"
            size="icon"
            onClick={clearImportErrors}
            aria-label="Dismiss import errors"
            className="min-h-12 min-w-12 lg:min-h-10 lg:min-w-10 shrink-0 -mr-1 -mt-1"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      )}
    </div>
  );
}
