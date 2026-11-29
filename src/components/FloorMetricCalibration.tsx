import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FloorPlan, FloorMetricCalibration as FloorMetricCalibrationData, Point2D, RoomProgressItem, WorkVolume } from '../types';
import { mapDirectHighlightPointerToFloor } from '../utils/floorHighlightDirectShapes';
import { findRoomObjectSnap } from '../utils/roomHighlightObjectSnap';
import { applyCadDrawingGuide } from '../utils/roomHighlightCadShortcuts';
import { createFloorMetricCalibration, getValidFloorMetricCalibration, floorMetricSourceKey } from '../utils/highlightMetricGeometry';
import { previewFloorCalibrationQuantities } from '../utils/roomQuantityAutoUpdate';
import { useFloorPlanToolPopover } from '../hooks/useFloorPlanToolPopover';
import {calibrationDraftKey,readCalibrationDraft,persistCalibrationDraft,clearCalibrationDraft,acknowledgeCalibrationDraft,type CalibrationDraftRecord,type CalibrationDraftScope} from '../utils/calibrationDraftStorage';

/** Only an explicit acknowledgement may be treated as a confirmed save.
 * Legacy callers return void and continue through the existing local-first sync. */
export type CalibrationSaveResult = void | { status: 'acknowledged' };

interface Props {
  floor: FloorPlan;
  imageContainer: HTMLElement | null;
  rotation: number;
  zoomScale: number;
  isFullscreen?: boolean;
  launch?: { floorId: string; token: number } | null;
  rooms: RoomProgressItem[];
  workVolumes: WorkVolume[];
  canSave: boolean;
  draftScope?: CalibrationDraftScope;
  onSave: (floorId: string, calibration: FloorMetricCalibrationData, expectedPreviewToken: string) => CalibrationSaveResult | Promise<CalibrationSaveResult>;
  onActiveChange?: (active: boolean) => void;
  /** Acknowledge a one-shot toolbar request before another tool can remount us. */
  onLaunchHandled?: (token: number) => void;
  objectSnapEnabled: boolean;
  objectSnapMidpoints: boolean;
  cadGridSnap: boolean;
  cadOrtho: boolean;
  cadPolar: boolean;
}
const floorPoint = (point: Point2D) => ({ x: Math.min(100,Math.max(0,point.x)), y: Math.min(100,Math.max(0,point.y)) });

/** Opt-in two-point calibration. Draws in the *existing* image overlay; zoom / pan
 * and rotation map through the same inverse pointer transform as direct Highlight.
 * Saving may recalculate explicitly linked, editable quantities via the parent.
 */
export const FloorMetricCalibration: React.FC<Props> = ({
  floor, imageContainer, rotation, zoomScale, isFullscreen=false, launch, rooms, workVolumes, canSave, draftScope, onSave, onActiveChange, onLaunchHandled,
  objectSnapEnabled, objectSnapMidpoints, cadGridSnap, cadOrtho, cadPolar,
}) => {
  const [active, setActive] = useState(false);
  const [points, setPoints] = useState<Point2D[]>([]);
  const [distanceInput, setDistanceInput] = useState('5');
  const [notice, setNotice] = useState('');
  const [savePhase, setSavePhase] = useState<'idle' | 'saving' | 'unconfirmed'>('idle');
  const submitting = useRef(false);
  const attempt = useRef(0);
  const storageKey=calibrationDraftKey(draftScope);
  const [online,setOnline]=useState(()=>typeof navigator==='undefined'||navigator.onLine!==false);
  useEffect(()=>{const update=()=>setOnline(navigator.onLine!==false);window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};},[]);
  const fullscreenPopover = useFloorPlanToolPopover(active || !!notice, isFullscreen, imageContainer,
    '[data-hnl-metric-calibrate-fullscreen="true"]', 328, 0.55);
  // Same inverse-zoom behavior as polygon drawing points. These are only visual
  // markers: keep the SVG pointer target full-size for precise mouse/touch input.
  const pointDisplayScale = 1 / Math.max(1, zoomScale);

  const image = imageContainer?.querySelector('img');
  const dimensions = { width: image?.naturalWidth || 0, height: image?.naturalHeight || 0 };
  const imageReady = !floor.imageOfflineStale && !!image?.complete && image.getAttribute('src') === floor.imageUrl && dimensions.width > 1 && dimensions.height > 1;
  const sourceRevision = JSON.stringify([floorMetricSourceKey(floor), floor.revision, floor.highlightMetricCalibration?.updatedAt, dimensions.width, dimensions.height]);
  const [draftSource, setDraftSource] = useState<string | null>(null);
  const remember=(next:Point2D[],distance:string,state:'editing'|'submitted')=>persistCalibrationDraft(storageKey,{version:1,source:sourceRevision,points:next,distance,state,savedAt:Date.now()});
  const saved = getValidFloorMetricCalibration(floor, dimensions);
  const actualDistance = Number(distanceInput.replace(',', '.'));
  const draft = imageReady && draftSource === sourceRevision && points.length === 2
    ? createFloorMetricCalibration(floor, dimensions, points[0], points[1], actualDistance)
    : null;
  const preview = draft ? previewFloorCalibrationQuantities(floor,draft,rooms,workVolumes) : null;
  const close = () => { attempt.current++; submitting.current=false; setSavePhase('idle'); setActive(false); onActiveChange?.(false); setPoints([]); setDraftSource(null); setNotice(''); };
  const discard = () => {
    if (submitting.current) return;
    if ((savePhase==='unconfirmed'||readCalibrationDraft(storageKey)?.state==='submitted') && !window.confirm('Bỏ bản nháp chưa xác nhận trên thiết bị? Thao tác này không hủy yêu cầu đã gửi.')) return;
    clearCalibrationDraft(storageKey); close();
  };
  useEffect(() => { close(); }, [floor.id,storageKey]);
  useEffect(() => {
    if (active && (!imageReady || draftSource !== sourceRevision || !canSave)) {
      const wasSubmitted = submitting.current || savePhase === 'unconfirmed';
      close();
      if(wasSubmitted||readCalibrationDraft(storageKey)?.state==='submitted')setSavePhase('unconfirmed');
      setNotice(wasSubmitted ? 'Dữ liệu mặt bằng đã thay đổi trong lúc gửi yêu cầu. Chưa xác nhận lưu; hãy kiểm tra Lưu & Đồng bộ và mở lại Đo tỷ lệ.' : 'Nguồn ảnh, tỷ lệ hoặc quyền đã thay đổi. Hãy mở lại Đo tỷ lệ.');
    }
  }, [active, imageReady, draftSource, sourceRevision, canSave, savePhase]);
  useEffect(() => () => { attempt.current++; submitting.current=false; onActiveChange?.(false); }, []);
  useEffect(() => {
    if (!active) return;
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && !submitting.current && savePhase!=='unconfirmed') discard(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [active,storageKey,savePhase]);
  const open = () => {
    if (submitting.current) return;
    if (active) { if(savePhase==='unconfirmed')return; discard(); return; }
    const previous=readCalibrationDraft(storageKey);
    if(previous?.state==='submitted'&&previous.source!==sourceRevision){
      // Never attach old points to a new image or overwrite a request of unknown outcome.
      setActive(false);onActiveChange?.(false);setPoints([]);setDraftSource(null);setSavePhase('unconfirmed');
      setNotice('Có yêu cầu lưu tỷ lệ chưa xác nhận thuộc phiên bản mặt bằng trước. Kiểm tra Lưu & Đồng bộ. Không tự gửi lại hoặc ghi đè.');return;
    }
    if (!canSave || !imageContainer || !imageReady) {
      setNotice('Chưa có ảnh mặt bằng sẵn sàng để hiệu chuẩn.'); return;
    }
    setDraftSource(sourceRevision);
    if(previous?.source===sourceRevision){
      setPoints(previous.points);setDistanceInput(previous.distance);
      setSavePhase(previous.state==='submitted'?'unconfirmed':'idle');
      setNotice(previous.state==='submitted'?'Khôi phục yêu cầu chưa xác nhận. Kiểm tra Lưu & Đồng bộ; không tự gửi lại.':'Đã khôi phục bản nháp. Kiểm tra lại trước khi lưu.');
    }else{
      setPoints([]);setDistanceInput('5');setSavePhase('idle');
      setNotice(previous?'Bản nháp thuộc phiên bản ảnh khác, không tự khôi phục. Chọn lại 2 điểm.':'Chọn 2 điểm chuẩn trên mặt bằng.');
    }
    setActive(true); onActiveChange?.(true);
  };
  useEffect(() => {
    if (launch?.floorId === floor.id && launch.token > 0) {
      onLaunchHandled?.(launch.token);
      open();
    }
    // Triggered only by toolbar click, not by image/zoom updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launch?.token]);
  const clickPoint = (event: React.PointerEvent<SVGSVGElement>) => {
    event.preventDefault(); event.stopPropagation();
    if (submitting.current || savePhase==='unconfirmed' || !imageContainer || !imageReady || draftSource !== sourceRevision || !canSave || event.button > 0) return;
    setSavePhase('idle');
    const rect = imageContainer.getBoundingClientRect();
    const raw = floorPoint(mapDirectHighlightPointerToFloor(event.clientX,event.clientY,rect,rotation));
    const viewport = rotation === 90 || rotation === 270 ? {width:rect.height,height:rect.width} : {width:rect.width,height:rect.height};
    const candidate = objectSnapEnabled ? findRoomObjectSnap(raw, rooms, viewport, {
      tolerancePx: event.pointerType === 'touch' ? 20 : 12, midpoints: objectSnapMidpoints,
    }) : null;
    const guided = candidate?.point || applyCadDrawingGuide(raw, points[0] || null, viewport, {
      gridSnap: cadGridSnap, ortho: cadOrtho, polar: cadPolar,
    });
    const next=points.length>=2?[floorPoint(guided)]:[...points,floorPoint(guided)];
    setPoints(next);setNotice(storageKey&&!remember(next,distanceInput,'editing')?'Không thể lưu bản nháp trên thiết bị.':'');
  };
  const save = async () => {
    if (submitting.current || savePhase !== 'idle') return;
    if (!online || navigator.onLine===false) {setNotice('Đang offline. Bản nháp được giữ; kết nối lại và kiểm tra trước khi lưu.');return;}
    if (!canSave || !draft || !preview || !active || !imageReady || draftSource !== sourceRevision) { setNotice('Đoạn chuẩn hoặc số mét không hợp lệ.'); return; }
    if (preview.blockedReason) { setNotice(preview.blockedReason); return; }
    if (!window.confirm(`Lưu hiệu chuẩn ${actualDistance} m cho tầng “${floor.floorName}”? Khối lượng có công thức liên kết có thể tự cập nhật: ${preview.changes.length} mục trong ${preview.changedRooms.size} phòng theo bảng xem trước. Số nhập tay và phần đã chốt được giữ nguyên. Tiếp tục?`)) return;
    const submittedRecord:CalibrationDraftRecord={version:1,source:sourceRevision,points,distance:distanceInput,state:'submitted',savedAt:Date.now()};
    if(storageKey&&!persistCalibrationDraft(storageKey,submittedRecord)){setNotice('Không thể bảo vệ bản nháp trước khi gửi hoặc có yêu cầu chưa xác nhận. Chưa lưu tỷ lệ.');return;}
    const currentAttempt = ++attempt.current;
    submitting.current = true;
    setSavePhase('saving');
    setNotice('Đang gửi yêu cầu lưu tỷ lệ…');
    try {
      const result = await onSave(floor.id,draft,preview.token);
      // A valid acknowledgement can arrive after realtime changed the floor and closed the panel.
      // Only clear the original submitted record, never a different/newer draft.
      if(result?.status==='acknowledged'&&storageKey)acknowledgeCalibrationDraft(storageKey,submittedRecord);
      if (attempt.current !== currentAttempt) return;
      if (result?.status === 'acknowledged') { close(); return; }
      setSavePhase('unconfirmed');
      setNotice('Đã gửi yêu cầu cục bộ; chưa có xác nhận từ Firestore. Kiểm tra Lưu & Đồng bộ. Không bấm lưu lại khi chưa xác minh.');
    } catch (error) {
      if (attempt.current !== currentAttempt) return;
      // A transport error may follow a successful commit. Do not replay automatically.
      setSavePhase('unconfirmed');
      setNotice(error instanceof Error ? error.message+' — kiểm tra Lưu & Đồng bộ trước khi tạo yêu cầu mới.' : 'Không thể xác nhận lưu tỷ lệ. Bản nháp vẫn được giữ.');
    } finally {
      if (attempt.current === currentAttempt) submitting.current = false;
    }
  };
  return <>
    {(active || notice) && <div data-hnl-floor-metric-calibration="true"
      style={isFullscreen ? fullscreenPopover : undefined}
      className="absolute left-2 top-16 z-[85] pointer-events-auto w-[min(328px,calc(100vw-32px))] max-h-[calc(100dvh-6rem)] overflow-y-auto overscroll-contain">
      {/* Match the Display settings panel in BOTH floor viewing modes. The existing
          calibration geometry, draft and persistence paths stay untouched. */}
      <div data-hnl-metric-calibration-panel="true" className={`rounded-xl border p-2 text-[11px] ${isFullscreen
        ? 'border-slate-600 bg-slate-800 text-slate-100 shadow-2xl'
        : 'border-slate-200 bg-white text-slate-700 shadow-xl'}`}>
        <div className="flex justify-between items-center gap-2">
          <span className="font-extrabold">📏 Đo tỷ lệ mặt bằng</span>
          <div className="flex items-center gap-1.5 shrink-0">
            {canSave && !active && savePhase!=='unconfirmed' && <button type="button" onClick={open}
              className="rounded-lg bg-indigo-600 px-2 py-1.5 font-bold text-white hover:bg-indigo-700">Chọn 2 điểm</button>}
            <button type="button" data-hnl-metric-calibration-close="true" aria-label="Đóng bảng Đo tỷ lệ"
              title="Đóng bảng Đo tỷ lệ" disabled={savePhase === 'saving'} onClick={(event) => { event.stopPropagation(); discard(); }}
              className={`rounded-lg px-2 py-1.5 font-bold ${isFullscreen
                ? 'bg-slate-700 text-slate-100 hover:bg-slate-600'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>✕</button>
          </div>
        </div>
        <div className={`mt-1 text-[10px] ${isFullscreen ? 'text-slate-200' : 'text-slate-600'}`} role="status">
          {saved.valid ? `Đã hiệu chuẩn: 1 px ≈ ${saved.value.metresPerPixel.toLocaleString('vi-VN',{maximumFractionDigits:5})} m` : ('reason' in saved ? saved.reason : 'Chưa hiệu chuẩn.')}
        </div>
        {!active&&notice&&<div role="status" data-hnl-calibration-save-state={savePhase} className="mt-2 font-bold text-amber-600">{notice}</div>}
        {active && <div className={`mt-2 border-t pt-2 space-y-2 ${isFullscreen ? 'border-slate-600' : 'border-slate-200'}`}>
          <div className={isFullscreen ? 'text-indigo-200' : 'text-indigo-700'}>Đã chọn {points.length}/2 điểm.</div>
          <label className="block">Chiều dài thực tế (m)
            <input aria-label="Chiều dài hiệu chuẩn mét" type="text" inputMode="decimal" value={distanceInput}
              disabled={savePhase !== 'idle'} onChange={(e)=>{const distance=e.target.value;setDistanceInput(distance);setNotice(storageKey&&!remember(points,distance,'editing')?'Không thể lưu bản nháp trên thiết bị.':'');}} className="mt-1 w-full rounded-lg bg-white p-2 text-slate-900" />
          </label>
          {draft && <div className={isFullscreen ? 'text-emerald-200' : 'text-emerald-700'}>Tỷ lệ dự kiến: {draft.metresPerPixel.toLocaleString('vi-VN',{maximumFractionDigits:6})} m/px</div>}
          {preview && <div data-hnl-calibration-quantity-preview="true" className="border rounded p-1.5 space-y-1">
            <div className="font-bold">KL dự kiến: {preview.changes.length} mục / {preview.changedRooms.size} phòng</div>
            {preview.changes.length === 0 ? <div>Không có khối lượng liên kết thay đổi.</div> : <div className="max-h-40 overflow-y-auto overscroll-contain space-y-1" tabIndex={0} aria-label="Danh sách khối lượng dự kiến thay đổi">
              {preview.changes.map(change=><div key={JSON.stringify([change.roomId,change.settingId])} className="border-t pt-1 break-words"><div className="font-medium">{change.roomName || change.roomId} · {change.label}</div><div>{change.before.toLocaleString('vi-VN',{maximumFractionDigits:2})} → {change.after.toLocaleString('vi-VN',{maximumFractionDigits:2})} {change.unit}</div></div>)}
            </div>}
            <div>Chỉ là dự kiến trên dữ liệu hiện có; xác nhận sẽ gửi lưu theo cơ chế đồng bộ hiện tại.</div>
            {preview.blockedReason && <div role="alert" className="font-bold">{preview.blockedReason}</div>}
          </div>}
          {!online && <div role="status">Đang offline — chỉ đo và giữ bản nháp, chưa gửi lưu.</div>}
          {notice && <div role="status" data-hnl-calibration-save-state={savePhase} className={isFullscreen ? 'text-amber-200' : 'text-amber-700'}>{notice}</div>}
          <div className="flex gap-2">
            <button type="button" disabled={!draft || !preview || !!preview.blockedReason || savePhase !== 'idle' || !online} onClick={save} className="bg-emerald-700 text-white disabled:opacity-50 rounded-lg px-2 py-1.5 font-bold">Xác nhận lưu tỷ lệ</button>
            <button type="button" disabled={savePhase !== 'idle'} onClick={()=>{setPoints([]);setNotice('');remember([],distanceInput,'editing');}} className={`rounded-lg px-2 py-1.5 ${isFullscreen ? 'bg-slate-700 text-slate-100' : 'bg-slate-100 text-slate-700'}`}>Chọn lại</button>
          </div>
        </div>}
      </div>
    </div>}
    {active && imageContainer && createPortal(
      <svg data-hnl-floor-metric-calibration-canvas="true" className="absolute inset-0 w-full h-full z-[78] cursor-crosshair"
        style={{touchAction:'none',pointerEvents:'auto'}} viewBox="0 0 100 100" preserveAspectRatio="none"
        onPointerDown={clickPoint} onClick={(event)=>{event.stopPropagation();event.preventDefault();}}
        onContextMenu={(event)=>{event.stopPropagation();event.preventDefault();}}>
        {points.length===2 && <line x1={points[0].x} y1={points[0].y} x2={points[1].x} y2={points[1].y}
          stroke="#f59e0b" strokeWidth={0.4 * pointDisplayScale} pointerEvents="none" />}
        <g data-hnl-metric-small-points="true" pointerEvents="none">
          {points.map((p,i)=><circle key={i} cx={p.x} cy={p.y}
            r={0.45 * pointDisplayScale} stroke="#0f172a" strokeWidth={0.16 * pointDisplayScale} fill="#f59e0b" />)}
        </g>
      </svg>,imageContainer)}
  </>;
};
