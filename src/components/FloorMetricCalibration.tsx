import {planRoomQuantityAdjustment,type QuantityAdjustmentInput} from '../utils/roomQuantityAdjustment';
import {QuantityChangeRows} from './QuantityAdjustmentDialog';
import type {ProjectChildCatalogItem} from '../utils/projectChildCatalog';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FloorPlan, FloorMetricCalibration as FloorMetricCalibrationData, Point2D, RoomProgressItem, WorkVolume } from '../types';
import { findRoomObjectSnap } from '../utils/roomHighlightObjectSnap';
import { applyCadDrawingGuide } from '../utils/roomHighlightCadShortcuts';
import { createFloorMetricCalibration, getValidFloorMetricCalibration, floorCalibrationDraftToken, mapCalibrationPointerToFloor } from '../utils/floorMetricCalibration';
import { previewFloorCalibrationQuantities } from '../utils/roomQuantityAutoUpdate';
import { useFloorPlanToolPopover } from '../hooks/useFloorPlanToolPopover';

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
  onReviewSave?: (request:QuantityAdjustmentInput&{token:string})=>Promise<void>;
  childDisplayCatalog?:readonly ProjectChildCatalogItem[];
  onSave: (floorId: string, calibration: FloorMetricCalibrationData, expectedToken: string) => Promise<void>;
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
 * Saving this candidate only updates calibration metadata; existing quantities are untouched.
 */
export const FloorMetricCalibration: React.FC<Props> = ({
  floor, imageContainer, rotation, zoomScale, isFullscreen=false, launch, rooms, workVolumes, canSave, onSave,onReviewSave,childDisplayCatalog, onActiveChange, onLaunchHandled,
  objectSnapEnabled, objectSnapMidpoints, cadGridSnap, cadOrtho, cadPolar,
}) => {
  const [active, setActive] = useState(false);
  const [points, setPoints] = useState<Point2D[]>([]);
  const [distanceInput, setDistanceInput] = useState('5');
  const [notice, setNotice] = useState('');
  const savingRef = useRef(false);
  const [saving,setSaving] = useState(false);
  const fullscreenPopover = useFloorPlanToolPopover(active || !!notice, isFullscreen, imageContainer,
    '[data-hnl-metric-calibrate-fullscreen="true"]', 328, 0.55);
  // Same inverse-zoom behavior as polygon drawing points. These are only visual
  // markers: keep the SVG pointer target full-size for precise mouse/touch input.
  const pointDisplayScale = 1 / Math.max(1, zoomScale);

  const image = imageContainer?.querySelector('img');
  const dimensions = { width: image?.naturalWidth || 0, height: image?.naturalHeight || 0 };
  const imageReady = !floor.imageOfflineStale && !!image?.complete && image.getAttribute('src') === floor.imageUrl && dimensions.width > 1 && dimensions.height > 1;
  const sourceRevision = JSON.stringify([floorCalibrationDraftToken(floor), dimensions.width, dimensions.height]);
  const [draftSource, setDraftSource] = useState<string | null>(null);
  const saved = getValidFloorMetricCalibration(floor, dimensions);
  const actualDistance = Number(distanceInput.replace(',', '.'));
  const draft = imageReady && draftSource === sourceRevision && points.length === 2
    ? createFloorMetricCalibration(floor, dimensions, points[0], points[1], actualDistance)
    : null;
  const [acceptedIds,setAcceptedIds]=useState<string[]>([]);
  const review=React.useMemo(()=>{
    if(!draft||!onReviewSave)return null;
    try{return {plan:planRoomQuantityAdjustment({kind:'calibration',floorId:floor.id,calibration:draft,acceptedRoomIds:acceptedIds},floor,rooms,workVolumes)};}
    catch(error){return {error:error instanceof Error?error.message:String(error)};}
  },[draft,floor,rooms,workVolumes,onReviewSave,acceptedIds]);
  const preview=React.useMemo(()=>draft&&!onReviewSave?previewFloorCalibrationQuantities(floor,draft,rooms,workVolumes):null,[draft,floor,rooms,workVolumes,onReviewSave]);
  const close = () => { setAcceptedIds([]);setActive(false); onActiveChange?.(false); setPoints([]); setDraftSource(null); setNotice(''); };
  useEffect(() => { close(); }, [floor.id]);
  useEffect(() => {
    if (active && (!imageReady || draftSource !== sourceRevision || !canSave)) {
      close();
      setNotice('Nguồn ảnh, tỷ lệ hoặc quyền đã thay đổi. Hãy mở lại Đo tỷ lệ.');
    }
  }, [active, imageReady, draftSource, sourceRevision, canSave]);
  useEffect(() => () => { onActiveChange?.(false); }, []);
  useEffect(() => {
    if (!active) return;
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [active]);
  const open = () => {
    if (active) { close(); return; }
    if (!canSave || !imageContainer || !imageReady) {
      setNotice('Chưa có ảnh mặt bằng sẵn sàng để hiệu chuẩn.'); return;
    }
    setDraftSource(sourceRevision); setAcceptedIds([]);setPoints([]); setNotice('Chọn 2 điểm chuẩn trên mặt bằng.');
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
    if (!imageContainer || !imageReady || draftSource !== sourceRevision || !canSave || event.button > 0) return;
    const rect = imageContainer.getBoundingClientRect();
    const raw = floorPoint(mapCalibrationPointerToFloor(event.clientX,event.clientY,rect,rotation));
    const viewport = rotation === 90 || rotation === 270 ? {width:rect.height,height:rect.width} : {width:rect.width,height:rect.height};
    const candidate = objectSnapEnabled ? findRoomObjectSnap(raw, rooms, viewport, {
      tolerancePx: event.pointerType === 'touch' ? 20 : 12, midpoints: objectSnapMidpoints,
    }) : null;
    const guided = candidate?.point || applyCadDrawingGuide(raw, points[0] || null, viewport, {
      gridSnap: cadGridSnap, ortho: cadOrtho, polar: cadPolar,
    });
    setAcceptedIds([]);setPoints((prev) => prev.length >= 2 ? [floorPoint(guided)] : [...prev, floorPoint(guided)]);
    setNotice('');
  };
  const save = async () => {
    if (savingRef.current) return;
    if (!canSave || !draft || !active || !imageReady || draftSource !== sourceRevision) { setNotice('Đoạn chuẩn hoặc số mét không hợp lệ.'); return; }
    if(onReviewSave&&!review?.plan){setNotice(review?.error||'Chưa tính được phạm vi điều chỉnh.');return;}
    if (!window.confirm(onReviewSave?`Lưu hiệu chuẩn ${actualDistance} m cho tầng “${floor.floorName}” và ${review?.plan?.changes.length||0} khối lượng liên kết đã xem trước? Chỉ điều chỉnh phòng nghiệm thu đã tích; giữ nguyên KL nhập tay.`:`Lưu hiệu chuẩn ${actualDistance} m cho tầng “${floor.floorName}”? Không tự sửa khối lượng hoặc nghiệm thu đã lưu.`)) return;
    savingRef.current = true; setSaving(true);
    try {
      if(onReviewSave&&review?.plan)await onReviewSave({...review.plan.input,token:review.plan.token});
      else await onSave(floor.id,draft,floorCalibrationDraftToken(floor));
      close();
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Chưa lưu tỷ lệ.'); }
    finally { savingRef.current = false; setSaving(false); }
  };
  return <>
    {(active || notice) && <div data-hnl-floor-metric-calibration="true"
      style={isFullscreen ? fullscreenPopover : undefined}
      className="absolute left-2 top-2 z-[85] pointer-events-auto w-[calc(100%-1rem)] max-w-[328px] max-h-[calc(100%-1rem)] overflow-y-auto overscroll-contain">
      {/* Match the Display settings panel in BOTH floor viewing modes. The existing
          calibration geometry, draft and persistence paths stay untouched. */}
      <div data-hnl-metric-calibration-panel="true" className={`rounded-xl border p-2 text-[11px] ${isFullscreen
        ? 'border-slate-600 bg-slate-800 text-slate-100 shadow-2xl'
        : 'border-slate-200 bg-white text-slate-700 shadow-xl'}`}>
        <div className="flex justify-between items-center gap-2">
          <span className="font-extrabold">📏 Đo tỷ lệ mặt bằng</span>
          <div className="flex items-center gap-1.5 shrink-0">
            {canSave && !active && <button type="button" onClick={open}
              className="rounded-lg bg-indigo-600 px-2 py-1.5 font-bold text-white hover:bg-indigo-700">Chọn 2 điểm</button>}
            <button type="button" data-hnl-metric-calibration-close="true" aria-label="Đóng bảng Đo tỷ lệ"
              title="Đóng bảng Đo tỷ lệ" onClick={(event) => { event.stopPropagation(); close(); }}
              className={`rounded-lg px-2 py-1.5 font-bold ${isFullscreen
                ? 'bg-slate-700 text-slate-100 hover:bg-slate-600'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>✕</button>
          </div>
        </div>
        <div className={`mt-1 text-[10px] ${isFullscreen ? 'text-slate-200' : 'text-slate-600'}`} role="status">
          {saved.valid ? `Đã hiệu chuẩn: 1 px ≈ ${saved.value.metresPerPixel.toLocaleString('vi-VN',{maximumFractionDigits:5})} m` : ('reason' in saved ? saved.reason : 'Chưa hiệu chuẩn.')}
        </div>
        {active && <div className={`mt-2 border-t pt-2 space-y-2 ${isFullscreen ? 'border-slate-600' : 'border-slate-200'}`}>
          <div className={isFullscreen ? 'text-indigo-200' : 'text-indigo-700'}>Đã chọn {points.length}/2 điểm.</div>
          {points.length < 2 ? <div className="text-[10px] leading-snug" role="note">Chạm 2 điểm chuẩn trên bản vẽ; nhập chiều dài ở bước tiếp theo.</div> : <>
          <label className="block">Chiều dài thực tế (m)
            <input aria-label="Chiều dài hiệu chuẩn mét" type="text" inputMode="decimal" value={distanceInput}
              onChange={(e)=>{setAcceptedIds([]);setDistanceInput(e.target.value)}} className="mt-1 w-full rounded-lg bg-white p-2 text-slate-900" />
          </label>
          {draft && <div className={isFullscreen ? 'text-emerald-200' : 'text-emerald-700'}>Tỷ lệ dự kiến: {draft.metresPerPixel.toLocaleString('vi-VN',{maximumFractionDigits:6})} m/px</div>}
          {onReviewSave?<div className="border rounded p-1.5" role="note">Tự tính lại KL liên kết. Phòng đã nghiệm thu chỉ điều chỉnh khi tích chọn và xác nhận; KL nhập tay giữ nguyên.</div>:<div className="border rounded p-1.5" role="note">Chỉ lưu tỷ lệ. KL liên kết được tính lại khi mở và lưu từng phòng; không tự ghi đè hồ sơ đã chốt.</div>}
          {review?.error&&<p className="text-rose-500">{review.error}</p>}
          {review?.plan&&<details open className="rounded-lg border p-1.5 bg-white text-slate-800" data-hnl-calibration-formula-preview="true">
            <summary className="font-bold cursor-pointer">Xem trước KL thay đổi ({review.plan.changes.length})</summary>
            <div className="max-h-44 overflow-y-auto space-y-2">
              <p className="text-[11px] text-amber-800">Đo tỷ lệ được lưu có nhật ký. Không dùng Ctrl+Z; muốn đảo lại, xác nhận điều chỉnh mới. Lịch sử hoàn tác trước đó sẽ kết thúc.</p>
              {review.plan.changes.length?<QuantityChangeRows rows={review.plan.changes} rooms={rooms} childDisplayCatalog={childDisplayCatalog}/>:<p>Không có KL cần đổi.</p>}
              {[...new Set(review.plan.acceptedCandidates.map(row=>row.roomId))].map(id=><label className="flex items-center gap-2 font-medium" key={id}><input type="checkbox" checked={acceptedIds.includes(id)} disabled={review.plan!.blockedAcceptedRoomIds.includes(id)} onChange={e=>setAcceptedIds(old=>e.target.checked?[...old,id]:old.filter(x=>x!==id))}/>{rooms.find(r=>r.id===id)?.roomName||id} · Đã nghiệm thu</label>)}
              {review.plan.acceptedCandidates.length>0&&<QuantityChangeRows rows={review.plan.acceptedCandidates} rooms={rooms} childDisplayCatalog={childDisplayCatalog}/>}
              {review.plan.unresolved.length>0&&<div className="text-amber-700">Không đổi công thức chưa xác định: {review.plan.unresolved.join('; ')}</div>}
            </div>
          </details>}

          {draft&&preview&&<details data-hnl-calibration-formula-preview="true" className="rounded-lg border p-1.5">
            <summary className="font-bold cursor-pointer">Xem trước KL thay đổi ({preview.changes.length})</summary>
            <div className="max-h-36 overflow-y-auto mt-1 space-y-1">
              {preview.changes.slice(0,100).map(change=><div key={change.roomId+':'+change.settingId} className="border-b pb-1"><strong>{change.roomName} · {change.label}</strong><div>{change.before.toLocaleString('vi-VN')} → {change.after.toLocaleString('vi-VN')} {change.unit}</div></div>)}
              {!preview.changes.length&&<span>Không có công thức liên kết hợp lệ cần đổi.</span>}
              {preview.changes.length>100&&<span>Và {preview.changes.length-100} mục khác.</span>}
            </div>
          </details>}
          {notice && <div className={isFullscreen ? 'text-amber-200' : 'text-amber-700'}>{notice}</div>}
          <div className="flex gap-2">
            <button type="button" disabled={!draft || !canSave || saving || (!!onReviewSave&&!review?.plan)} onClick={save} className="bg-emerald-700 text-white disabled:opacity-50 rounded-lg px-2 py-1.5 font-bold">Xác nhận lưu tỷ lệ</button>
            <button type="button" onClick={()=>{setAcceptedIds([]);setPoints([])}} className={`rounded-lg px-2 py-1.5 ${isFullscreen ? 'bg-slate-700 text-slate-100' : 'bg-slate-100 text-slate-700'}`}>Chọn lại</button>
          </div>
          </>}
        </div>}
      </div>
    </div>}
    {active && imageContainer && createPortal(
      <svg data-hnl-floor-metric-calibration-canvas="true" className="absolute inset-0 w-full h-full z-[78] cursor-crosshair"
        style={{touchAction:'none',pointerEvents:'auto'}} viewBox="0 0 100 100" preserveAspectRatio="none"
        onPointerDown={clickPoint} onPointerMove={event=>event.stopPropagation()} onPointerUp={event=>event.stopPropagation()} onPointerCancel={event=>event.stopPropagation()} onTouchStart={event=>event.stopPropagation()} onTouchMove={event=>event.stopPropagation()} onTouchEnd={event=>event.stopPropagation()} onClick={(event)=>{event.stopPropagation();event.preventDefault();}}
        onContextMenu={(event)=>{event.stopPropagation();event.preventDefault();}}>
        {/* A transparent full-canvas hit target is required for empty SVG space on touch/desktop. */}
        <rect x={0} y={0} width={100} height={100} fill="transparent" pointerEvents="all" />
        {points.length===2 && <line x1={points[0].x} y1={points[0].y} x2={points[1].x} y2={points[1].y}
          stroke="#f59e0b" strokeWidth={0.4 * pointDisplayScale} pointerEvents="none" />}
        <g data-hnl-metric-small-points="true" pointerEvents="none">
          {points.map((p,i)=><circle key={i} cx={p.x} cy={p.y}
            r={0.45 * pointDisplayScale} stroke="#0f172a" strokeWidth={0.16 * pointDisplayScale} fill="#f59e0b" />)}
        </g>
      </svg>,imageContainer)}
  </>;
};
