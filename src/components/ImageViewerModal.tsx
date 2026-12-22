import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { fitViewerImage } from '../utils/imageViewerFit';
import { X, ZoomIn, ZoomOut, RotateCcw, RotateCw, Download, Share2, Loader2 } from 'lucide-react';
import { saveBlobToDownloads } from '../utils/fileExport';
import { sharePreparedContent } from '../utils/shareUtils';

interface ImageViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  imageUrl?: string;
  images?: string[];
  initialIndex?: number;
  onIndexChange?: (index: number) => void;
  isImageLoading?: boolean;
  /** Optional caption for native sharing. Empty string shares only the image file. */
  shareText?: string;
}

export const ImageViewerModal: React.FC<ImageViewerModalProps> = ({
  isOpen,
  onClose,
  imageUrl,
  images,
  initialIndex = 0,
  onIndexChange,
  isImageLoading = false,
  shareText = 'Ảnh hiện trường từ HNL QLTC',
}) => {
  const allImages = images && images.length > 0 ? images : (imageUrl ? [imageUrl] : []);
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [scale, setScale] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [mediaAction, setMediaAction] = useState<'download' | 'share' | null>(null);
  const [mediaActionMessage, setMediaActionMessage] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [natural, setNatural] = useState({ width: 0, height: 0, url: '' });
  
  const initialDistRef = useRef(0);
  const initialScaleRef = useRef(1);
  const isDraggingRef = useRef(false);
  const lastPosRef = useRef({ x: 0, y: 0 });
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const onCloseRef = useRef(onClose);
  const onIndexChangeRef = useRef(onIndexChange);
  const pushedHistoryRef = useRef(false);
  const closedFromHistoryRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    onIndexChangeRef.current = onIndexChange;
  }, [onIndexChange]);

  useEffect(() => {
    if (isOpen) {
      setCurrentIndex(initialIndex >= 0 && initialIndex < allImages.length ? initialIndex : 0);
      setScale(1);
      setRotation(0);
      setPosition({ x: 0, y: 0 });
      setMediaAction(null);
      setMediaActionMessage('');
    }
  }, [isOpen, initialIndex]);

  // The caller may replace a thumbnail URL with the full-resolution Blob while the
  // viewer is already open. Do not reset navigation back to initialIndex when that
  // happens; only clamp the active index if the available image count shrinks.
  useEffect(() => {
    if (!isOpen) return;
    setCurrentIndex((current) => {
      if (allImages.length <= 0) return 0;
      return Math.min(Math.max(current, 0), allImages.length - 1);
    });
  }, [isOpen, allImages.length]);

  useEffect(() => {
    if (!isOpen || allImages.length <= 0) return;
    onIndexChangeRef.current?.(currentIndex);
  }, [isOpen, currentIndex, allImages.length]);

  useEffect(() => {
    if (!isOpen) return;

    try {
      window.history.pushState({ qlctImageViewer: true }, '');
      pushedHistoryRef.current = true;
      closedFromHistoryRef.current = false;
    } catch (_) {}

    const onPopState = () => {
      if (!pushedHistoryRef.current) return;
      pushedHistoryRef.current = false;
      closedFromHistoryRef.current = true;
      onCloseRef.current();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current();
      } else if (event.key === 'ArrowLeft') {
        handlePrev();
      } else if (event.key === 'ArrowRight') {
        handleNext();
      }
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKeyDown);
      if (pushedHistoryRef.current && !closedFromHistoryRef.current) {
        pushedHistoryRef.current = false;
        try {
          window.history.back();
        } catch (_) {}
      }
      closedFromHistoryRef.current = false;
    };
  }, [isOpen, allImages.length]);

  const activeImage = allImages[currentIndex] || imageUrl || '';

  // Measure the actual available stage, not a percentage of the entire screen.
  // The header/footer can wrap and safe-area insets vary between devices.
  useLayoutEffect(() => {
    const stage = containerRef.current;
    if (!isOpen || !stage) return;
    const measure = () => setViewport({ width: stage.clientWidth, height: stage.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [isOpen]);

  const measureImage = () => {
    const img = imageRef.current;
    if (img?.naturalWidth && img.naturalHeight) {
      setNatural({ width: img.naturalWidth, height: img.naturalHeight, url: activeImage });
    }
  };
  useLayoutEffect(() => { if (isOpen) measureImage(); }, [isOpen, activeImage]);
  const fitted = natural.url === activeImage
    ? fitViewerImage(natural.width, natural.height, viewport.width, viewport.height, rotation)
    : null;
  const rotateImage = (delta: number) => {
    setRotation(value => ((value + delta) % 360 + 360) % 360);
    setPosition({ x: 0, y: 0 });
    setScale(1);
  };
  const zoomImage = (delta: number) => {
    const next = Math.max(1, Math.min(5, scale + delta));
    setScale(next);
    if (next === 1) setPosition({ x: 0, y: 0 });
  };

  const handlePrev = () => {
    setCurrentIndex((current) => Math.max(0, current - 1));
    setScale(1);
    setRotation(0);
    setPosition({ x: 0, y: 0 });
  };

  const handleNext = () => {
    setCurrentIndex((current) => Math.min(Math.max(0, allImages.length - 1), current + 1));
    setScale(1);
    setRotation(0);
    setPosition({ x: 0, y: 0 });
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !isOpen) return;
    
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1 && scale <= 1) {
        swipeStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      } else {
        swipeStartRef.current = null;
      }
      if (e.touches.length === 2) {
        e.preventDefault();
        initialDistRef.current = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        initialScaleRef.current = scale;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && initialDistRef.current > 0) {
        e.preventDefault();
        swipeStartRef.current = null;
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        const newScale = Math.min(5, Math.max(1, initialScaleRef.current * (dist / initialDistRef.current)));
        setScale(newScale);
        if (newScale === 1) setPosition({ x: 0, y: 0 });
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) initialDistRef.current = 0;
      const start = swipeStartRef.current;
      swipeStartRef.current = null;
      if (!start || scale > 1 || e.changedTouches.length === 0) return;
      const end = e.changedTouches[0];
      const dx = end.clientX - start.x;
      const dy = end.clientY - start.y;
      if (Math.abs(dx) < 48 || Math.abs(dx) <= Math.abs(dy) * 1.15) return;
      if (dx < 0) handleNext();
      else handlePrev();
    };

    container.addEventListener('touchstart', onTouchStart, { passive: false });
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('touchend', onTouchEnd);
    container.addEventListener('touchcancel', onTouchEnd);

    return () => {
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', onTouchEnd);
      container.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [isOpen, scale, currentIndex, allImages.length]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (scale <= 1) return;
    isDraggingRef.current = true;
    lastPosRef.current = { x: e.clientX, y: e.clientY };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch(err){}
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDraggingRef.current) return;
    const dx = e.clientX - lastPosRef.current.x;
    const dy = e.clientY - lastPosRef.current.y;
    setPosition(prev => ({ x: prev.x + dx, y: prev.y + dy }));
    lastPosRef.current = { x: e.clientX, y: e.clientY };
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    isDraggingRef.current = false;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch(err){}
  };

  const loadActiveImageBlob = async (): Promise<Blob> => {
    if (!activeImage) throw new Error('Không có ảnh để xử lý.');
    const response = await fetch(activeImage, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Không tải được ảnh (${response.status}).`);
    const blob = await response.blob();
    if (!blob.size) throw new Error('Ảnh tải vệ rỗng.');
    return blob;
  };

  const extensionForMime = (mimeType: string) => {
    const mime = String(mimeType || '').toLowerCase();
    if (mime.includes('png')) return 'png';
    if (mime.includes('webp')) return 'webp';
    if (mime.includes('gif')) return 'gif';
    return 'jpg';
  };

  const blobToDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Không đọc được ảnh để chia sẻ.'));
    reader.readAsDataURL(blob);
  });

  const handleDownload = async () => {
    if (!activeImage || mediaAction || isImageLoading) return;
    setMediaAction('download');
    setMediaActionMessage('');
    try {
      const blob = await loadActiveImageBlob();
      const fileName = `HNL-QLTC-anh-${currentIndex + 1}-${Date.now()}.${extensionForMime(blob.type)}`;
      await saveBlobToDownloads(blob, fileName, blob.type || 'image/jpeg');
      setMediaActionMessage('Đã tải ảnh xuống.');
    } catch (error: any) {
      setMediaActionMessage(error?.message || 'Không thể tải ảnh xuống.');
    } finally {
      setMediaAction(null);
    }
  };

  const handleShare = async () => {
    if (!activeImage || mediaAction || isImageLoading) return;
    setMediaAction('share');
    setMediaActionMessage('');
    try {
      const blob = await loadActiveImageBlob();
      const mimeType = blob.type || 'image/jpeg';
      const fileName = `HNL-QLTC-anh-${currentIndex + 1}.${extensionForMime(mimeType)}`;
      const dataUrl = await blobToDataUrl(blob);
      const result = await sharePreparedContent({
        title: 'HNL QLTC - Chia sẻ ảnh',
        text: shareText,
        attachments: [{ id: `viewer-${currentIndex + 1}`, fileName, mimeType, dataUrl }],
        allowTextFallback: false,
      });
      if (result.status === 'cancelled') return;
      if (result.status !== 'shared' || result.sharedFiles < 1) {
        throw new Error('Thiết bị/trình duyệt chưa hỗ trợ chia sẻ file ảnh. Hãy dùng Tải xuống.');
      }
      setMediaActionMessage('Đã mở chia sẻ ảnh.');
    } catch (error: any) {
      setMediaActionMessage(error?.message || 'Không thể chia sẻ ảnh.');
    } finally {
      setMediaAction(null);
    }
  };

  if (!isOpen) return null;

  return (
    createPortal(<div data-hnl-image-viewer="true" className="fixed inset-0 bg-slate-950/95 z-[200] flex flex-col overflow-hidden animate-in fade-in" style={{ height: '100dvh' }}>
      <div data-hnl-ios-photo-viewer-header="true" className="flex shrink-0 items-center justify-between px-4 pb-2 pt-4 text-white z-10 bg-gradient-to-b from-slate-950 to-transparent" style={{
        paddingTop: 'max(1rem, env(safe-area-inset-top))',
        paddingLeft: 'max(1rem, env(safe-area-inset-left))',
        paddingRight: 'max(1rem, env(safe-area-inset-right))',
      }}>
        <h3 className="font-bold text-sm">
          Xem chi tiết ảnh {allImages.length > 1 ? `(${currentIndex + 1}/${allImages.length})` : ''}
        </h3>
        <button onClick={onClose} className="p-2 bg-slate-800/80 hover:bg-slate-700 rounded-full transition-colors backdrop-blur-sm">
          <X className="w-5 h-5" />
        </button>
      </div>
      
      <div 
        ref={containerRef}
        data-hnl-image-viewer-stage="true"
        className="flex-1 min-h-0 min-w-0 flex items-center justify-center overflow-hidden touch-none relative"
        onDoubleClick={() => { setScale(scale > 1 ? 1 : 2); setPosition({ x: 0, y: 0 }); }}
        onWheel={event => zoomImage(event.deltaY < 0 ? 0.25 : -0.25)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {allImages.length > 1 && currentIndex > 0 && (
          <button 
            onClick={handlePrev}
            className="absolute left-4 z-20 p-3 bg-slate-900/80 hover:bg-slate-800 text-white rounded-full shadow-lg transition-colors"
          >
            ‹
          </button>
        )}

        {activeImage ? (
          <>
            <img
              ref={imageRef}
              onLoad={measureImage}
              src={activeImage}
              alt="Full Photo"
              referrerPolicy="no-referrer"
              crossOrigin="anonymous"
              style={{
                width: fitted ? fitted.width : '100%',
                height: fitted ? fitted.height : '100%',
                maxWidth: 'none', maxHeight: 'none', flexShrink: 0,
                visibility: fitted ? 'visible' : 'hidden',
                transform: `translate(${position.x}px, ${position.y}px) scale(${scale}) rotate(${rotation}deg)`,
                transition: isDraggingRef.current ? 'none' : 'transform 0.1s ease-out'
              }}
              className="object-contain pointer-events-none select-none"
            />
            {isImageLoading && (
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 rounded-full bg-slate-950/85 px-3 py-2 text-xs font-bold text-white shadow-lg border border-white/10 flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Đang tải ảnh đầy đủ...
              </div>
            )}
          </>
        ) : (
          <div className="text-white/60 font-bold text-sm">Không có hình ảnh để hiển thị</div>
        )}

        {allImages.length > 1 && currentIndex < allImages.length - 1 && (
          <button 
            onClick={handleNext}
            className="absolute right-4 z-20 p-3 bg-slate-900/80 hover:bg-slate-800 text-white rounded-full shadow-lg transition-colors"
          >
            ›
          </button>
        )}
      </div>
      
      <div data-hnl-image-viewer-controls="true" className="shrink-0 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 z-10 bg-gradient-to-t from-slate-950 via-slate-950/95 to-transparent">
        <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-3">
          <button onClick={() => rotateImage(-90)} className="p-3 bg-slate-800 rounded-full text-white" aria-label="Xoay ảnh sang trái 90 độ" title="Xoay trái 90°">
            <RotateCcw className="w-5 h-5" />
          </button>
          <button onClick={() => zoomImage(-0.5)} className="p-3 bg-slate-800 rounded-full text-white" aria-label="Thu nhỏ ảnh">
            <ZoomOut className="w-5 h-5" />
          </button>
          <span className="text-white font-bold min-w-[3rem] text-center">{Math.round(scale * 100)}%</span>
          <button onClick={() => zoomImage(0.5)} className="p-3 bg-slate-800 rounded-full text-white" aria-label="Phóng to ảnh">
            <ZoomIn className="w-5 h-5" />
          </button>
          <button onClick={() => rotateImage(90)} className="p-3 bg-slate-800 rounded-full text-white" aria-label="Xoay ảnh sang phải 90 độ" title="Xoay phải 90°">
            <RotateCw className="w-5 h-5" />
          </button>
          {(scale > 1 || rotation % 360 !== 0 || position.x !== 0 || position.y !== 0) && (
            <button onClick={() => { setScale(1); setRotation(0); setPosition({x:0, y:0}); }} className="h-11 min-w-11 rounded-full bg-slate-800 px-3 text-xs font-black text-white" aria-label="Đặt lại ảnh" title="Đặt lại ảnh">
              Vừa ảnh
            </button>
          )}
        </div>

        {activeImage && (
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={handleDownload}
              disabled={Boolean(mediaAction) || isImageLoading}
              className="min-w-[8.5rem] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 border border-white/10"
            >
              {mediaAction === 'download' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              Tải xuống
            </button>
            <button
              type="button"
              onClick={handleShare}
              disabled={Boolean(mediaAction) || isImageLoading}
              className="min-w-[8.5rem] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2"
            >
              {mediaAction === 'share' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />}
              Chia sẻ
            </button>
          </div>
        )}
        {mediaActionMessage && (
          <div className="mt-2 text-center text-xs font-semibold text-slate-200" role="status">
            {mediaActionMessage}
          </div>
        )}
      </div>
    </div>, document.body)
  );
};
