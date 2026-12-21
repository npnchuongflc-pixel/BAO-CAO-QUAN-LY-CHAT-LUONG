import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ExternalLink, Image as ImageIcon, Loader2, X, ZoomIn } from 'lucide-react';

export interface EvidenceImageItem {
  key: string;
  title: string;
  viewUrl: string;
  thumbUrl: string;
  fullUrl: string;
}

interface EvidencePreviewProps {
  urls: string[];
  align?: 'left' | 'right';
  compact?: boolean;
  emptyText?: string;
}

const resolvedFolderCache = new Map<string, EvidenceImageItem[]>();
const inflightFolderRequests = new Map<string, Promise<EvidenceImageItem[]>>();
let refreshBypassUntil = 0;

export function clearEvidenceCache(): void {
  resolvedFolderCache.clear();
  refreshBypassUntil = Date.now() + 5000;
}

function extractDriveFileId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname !== 'drive.google.com' && parsed.hostname !== 'docs.google.com') {
      return null;
    }
    const fileMatch = /\/file\/d\/([a-zA-Z0-9_-]{10,120})/.exec(parsed.pathname);
    if (fileMatch) return fileMatch[1];
    const paramId = parsed.searchParams.get('id') || '';
    if (
      (parsed.pathname.includes('/open') ||
        parsed.pathname.includes('/uc') ||
        parsed.pathname.includes('/thumbnail')) &&
      /^[a-zA-Z0-9_-]{10,120}$/.test(paramId)
    ) {
      return paramId;
    }
    return null;
  } catch {
    return null;
  }
}

function isDriveFolderUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      (parsed.hostname === 'drive.google.com' || parsed.hostname === 'docs.google.com') &&
      /\/folders\/([a-zA-Z0-9_-]{10,120})/.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

function isDirectImageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.endsWith('.googleusercontent.com')) return true;
    return /\.(png|jpe?g|webp|gif|bmp)(\?|$)/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

async function resolveDriveFolderUrl(url: string): Promise<EvidenceImageItem[]> {
  const cached = resolvedFolderCache.get(url);
  if (cached) return cached;

  const existing = inflightFolderRequests.get(url);
  if (existing) return existing;

  const shouldRefresh = Date.now() < refreshBypassUntil;
  const query = shouldRefresh
    ? `/api/evidence/resolve?url=${encodeURIComponent(url)}&refresh=1`
    : `/api/evidence/resolve?url=${encodeURIComponent(url)}`;

  const promise = fetch(query)
    .then(async (res) => {
      if (!res.ok) return [];
      const data = (await res.json()) as {
        items?: Array<{
          fileId: string;
          title: string;
          viewUrl: string;
          thumbUrl: string;
          fullUrl: string;
        }>;
      };
      const mapped: EvidenceImageItem[] = (data.items ?? []).map((item) => ({
        key: `${url}::${item.fileId}`,
        title: item.title || 'Ảnh minh chứng',
        viewUrl: item.viewUrl || url,
        thumbUrl: item.thumbUrl,
        fullUrl: item.fullUrl,
      }));
      resolvedFolderCache.set(url, mapped);
      return mapped;
    })
    .catch(() => [])
    .finally(() => {
      inflightFolderRequests.delete(url);
    });

  inflightFolderRequests.set(url, promise);
  return promise;
}

export const EvidencePreview: React.FC<EvidencePreviewProps> = ({
  urls,
  align = 'right',
  compact = false,
  emptyText = 'Chưa có link',
}) => {
  const urlKey = urls.join('||');
  const [resolvedByUrl, setResolvedByUrl] = useState<Record<string, EvidenceImageItem[]>>({});
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [failedKeys, setFailedKeys] = useState<Record<string, boolean>>({});
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [lightboxLoading, setLightboxLoading] = useState(false);

  const folderUrls = useMemo(() => urls.filter(isDriveFolderUrl), [urlKey]);

  useEffect(() => {
    if (folderUrls.length === 0) {
      setLoadingFolders(false);
      return;
    }

    let cancelled = false;
    const uncached = folderUrls.filter((u) => !resolvedFolderCache.has(u));
    if (uncached.length > 0) {
      setLoadingFolders(true);
    }

    Promise.all(
      folderUrls.map(async (u) => ({
        url: u,
        items: await resolveDriveFolderUrl(u),
      }))
    ).then((results) => {
      if (cancelled) return;
      const nextMap: Record<string, EvidenceImageItem[]> = {};
      for (const r of results) {
        nextMap[r.url] = r.items;
      }
      setResolvedByUrl(nextMap);
      setLoadingFolders(false);
    });

    return () => {
      cancelled = true;
    };
  }, [urlKey]);

  const images = useMemo(() => {
    const collected: EvidenceImageItem[] = [];
    const seen = new Set<string>();

    for (const url of urls) {
      if (isDriveFolderUrl(url)) {
        const folderItems = resolvedByUrl[url] ?? resolvedFolderCache.get(url) ?? [];
        for (const item of folderItems) {
          if (!seen.has(item.thumbUrl) && !failedKeys[item.key]) {
            seen.add(item.thumbUrl);
            collected.push(item);
          }
        }
        continue;
      }

      const fileId = extractDriveFileId(url);
      if (fileId) {
        const key = `${url}::${fileId}`;
        const thumbUrl = `/api/evidence/image?id=${encodeURIComponent(fileId)}&w=400`;
        if (!seen.has(thumbUrl) && !failedKeys[key]) {
          seen.add(thumbUrl);
          collected.push({
            key,
            title: 'Ảnh minh chứng',
            viewUrl: url,
            thumbUrl,
            fullUrl: `/api/evidence/image?id=${encodeURIComponent(fileId)}&w=1600`,
          });
        }
        continue;
      }

      if (isDirectImageUrl(url)) {
        const key = `direct::${url}`;
        if (!seen.has(url) && !failedKeys[key]) {
          seen.add(url);
          collected.push({
            key,
            title: 'Ảnh minh chứng',
            viewUrl: url,
            thumbUrl: url,
            fullUrl: url,
          });
        }
      }
    }

    return collected;
  }, [urls, resolvedByUrl, failedKeys]);

  useEffect(() => {
    if (lightboxIndex === null) return;
    setLightboxLoading(true);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxIndex(null);
      } else if (e.key === 'ArrowRight') {
        setLightboxIndex((prev) =>
          prev === null || images.length === 0 ? null : (prev + 1) % images.length
        );
      } else if (e.key === 'ArrowLeft') {
        setLightboxIndex((prev) =>
          prev === null || images.length === 0
            ? null
            : (prev - 1 + images.length) % images.length
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIndex, images.length]);

  useEffect(() => {
    if (lightboxIndex !== null && lightboxIndex >= images.length) {
      setLightboxIndex(images.length > 0 ? 0 : null);
    }
  }, [lightboxIndex, images.length]);

  if (urls.length === 0) {
    return <span className="text-xs text-slate-400">{emptyText}</span>;
  }

  const maxVisible = compact ? 2 : 3;
  const visibleImages = images.slice(0, maxVisible);
  const remainingCount = Math.max(0, images.length - maxVisible);
  const alignItemsClass = align === 'right' ? 'items-end justify-end' : 'items-start justify-start';
  const thumbSizeClass = compact ? 'h-12 w-16' : 'h-16 w-24';

  const activeLightboxItem =
    lightboxIndex !== null && images[lightboxIndex] ? images[lightboxIndex] : null;

  return (
    <div className={`flex flex-col gap-1.5 ${align === 'right' ? 'items-end' : 'items-start'}`}>
      {loadingFolders && images.length === 0 ? (
        <div
          className={`flex ${thumbSizeClass} items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-400 animate-pulse`}
          aria-label="Đang tải ảnh minh chứng"
        >
          <ImageIcon className="h-4 w-4" aria-hidden="true" />
        </div>
      ) : visibleImages.length > 0 ? (
        <div className={`flex flex-wrap gap-1.5 ${alignItemsClass}`}>
          {visibleImages.map((img, idx) => {
            const isLastWithMore = idx === visibleImages.length - 1 && remainingCount > 0;
            return (
              <button
                key={img.key}
                type="button"
                onClick={() => {
                  setLightboxLoading(true);
                  setLightboxIndex(idx);
                }}
                title={img.title || 'Bấm để phóng to ảnh minh chứng'}
                className={`group relative overflow-hidden rounded-lg border border-slate-200 bg-slate-100 transition-colors hover:border-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 cursor-pointer ${thumbSizeClass}`}
              >
                <img
                  src={img.thumbUrl}
                  alt={img.title || 'Ảnh minh chứng vi phạm'}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setFailedKeys((prev) => ({
                      ...prev,
                      [img.key]: true,
                    }))
                  }
                  className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-105"
                />
                {isLastWithMore ? (
                  <span className="absolute inset-0 flex items-center justify-center bg-slate-900/60 font-mono text-xs font-bold text-white tabular-nums">
                    +{remainingCount}
                  </span>
                ) : (
                  <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-900/0 text-white opacity-0 transition-opacity duration-150 group-hover:bg-slate-900/35 group-hover:opacity-100">
                    <ZoomIn className="h-4 w-4 drop-shadow" aria-hidden="true" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ) : null}

      <div
        className={`flex flex-wrap gap-x-2.5 gap-y-0.5 ${
          align === 'right' ? 'justify-end' : 'justify-start'
        }`}
      >
        {urls.map((url, linkIdx) => (
          <a
            key={`${url}-${linkIdx}`}
            href={url}
            target="_blank"
            rel="noreferrer"
            className={`inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline whitespace-nowrap ${
              visibleImages.length > 0 ? 'text-xs' : 'text-sm'
            }`}
          >
            <span>
              {visibleImages.length > 0
                ? urls.length > 1
                  ? `Mở link ${linkIdx + 1}`
                  : 'Mở link gốc'
                : urls.length > 1
                  ? `Xem minh chứng ${linkIdx + 1}`
                  : 'Xem minh chứng'}
            </span>
            <ExternalLink
              className={visibleImages.length > 0 ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0'}
              aria-hidden="true"
            />
          </a>
        ))}
      </div>

      {activeLightboxItem &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Xem ảnh minh chứng"
            className="fixed inset-0 z-[100] flex flex-col bg-slate-950/90 backdrop-blur-xs"
            onClick={() => setLightboxIndex(null)}
          >
            {/* Top Toolbar */}
            <div
              className="flex shrink-0 items-center justify-between gap-4 border-b border-white/10 px-5 py-3.5 text-white"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="min-w-0 flex items-center gap-3">
                <span className="font-mono text-xs font-semibold text-slate-300 tabular-nums whitespace-nowrap">
                  Ảnh {(lightboxIndex ?? 0) + 1} / {images.length}
                </span>
                <span className="truncate text-sm font-semibold text-white">
                  {activeLightboxItem.title}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-2.5">
                <a
                  href={activeLightboxItem.viewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-white/20 whitespace-nowrap"
                >
                  <span>Mở trên Drive</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>

                <button
                  type="button"
                  onClick={() => setLightboxIndex(null)}
                  aria-label="Đóng ảnh"
                  className="rounded-lg p-1.5 text-slate-300 transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Image Stage */}
            <div
              className="relative flex min-h-0 flex-1 items-center justify-center p-4 sm:p-8"
              onClick={() => setLightboxIndex(null)}
            >
              {images.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxLoading(true);
                    setLightboxIndex((prev) =>
                      prev === null ? 0 : (prev - 1 + images.length) % images.length
                    );
                  }}
                  aria-label="Ảnh trước"
                  className="absolute left-3 z-10 rounded-full border border-white/15 bg-slate-900/75 p-2.5 text-white transition-colors hover:bg-slate-800 cursor-pointer sm:left-6"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              )}

              <div
                className="relative flex max-h-full max-w-full items-center justify-center"
                onClick={(e) => e.stopPropagation()}
              >
                {lightboxLoading && (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <Loader2 className="h-7 w-7 animate-spin text-white/80" aria-hidden="true" />
                  </div>
                )}
                <img
                  key={activeLightboxItem.fullUrl}
                  src={activeLightboxItem.fullUrl}
                  alt={activeLightboxItem.title || 'Ảnh minh chứng'}
                  referrerPolicy="no-referrer"
                  onLoad={() => setLightboxLoading(false)}
                  onError={() => setLightboxLoading(false)}
                  className="max-h-[82vh] max-w-[90vw] rounded-lg border border-white/10 bg-slate-900 object-contain shadow-2xl"
                />
              </div>

              {images.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxLoading(true);
                    setLightboxIndex((prev) =>
                      prev === null ? 0 : (prev + 1) % images.length
                    );
                  }}
                  aria-label="Ảnh sau"
                  className="absolute right-3 z-10 rounded-full border border-white/15 bg-slate-900/75 p-2.5 text-white transition-colors hover:bg-slate-800 cursor-pointer sm:right-6"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
