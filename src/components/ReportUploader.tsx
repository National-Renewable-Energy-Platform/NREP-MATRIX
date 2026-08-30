'use client';

import { useEffect, useRef, useState } from 'react';
import { storage } from '@/lib/appwrite/client';
import { BUCKET_REPORTS } from '@/lib/appwrite/config';
import { authedFetch } from '@/lib/authed-fetch';
import { useAuth } from '@/lib/auth-context';
import { isAdmin } from '@/lib/permissions';
import type { ReportDoc } from '@/types';

function isImage(fileName: string): boolean {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  return ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(ext);
}

function fileIcon(fileName: string): string {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (['jpg','jpeg','png','gif','webp','svg'].includes(ext)) return '🖼️';
  if (['pdf'].includes(ext)) return '📄';
  if (['doc','docx'].includes(ext)) return '📝';
  if (['xls','xlsx','csv'].includes(ext)) return '📊';
  if (['ppt','pptx'].includes(ext)) return '📋';
  return '📎';
}

export function ReportUploader({
  targetId,
  canUpload,
  onReportUploaded,
}: {
  targetId: string;
  canUpload: boolean;
  onReportUploaded?: () => void;
}) {
  const { authUser, profile } = useAuth();
  const [reports,   setReports]   = useState<ReportDoc[]>([]);
  const [loading,   setLoading]   = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error,     setError]     = useState<string | null>(null);
  const [dragging,  setDragging]  = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const canDelete = (r: ReportDoc) =>
    !!authUser && (r.uploadedBy === authUser.$id || isAdmin(profile));

  async function load() {
    setLoading(true);
    try {
      const res = await authedFetch(`/api/targets/${targetId}/reports`);
      setReports((res.reports ?? []).filter((r: any) => !r.description?.startsWith('year:')));
    } catch (err: any) {
      setError(err.message ?? 'Could not load files.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, [targetId]);

  async function handleFile(file: File) {
    // 10 MB limit
    if (file.size > 10 * 1024 * 1024) {
      setError('File is too large. Maximum size is 10 MB.');
      return;
    }

    setUploading(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append('file', file);
      await authedFetch(`/api/targets/${targetId}/upload`, {
        method: 'POST',
        body: formData,
      });

      await load();
      onReportUploaded?.();
    } catch (err: any) {
      setError(err.message ?? 'Upload failed. Please try again.');
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }

  async function handleDelete(report: ReportDoc) {
    if (!window.confirm('Are you sure you want to delete this file?')) return;

    setDeletingId(report.$id);
    setError(null);
    try {
      await authedFetch(`/api/targets/${targetId}/reports/${report.$id}`, {
        method: 'DELETE',
      });
      setReports((prev) => prev.filter((r) => r.$id !== report.$id));
    } catch (err: any) {
      setError(err.message ?? 'Could not delete file.');
    } finally {
      setDeletingId(null);
    }
  }

  const downloadUrl = (fileId: string) =>
    storage.getFileDownload(BUCKET_REPORTS, fileId).toString();
  const previewUrl = (fileId: string) =>
    storage.getFilePreview(BUCKET_REPORTS, fileId, 300, 200).toString();

  return (
    <div className="overflow-hidden rounded-lg border-2 bg-white" style={{ borderColor: '#D0D8DA' }}>
      <div className="px-4 py-3 border-b" style={{ borderColor: '#E5E7EB', backgroundColor: '#F8FAFB' }}>
        <p className="text-sm font-bold text-gray-700">Reports & Screenshots</p>
      </div>

      <div className="p-4">
        {canUpload && (
          <label
            className="mb-4 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-5 text-center transition"
            style={{
              borderColor: dragging ? '#054653' : '#D98E2B',
              backgroundColor: dragging ? '#EEF6F7' : '#FFFBEB',
              opacity: uploading ? 0.7 : 1,
            }}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <span className="text-2xl">{uploading ? '⏳' : dragging ? '📂' : '📎'}</span>
            <span className="text-sm font-bold" style={{ color: dragging ? '#054653' : '#D97706' }}>
              {uploading
                ? 'Uploading…'
                : dragging
                  ? 'Drop to upload'
                  : 'Click to upload or drag & drop'}
            </span>
            <span className="text-xs text-gray-400">Documents, PDFs, screenshots — max 10 MB</span>
            <input
              ref={fileInput}
              type="file"
              className="hidden"
              accept="*/*"
              disabled={uploading}
              onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
            />
          </label>
        )}

        {!canUpload && (
          <p className="mb-3 text-xs italic text-gray-400">
            Only assigned team members can upload files to this target.
          </p>
        )}

        {error && (
          <div className="mb-3 rounded-lg border p-3" style={{ borderColor: '#FCA5A5', backgroundColor: '#FEF2F2' }}>
            <p className="text-sm text-red-700">{error}</p>
            <button onClick={() => setError(null)} className="mt-1 text-xs text-red-500 underline">Dismiss</button>
          </div>
        )}

        {loading && <p className="text-sm text-gray-400">Loading…</p>}

        {!loading && reports.length === 0 && (
          <p className="text-sm italic text-gray-300">No files uploaded yet.</p>
        )}

        {/* Screenshots */}
        {reports.some(r => isImage(r.fileName)) && (
          <div className="mb-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-400">Screenshots</p>
            <div className="grid grid-cols-2 gap-2">
              {reports.filter(r => isImage(r.fileName)).map((r) => (
                <a key={r.$id} href={downloadUrl(r.fileId)} target="_blank" rel="noopener noreferrer"
                  className="group relative overflow-hidden rounded-lg border-2 transition hover:border-[#054653]"
                  style={{ borderColor: '#E5E7EB' }}>
                  <img src={previewUrl(r.fileId)} alt={r.fileName}
                    className="h-32 w-full object-cover"
                    onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent p-2">
                    <p className="truncate text-[10px] font-medium text-white">{r.fileName}</p>
                  </div>
                  <div className="absolute inset-0 flex items-center justify-center opacity-0 transition group-hover:opacity-100"
                    style={{ backgroundColor: 'rgba(5,70,83,0.6)' }}>
                    <span className="rounded-full bg-white px-3 py-1 text-xs font-bold" style={{ color: '#054653' }}>
                      View ↗
                    </span>
                  </div>
                  {canDelete(r) && (
                    <button
                      type="button"
                      title="Delete file"
                      disabled={deletingId === r.$id}
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); handleDelete(r); }}
                      className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold text-white transition hover:bg-red-600 disabled:opacity-50"
                      style={{ backgroundColor: '#DC2626' }}
                    >
                      {deletingId === r.$id ? '…' : '✕'}
                    </button>
                  )}
                </a>
              ))}
            </div>
          </div>
        )}

        {/* Documents */}
        {reports.some(r => !isImage(r.fileName)) && (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">Documents</p>
            {reports.filter(r => !isImage(r.fileName)).map((r) => (
              <div key={r.$id} className="flex items-center justify-between rounded-lg border p-2.5"
                style={{ borderColor: '#E5E7EB' }}>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-lg shrink-0">{fileIcon(r.fileName)}</span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-gray-800">{r.fileName}</p>
                    <p className="text-[10px] text-gray-400">
                      {r.uploadedByName} · {new Date(r.uploadedAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>
                <div className="ml-2 flex shrink-0 items-center gap-1.5">
                  <a href={downloadUrl(r.fileId)} target="_blank" rel="noopener noreferrer"
                    className="rounded px-2 py-1 text-xs font-bold"
                    style={{ backgroundColor: '#EEF6F7', color: '#054653' }}>
                    Download
                  </a>
                  {canDelete(r) && (
                    <button
                      type="button"
                      disabled={deletingId === r.$id}
                      onClick={() => handleDelete(r)}
                      className="rounded px-2 py-1 text-xs font-bold text-white transition hover:bg-red-700 disabled:opacity-50"
                      style={{ backgroundColor: '#DC2626' }}
                    >
                      {deletingId === r.$id ? 'Deleting…' : 'Delete'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
