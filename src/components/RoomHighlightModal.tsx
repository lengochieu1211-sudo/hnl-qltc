import '../styles/childCatalogCompact.css';
import { doc, getDocFromServer } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { getProjectChildDisplayUid, observeProjectChildDisplay, readProjectChildCatalog, writeProjectChildCatalogQuickBatch } from '../lib/projectChildCatalogStore';
import { createProjectChildIdentityResolver } from '../utils/projectChildDisplay';
import { getCurrentProjectChildInventory } from '../utils/projectChildCatalogInventory';
import { linkStageToCatalog, type ProjectChildCatalogItem } from '../utils/projectChildCatalog';
import { isNewRoomPreset, roomPresetChoices, planRoomPresetCatalogRegistration, persistCatalogAfterRoomAcknowledgement, resolveStoredPresetCatalogLink } from '../utils/roomPresetCatalog';
import { resolveEffectiveChildUnit } from '../utils/unitUtils';
import { orderRoomCategories, orderRoomChildren, roomCategoryOrderKeys } from '../utils/roomCategoryOrder';
import { roomFormulaCategoryKey } from '../utils/roomQuantityAutoUpdate';
import { RoomQuantityCalculator } from './RoomQuantityCalculator';
import { basicFormulaIdentity, readBasicFormula, writeBasicFormula } from '../utils/basicRoomFormulaPersistence';
import { planRoomFormulaCategorySwap } from '../utils/roomFormulaTransfer';
import type { RoomQuantityFormulaSetting } from '../types';
import { hasLinkedQuantityVariables } from '../utils/roomQuantityFormula';
import { evaluateRoomQuantityFormula, isBasicChildQuantityLocked } from '../utils/roomQuantityFormula';
import { basicFormulaNames, normalizeBasicFormula, evaluateBasicMeasuredFormula, type BasicRoomMetricSource, type BasicMetricResult } from '../utils/basicRoomMetric';
import React, { useState, useEffect } from 'react';
import { 
  X, 
  CheckCircle2, 
  AlertCircle, 
  User, 
  Trash2, 
  Building2, 
  Clock,
  Sparkles,
  Plus,
  ListChecks,
  PlusCircle,
  FileText,
  PackageCheck,
  Boxes,
  ArrowUpRight,
  ArrowUp,
  ArrowDown,
  Calculator,
  Sliders,
  ChevronDown,
  Edit2,
  Check,
  Pencil
} from 'lucide-react';
import { RoomProgressItem, RoomSubItem, AcceptanceStatus, RoomInspectionResult, Point2D, TeamInfo, ChecklistItem, MaterialNorm, InventoryItem, WorkVolume } from '../types';
import { ROOM_COLOR_PALETTE } from '../utils/colorPalette';
import { confirmAsync } from '../utils/confirmAsync';
import { formatDecimal, formatAdaptiveDecimal, evaluateMathExpression, useFormatSettings } from '../utils/numberUtils';
import { MathNumberInput } from './MathNumberInput';
import { createEntityId, createDeterministicId } from '../utils/idUtils';
import { normalizeUnit, areSameUnit } from '../utils/unitUtils';
import { buildMaterialAliasMap, getMaterialIdentityKey, resolveNormMaterialId, normalizeMaterialNameKey } from '../utils/inventoryUtils';
import { computeMaterialNeeds,resolveMaterialAutoIssueOwner } from '../utils/materialNeedEngine';
import { resolveWorkVolumeRef, validateInventoryOutProvenance } from '../utils/linkageIntegrity';
import { MoveOrderControls } from './MoveOrderControls';
import { ContactMenu } from './ContactMenu';

interface RoomHighlightModalProps {
  isOpen: boolean;
  catalogProjectId?: string;
  childSuggestionRooms?: RoomProgressItem[];
  onClose: () => void;
  contextReturnLabel?: string;
  roomItem: RoomProgressItem | null; // Null means creating a new room highlight
  initialPos?: { x: number; y: number };
  initialRect?: { x: number; y: number; width: number; height: number };
  initialPoints?: Point2D[];
  floorId: string;
  floorName: string;
  checklistItems?: ChecklistItem[];
  teams?: TeamInfo[];
  materialNorms?: MaterialNorm[];
  inventory?: InventoryItem[];
  workVolumes?: WorkVolume[];
  existingRoomNames?: string[];
  defaultInspectorName?: string;
  onAddInventory?: (item: Omit<InventoryItem, 'id'> & { id?: string }) => void | Promise<void>;
  onSaveRoom: (room: Omit<RoomProgressItem, 'id' | 'updatedAt'> & { id?: string }) => void | Promise<void>;
  onDeleteRoom?: (id: string) => void;
  onStartRedraw2Point?: (room: RoomProgressItem, tool: 'freehand' | 'polygon' | '2point') => void;
  onMeasureBasicRoom?: (room: RoomProgressItem, source:BasicRoomMetricSource)=>BasicMetricResult;
  structureReadOnly?: boolean;
  focusOrphanRepair?: boolean;
}

const WORK_CATEGORY_PRESETS: { [cat: string]: string[] } = {
  'Trần Thạch Cao Khung Chìm Tấm Tiêu Chuẩn': ['Thi công khung', 'Thi công tấm'],
  'Trần Thạch Cao Khung Chìm Tấm Chống Ẩm': ['Thi công khung', 'Thi công tấm'],
  'Trần Thạch Cao Khung Nổi Tấm Tiêu Chuẩn': ['Thi công khung', 'Thi công tấm'],
  'Trần Thạch Cao Khung Nổi Tấm Chống Ẩm': ['Thi công khung', 'Thi công tấm'],
  'Vách Thạch Cao Hai Mặt Tấm Tiêu Chuẩn': ['Thi công khung', 'Thi công tấm mặt 1', 'Thi công tấm mặt 2'],
  'Vách Thạch Cao Hai Mặt Tấm Chống Ẩm': ['Thi công khung', 'Thi công tấm mặt 1', 'Thi công tấm mặt 2'],
  'Vách Thạch Cao Một Mặt': ['Thi công khung', 'Thi công tấm mặt 1'],
  'Sơn Bả Hoàn Thiện Trần / Vách': ['Sơn lót', 'Bả matit lớp 1', 'Bả matit lớp 2', 'Sơn phủ hoàn thiện'],
};

// Common checklist criteria presets to import into room checklist
const DEFAULT_CHECKLIST_CRITERIA = [
  'Kiểm tra độ phẳng mặt phẳng trần/vách',
  'Khoảng cách ty treo & khung xương chính/phụ',
  'Cố định ty treo, ty ren & tắc kê trần',
  'Xử lý mối nối bột trét & dán băng keo lưới',
  'Khoảng cách bắn vít tấm thạch cao (15-20cm)',
  'Kiểm tra độ thẳng & vuông góc chân vách thạch cao',
  'Nghiệm thu trám trét lỗ ti vữa & viền chân tường',
  'Kiểm tra nghiệm thu hoàn thiện bề mặt sơn bả',
];

const getSubItemsForCategory = (catName: string): string[] => {
  // Find if there's any preset key that is a substring or match
  const matchedKey = Object.keys(WORK_CATEGORY_PRESETS).find(
    key => catName.toLowerCase().includes(key.toLowerCase()) || key.toLowerCase().includes(catName.toLowerCase())
  );
  if (matchedKey) {
    return WORK_CATEGORY_PRESETS[matchedKey];
  }
  // Guess based on content
  const lower = catName.toLowerCase();
  if (lower.includes('sơn') || lower.includes('bả') || lower.includes('hoàn thiện')) {
    return ['Sơn lót', 'Bả matit lớp 1', 'Bả matit lớp 2', 'Sơn phủ hoàn thiện'];
  }
  if (lower.includes('vách') && (lower.includes('hai mặt') || lower.includes('2 mặt'))) {
    return ['Thi công khung', 'Thi công tấm mặt 1', 'Thi công tấm mặt 2'];
  }
  if (lower.includes('vách') && (lower.includes('một mặt') || lower.includes('1 mặt'))) {
    return ['Thi công khung', 'Thi công tấm mặt 1'];
  }
  // Default fallback
  return ['Thi công khung', 'Thi công tấm'];
};

export const RoomHighlightModal: React.FC<RoomHighlightModalProps> = ({
  isOpen,
  onClose,
  roomItem,
  initialPos,
  initialRect,
  initialPoints,
  floorId,
  floorName,
  checklistItems = [],
  teams = [],
  materialNorms = [],
  inventory = [],
  workVolumes = [],
  catalogProjectId,
  childSuggestionRooms = [],
  existingRoomNames = [],
  defaultInspectorName,
  contextReturnLabel,
  onAddInventory,
  onSaveRoom,
  onDeleteRoom,
  onStartRedraw2Point,
  onMeasureBasicRoom,
  structureReadOnly = false,
  focusOrphanRepair = false,
}) => {
  const roomDraftDirtyRef = React.useRef(false);
  useEffect(() => { roomDraftDirtyRef.current = false; }, [isOpen, roomItem?.id, floorId]);
  const closeRoomWithDraftGuard = (label: string) => {
    if (roomDraftDirtyRef.current && !window.confirm(`${label}? Các thay đổi chưa nhấn Lưu sẽ không được lưu. Tiếp tục?`)) return;
    roomDraftDirtyRef.current = false;
    onClose();
  };

  const activeDefaultInspector = defaultInspectorName || '';

  const [roomName, setRoomName] = useState('');
  // Never seed a room with a hard-coded category. The project WorkVolume catalog is
  // the operational source of truth; deleted categories may remain in historical room
  // metadata but must not be silently resurrected into a new Căn / Phòng.
  const [workCategory, setWorkCategory] = useState('');
  const [presetSelection, setPresetSelection] = useState('');
  const [categoryOrder, setCategoryOrder] = useState<string[] | undefined>();
  const categoryOrderDirty = React.useRef(false);
  const [childItemOrder, setChildItemOrder] = useState<string[] | undefined>();
  const childItemOrderDirty = React.useRef(false);
  const [subItems, setSubItems] = useState<RoomSubItem[]>([]);
  const catalogUid = getProjectChildDisplayUid(catalogProjectId);
  const catalogScope = JSON.stringify([catalogProjectId,catalogUid,roomItem?.id,isOpen,floorId]);
  const scopeRef = React.useRef(catalogScope); scopeRef.current = catalogScope;
  const [catalogDisplay,setCatalogDisplay]=useState<{scope:string;rows:ProjectChildCatalogItem[];source:'server'|'offline'}>();
  useEffect(()=>{
    setCatalogDisplay(undefined);
    if(!isOpen||!catalogProjectId||!catalogUid)return;
    let active=true,unsubscribe:(()=>void)|undefined;
    try { unsubscribe=observeProjectChildDisplay(catalogProjectId,catalogUid,(rows,source)=>{
      if(active&&scopeRef.current===catalogScope)setCatalogDisplay({scope:catalogScope,rows,source});
    },()=>{if(active&&scopeRef.current===catalogScope)setCatalogDisplay(undefined);}); }
    catch { setCatalogDisplay(undefined); }
    return ()=>{active=false;unsubscribe?.();};
  },[catalogScope]);
  const scopedCatalog=catalogDisplay?.scope===catalogScope?catalogDisplay:undefined;
  const catalogRows=scopedCatalog?.rows??[];
  const canSelectCatalog=scopedCatalog?.source==='server'&&!!catalogUid&&!structureReadOnly;
  const exactParent=(cat:string,existingId?:string)=>{
    const matches=workVolumes.filter(v=>!v.deletedAt&&(existingId?(v.workCategoryId||v.id)===existingId||v.id===existingId:v.title.trim().toLocaleLowerCase('vi-VN')===cat.trim().toLocaleLowerCase('vi-VN')));
    const scoped=matches.filter(v=>v.floorId===floorId||v.floorIds?.includes(floorId));
    const ids=[...new Set((scoped.length?scoped:matches).map(v=>v.workCategoryId||v.id))];
    return ids.length===1?ids[0]:undefined;
  };
  const currentCatalogChoices=(cat:string,stage?:RoomSubItem)=>{
    const parent=exactParent(cat,stage?.workCategoryId);
    return parent?getCurrentProjectChildInventory(parent,catalogRows,childSuggestionRooms,workVolumes,[]).rows:[];
  };
  const [categoryVolumes, setCategoryVolumes] = useState<Record<string, number>>({});
  const [volumeStrings, setVolumeStrings] = useState<Record<string, string>>({});
  // This tranche uses an explicit draft calculation only; no persistent formula metadata or automatic remote writes.
  const [subQuantityDrafts, setSubQuantityDrafts] = useState<Record<string, string>>({});
  const [mainMetricDrafts,setMainMetricDrafts]=useState<Record<string,string>>({});
  const [reboundFormulas,setReboundFormulas]=useState<Record<string,RoomQuantityFormulaSetting>|null>(null);
  const [reboundUnits,setReboundUnits]=useState<Record<string,string>|null>(null);
  const savedCategoryUnits=reboundUnits ?? roomItem?.categoryVolumeUnits;

  useFormatSettings();
  const [renamingCategory, setRenamingCategory] = useState<string | null>(null);
  const [renamingValue, setRenamingValue] = useState<string>('');

  const handleRenameCategory = (oldName: string, newName: string) => {
    if (!newName || !newName.trim() || oldName === newName) {
      setRenamingCategory(null);
      return;
    }
    const trimmed = newName.trim();
    if(subItems.some(stage=>(stage.category||workCategory)===oldName&&stage.childCatalogId)&&exactParent(oldName)!==exactParent(trimmed)){alert('Hạng mục con đã liên kết danh mục. Không đổi sang hạng mục chính khác.');return;}
    // 1. Update subItems
    setSubItems(prev => prev.map(item => {
      const itemCat = item.category || workCategory || 'Chưa phân nhóm';
      if (itemCat === oldName) {
        return { ...item, category: trimmed };
      }
      return item;
    }));

    // 2. Update categoryVolumes
    setCategoryVolumes(prev => {
      const updated = { ...prev };
      if (oldName in updated) {
        updated[trimmed] = updated[oldName];
        delete updated[oldName];
      }
      return updated;
    });

    setVolumeStrings(prev => {
      const updated = { ...prev };
      if (oldName in updated) {
        updated[trimmed] = updated[oldName];
        delete updated[oldName];
      }
      return updated;
    });

    // 3. Update workCategory if matches
    if (workCategory === oldName) {
      setWorkCategory(trimmed);
    }

    setRenamingCategory(null);
  };

  const [x, setX] = useState<number>(20);
  const [y, setY] = useState<number>(20);
  const [width, setWidth] = useState<number>(30);
  const [height, setHeight] = useState<number>(30);
  const [points, setPoints] = useState<Point2D[] | undefined>(undefined);

  const [inspectionStatus, setInspectionStatus] = useState<RoomInspectionResult>('Chưa nghiệm thu');
  const [inspectorName, setInspectorName] = useState(() => roomItem?.inspectorName || activeDefaultInspector);
  const [notes, setNotes] = useState('');
  const [assignedTeam, setAssignedTeam] = useState('');
  const [selectedColor, setSelectedColor] = useState<string>('');
  const [isPolyline, setIsPolyline] = useState<boolean>(false);
  const [workVolume, setWorkVolume] = useState<number | string>('');
  const [volumeUnit, setVolumeUnit] = useState<string>('m²');
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [deletingSubItemId, setDeletingSubItemId] = useState<string | null>(null);
  const [customUnitStageId,setCustomUnitStageId]=useState<string|null>(null);
  const [customUnitText,setCustomUnitText]=useState('');
  const [availableTeams, setAvailableTeams] = useState<TeamInfo[]>([]);
  const [showColorPicker, setShowColorPicker] = useState<boolean>(false);
  const [showDimensionSettings, setShowDimensionSettings] = useState<boolean>(false);
  const [showMaterialEstimates, setShowMaterialEstimates] = useState<boolean>(false);
  const [isAutoIssuing, setIsAutoIssuing] = useState<boolean>(false);
  const [selectedSubItemIds, setSelectedSubItemIds] = useState<string[]>([]);
  const [orphanRepairTargets, setOrphanRepairTargets] = useState<Record<string, string>>({});
  const [orphanDismissedKeys, setOrphanDismissedKeys] = useState<string[]>([]);
  const orphanRepairRef = React.useRef<HTMLDivElement | null>(null);
  const formRef = React.useRef<HTMLFormElement | null>(null);

  // Combined teams list from props or local storage
  const displayTeams = (teams && teams.length > 0) 
    ? teams 
    : (availableTeams && availableTeams.length > 0)
    ? availableTeams
    : [];

  useEffect(() => {
    setIsConfirmingDelete(false);
    setSubQuantityDrafts({});
    setMainMetricDrafts({});
    setReboundFormulas(null);
    setReboundUnits(null);
    setCustomUnitStageId(null); setCustomUnitText('');
    setSelectedSubItemIds([]);
    setOrphanRepairTargets({});
    setOrphanDismissedKeys([]);
    if (roomItem) {
      setRoomName(roomItem.roomName);
      const projectDefaultCategory = workVolumes.find((item) => item.title?.trim())?.title?.trim() || '';
      const cat = roomItem.workCategory || projectDefaultCategory;
      setWorkCategory(cat);
      // Preset actions should default to an ACTIVE catalog item, not a historical
      // category that may have been deleted long ago from Khối lượng.
      setPresetSelection(projectDefaultCategory || cat);
      setX(roomItem.x);
      setY(roomItem.y);
      setWidth(roomItem.width || 30);
      setHeight(roomItem.height || 30);
      setPoints(roomItem.points);
      
      // Load subItems or build from legacy fields
      if (Array.isArray(roomItem.subItems) && (roomItem.subItems.length > 0 || Array.isArray(roomItem.categoryOrder))) {
        // Explicit volume-only groups may have no children after removing a group.
        setSubItems(roomItem.subItems);
      } else {
        setSubItems([
          {
            id: 'sub-frame',
            name: 'Thi công khung',
            status: roomItem.frameStatus || 'Chưa làm',
            inspectionStatus: roomItem.frameInspectionStatus || 'Chưa nghiệm thu',
            targetDate: roomItem.targetFrameDate || '',
          },
          {
            id: 'sub-board',
            name: 'Thi công Tấm',
            status: roomItem.boardStatus || 'Chưa làm',
            inspectionStatus: roomItem.boardInspectionStatus || 'Chưa nghiệm thu',
            targetDate: roomItem.targetBoardDate || '',
          },
        ]);
      }

      setInspectionStatus(roomItem.inspectionStatus);
      setInspectorName(roomItem.inspectorName || activeDefaultInspector);
      setNotes(roomItem.notes || '');
      setAssignedTeam(roomItem.assignedTeam || '');
      setSelectedColor(roomItem.color || '');
      setIsPolyline(!!roomItem.isPolyline);
      setWorkVolume(roomItem.workVolume !== undefined && roomItem.workVolume !== null ? roomItem.workVolume : '');
      setVolumeUnit(roomItem.volumeUnit || 'm²');

      // Load categoryVolumes
      if (roomItem.categoryVolumes) {
        setCategoryVolumes(roomItem.categoryVolumes);
        const initialStrings: Record<string, string> = {};
        Object.entries(roomItem.categoryVolumes).forEach(([key, val]) => {
          initialStrings[key] = val !== undefined && val !== null ? formatDecimal(val as any) : '';
        });
        setVolumeStrings(initialStrings);
      } else {
        const initialMap: Record<string, number> = {};
        const projectDefaultCategory = workVolumes.find((item) => item.title?.trim())?.title?.trim() || '';
        const cat = roomItem.workCategory || projectDefaultCategory;
        if (cat && roomItem.workVolume !== undefined && roomItem.workVolume !== null) {
          initialMap[cat] = Number(roomItem.workVolume);
        }
        setCategoryVolumes(initialMap);
        const initialStrings: Record<string, string> = {};
        if (cat && roomItem.workVolume !== undefined && roomItem.workVolume !== null) {
          initialStrings[cat] = formatDecimal(roomItem.workVolume);
        }
        setVolumeStrings(initialStrings);
      }
    } else {
      setVolumeStrings({});
      setCategoryVolumes({});
      setRoomName('Căn ' + Math.floor(100 + Math.random() * 800));
      const defaultCat = workVolumes.find((item) => item.title?.trim())?.title?.trim() || '';
      setWorkCategory(defaultCat);
      setPresetSelection(defaultCat);
      
      const names = defaultCat ? getSubItemsForCategory(defaultCat) : [];

      setSubItems(
        names.map((name, idx) => {
          const displaySubName = name.toLowerCase().startsWith('thi công') || name.toLowerCase().startsWith('sơn') || name.toLowerCase().startsWith('bả') ? name : `Thi công ${name}`;
          return {
            id: createEntityId(`sub-init-${idx}`),
            name: displaySubName,
            category: defaultCat,
            status: 'Chưa làm',
            inspectionStatus: 'Chưa nghiệm thu',
            targetDate: '',
          };
        })
      );
      setCategoryVolumes(defaultCat ? { [defaultCat]: 0 } : {});

      setPoints(initialPoints);
      if (initialRect) {
        setX(Math.min(90, Math.max(0, initialRect.x)));
        setY(Math.min(90, Math.max(0, initialRect.y)));
        setWidth(Math.min(100 - initialRect.x, Math.max(3, initialRect.width)));
        setHeight(Math.min(100 - initialRect.y, Math.max(3, initialRect.height)));
      } else if (initialPos) {
        setX(Math.min(70, Math.max(5, initialPos.x)));
        setY(Math.min(70, Math.max(5, initialPos.y)));
        setWidth(30);
        setHeight(30);
      } else {
        setX(20);
        setY(20);
        setWidth(30);
        setHeight(30);
      }
      setInspectionStatus('Chưa nghiệm thu');
      setInspectorName(activeDefaultInspector);
      setNotes('');
      setAssignedTeam('');
      setWorkVolume('');
      setVolumeUnit('m²');
    }
    categoryOrderDirty.current = false;
    childItemOrderDirty.current = false;
    setCategoryOrder(roomItem?.categoryOrder);
    setChildItemOrder(roomItem?.childItemOrder);
  }, [roomItem, initialPos, initialRect, initialPoints, isOpen]);

  // Append only. Existing IDs, quantities and completed stages are never replaced.
  const handleApplyPreset = async (catName:string) => {
    if(structureReadOnly || roomItem?.positionLocked || roomItem?.inspectionStatus==='Đạt nghiệm thu')return;
    const cat=catName.trim();
    if(!cat)return;
    const norm=(s:string)=>s.trim().toLocaleLowerCase('vi-VN');
    const matches=workVolumes.filter(v=>!v.deletedAt && norm(v.title||'')===norm(cat));
    const scoped=matches.filter(v=>v.floorId===floorId||v.floorIds?.includes(floorId));
    const rows=scoped.length?scoped:matches;
    const ids=[...new Set(rows.map(v=>v.workCategoryId||v.id))], units=[...new Set(rows.map(v=>normalizeUnit(v.unit||'')).filter(Boolean))];
    if(ids.length!==1||units.length!==1){alert('Chưa xác định duy nhất hạng mục và ĐVT. Kiểm tra tab Khối lượng trước.');return;}
    const names=getSubItemsForCategory(cat).map(name=>name.toLowerCase().startsWith('thi công')||name.toLowerCase().startsWith('sơn')||name.toLowerCase().startsWith('bả')?name:'Thi công '+name);
    const aliases=new Set([cat,ids[0],...rows.flatMap(v=>[v.id,v.title])]);
    const keys=Object.keys(categoryVolumes).filter(k=>aliases.has(k));
    if(keys.length>1){alert('Hạng mục có nhiều khóa khối lượng. Đối chiếu trước khi nạp.');return;}
    let choices=names.map(name=>({name,unit:units[0],childCatalogId:undefined as string|undefined}));
    if(catalogProjectId) {
      if(!canSelectCatalog){alert('Cần đồng bộ danh mục hạng mục con trước khi thêm.');return;}
      try{
        const live=await readProjectChildCatalog(catalogProjectId,catalogUid,ids[0]);
        if(scopeRef.current!==catalogScope)return;
        choices=roomPresetChoices(getCurrentProjectChildInventory(ids[0],live,childSuggestionRooms,workVolumes,[]).rows,names,units[0]);
      }catch(error){alert(error instanceof Error?error.message:String(error));return;}
    }
    const additions=choices.filter(choice=>!subItems.some(s=>(s.workCategoryId===ids[0]||norm(s.category||workCategory)===norm(cat))&&(choice.childCatalogId?s.childCatalogId===choice.childCatalogId||norm(s.name)===norm(choice.name):norm(s.name)===norm(choice.name))));
    if(!additions.length){alert('Các hạng mục mẫu đã có trong phòng. Dùng Thêm hạng mục con nếu cần công đoạn riêng.');return;}
    roomDraftDirtyRef.current=true;
    setSubItems(prev=>[...prev,...additions.map((choice,idx):RoomSubItem=>({id:createEntityId('sub-preset-'+idx),name:choice.name,category:cat,workCategoryId:ids[0],status:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',targetDate:'',volumeUnit:choice.unit,assignedTeam:assignedTeam||'',...(choice.childCatalogId?{childCatalogId:choice.childCatalogId}:{})}))]);
    if(!workCategory){setWorkCategory(cat);setVolumeUnit(units[0]);setWorkVolume(0);}
    if(!keys.length){setCategoryVolumes(prev=>({...prev,[cat]:0}));setVolumeStrings(prev=>({...prev,[cat]:'0'}));}
  };

  useEffect(()=>{
    if(!isOpen||roomItem||structureReadOnly||roomDraftDirtyRef.current||!workCategory||!canSelectCatalog)return;
    const parent=exactParent(workCategory);
    if(!parent||!subItems.length||subItems.some(s=>!/^sub-init-/.test(s.id)||s.childCatalogId))return;
    const rows=getCurrentProjectChildInventory(parent,catalogRows,childSuggestionRooms,workVolumes,[]).rows;
    if(!rows.length||rows.some(row=>row.issue)||!rows.some(row=>row.catalog))return;
    const parentUnit=getCategoryDisplayUnit(workCategory).unit;
    const choices=roomPresetChoices(rows,[],parentUnit);
    setSubItems(prev=>prev.every(s=>/^sub-init-/.test(s.id)&&!s.childCatalogId)?choices.map((choice,i)=>({...prev[0],id:createEntityId('sub-init-catalog-'+i),category:workCategory,workCategoryId:parent,name:choice.name,volumeUnit:choice.unit,childCatalogId:choice.childCatalogId})):prev);
  },[isOpen,roomItem,workCategory,canSelectCatalog,catalogRows]);
  const projectWorkCategoryTitles = React.useMemo(() => {
    const seen = new Set<string>();
    const titles: string[] = [];
    workVolumes.forEach((item) => {
      const title = String(item.title || '').trim();
      const key = title.toLocaleLowerCase('vi-VN');
      if (!title || seen.has(key)) return;
      seen.add(key);
      titles.push(title);
    });
    return titles;
  }, [workVolumes]);

  // Active WorkVolume rows are authoritative for presets. Historical/deleted category
  // names may still live inside old room records for audit/history, but must not be
  // offered as a normal preset and accidentally become active again.
  const presetWorkCategories = React.useMemo(() => {
    // Do not synthesize an operational category from generic presets/material norms.
    // A category must first exist in Khối lượng (WorkVolume); otherwise a deleted
    // category could be recreated just by opening this modal.
    return projectWorkCategoryTitles;
  }, [projectWorkCategoryTitles]);

  React.useEffect(() => {
    if (!isOpen || roomItem || presetSelection || presetWorkCategories.length === 0) return;
    const defaultCat = presetWorkCategories[0];
    setPresetSelection(defaultCat);
    if (!workCategory) {
      setWorkCategory(defaultCat);
      const names = getSubItemsForCategory(defaultCat);
      setSubItems(names.map((name, idx) => ({
        id: createEntityId(`sub-init-late-${idx}`),
        name: name.toLowerCase().startsWith('thi công') || name.toLowerCase().startsWith('sơn') || name.toLowerCase().startsWith('bả') ? name : `Thi công ${name}`,
        category: defaultCat,
        status: 'Chưa làm',
        inspectionStatus: 'Chưa nghiệm thu',
        targetDate: '',
      })));
      setCategoryVolumes({ [defaultCat]: 0 });
    }
  }, [isOpen, roomItem, presetSelection, presetWorkCategories, workCategory]);

  const activeWorkCategoryIdSet = React.useMemo(() => new Set(
    workVolumes.flatMap((item) => [item.id, item.workCategoryId].filter(Boolean) as string[])
  ), [workVolumes]);
  const activeWorkCategoryNameMap = React.useMemo(() => new Map(
    projectWorkCategoryTitles.map((title) => [title.trim().toLocaleLowerCase('vi-VN'), title] as const)
  ), [projectWorkCategoryTitles]);

  // Normal dropdowns expose only ACTIVE WorkVolume categories. Historical/deleted names
  // remain visible only in the dedicated orphan-repair warning and can never be selected again.
  const availableWorkCategories = React.useMemo(() => projectWorkCategoryTitles, [projectWorkCategoryTitles]);

  type OrphanCategoryRef = { key: string; source: 'room' | 'categoryVolumes' | 'subItem'; workCategoryId?: string; workCategoryName?: string; label: string };
  const orphanWorkCategoryRefs = React.useMemo<OrphanCategoryRef[]>(() => {
    const refs = new Map<string, OrphanCategoryRef>();
    const dismissed = new Set(orphanDismissedKeys);
    const add = (source: OrphanCategoryRef['source'], workCategoryId?: string, workCategoryName?: string) => {
      const id = String(workCategoryId || '').trim();
      const name = String(workCategoryName || '').trim();
      if (!id && !name) return;
      const known = id ? activeWorkCategoryIdSet.has(id) : activeWorkCategoryNameMap.has(name.toLocaleLowerCase('vi-VN'));
      if (known) return;
      const key = id ? `id:${id}` : `name:${name.toLocaleLowerCase('vi-VN')}`;
      if (dismissed.has(key) || refs.has(key)) return;
      refs.set(key, { key, source, workCategoryId: id || undefined, workCategoryName: name || undefined, label: name || id });
    };

    if ((Number(workVolume) || 0) > 0) {
      const roomId = roomItem && workCategory === String(roomItem.workCategory || '') ? roomItem.workCategoryId : undefined;
      add('room', roomId, workCategory);
    }
    Object.entries(categoryVolumes || {}).forEach(([raw, volume]) => {
      if ((Number(volume) || 0) <= 0) return;
      add('categoryVolumes', activeWorkCategoryIdSet.has(raw) ? raw : undefined, activeWorkCategoryIdSet.has(raw) ? '' : raw);
    });
    subItems.forEach((sub) => {
      if (sub.workCategoryId) add('subItem', sub.workCategoryId, sub.category);
      else if ((Number(sub.workVolume) || 0) > 0) add('subItem', undefined, sub.category);
    });
    return Array.from(refs.values());
  }, [activeWorkCategoryIdSet, activeWorkCategoryNameMap, categoryVolumes, orphanDismissedKeys, roomItem, subItems, workCategory, workVolume]);

  React.useEffect(() => {
    if (!isOpen || !focusOrphanRepair || orphanWorkCategoryRefs.length === 0) return;
    const timer = window.setTimeout(() => orphanRepairRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 120);
    return () => window.clearTimeout(timer);
  }, [focusOrphanRepair, isOpen, orphanWorkCategoryRefs.length]);

  const remapOrphanCategory = async (orphan: OrphanCategoryRef) => {
    if (structureReadOnly) return;
    if (Object.keys(reboundFormulas ?? roomItem?.quantityFormulaSettings ?? {}).length || Object.keys(mainMetricDrafts).length || Object.keys(subQuantityDrafts).length) {
      alert('Phòng có công thức. Hãy đối chiếu ID hạng mục trước khi gán lại liên kết mồ côi.'); return;
    }
    const target = String(orphanRepairTargets[orphan.key] || '').trim();
    if (!target || !activeWorkCategoryNameMap.has(target.toLocaleLowerCase('vi-VN'))) {
      alert('Hãy chọn một hạng mục đang còn trong danh mục Khối lượng.');
      return;
    }
    const targetVolume = workVolumes.find((item) => item.title.trim().toLocaleLowerCase('vi-VN') === target.toLocaleLowerCase('vi-VN'));
    const targetId = targetVolume?.workCategoryId || targetVolume?.id || undefined;
    const oldName = String(orphan.workCategoryName || '').trim();
    const oldId = String(orphan.workCategoryId || '').trim();
    const matches = (name?: string, id?: string) => Boolean(
      (oldId && id && oldId === String(id).trim()) ||
      (oldName && name && oldName.toLocaleLowerCase('vi-VN') === String(name).trim().toLocaleLowerCase('vi-VN'))
    );
    const affectedSubItems = subItems.filter((sub) => matches(sub.category, sub.workCategoryId)).length;
    const sourceVolume = oldName && categoryVolumes[oldName] !== undefined
      ? Number(categoryVolumes[oldName]) || 0
      : oldId && categoryVolumes[oldId] !== undefined
        ? Number(categoryVolumes[oldId]) || 0
        : (orphan.source === 'room' ? Number(workVolume) || 0 : 0);
    const confirmed = await confirmAsync(
      `Gán lại hạng mục mồ côi:\n\n“${orphan.label}” → “${target}”\n\nHạng mục con liên quan: ${affectedSubItems}\nKhối lượng chuyển: ${formatDecimal(sourceVolume)} ${volumeUnit || 'm²'}\n\nTiến độ, nghiệm thu và đội thi công được giữ nguyên. Không xóa lịch sử. Tiếp tục?`
    );
    if (!confirmed) return;

    setSubItems((prev) => prev.map((sub) => matches(sub.category, sub.workCategoryId)
      ? { ...sub, category: target, workCategoryId: targetId }
      : sub));
    setCategoryVolumes((prev) => {
      const next = { ...prev };
      let moved = 0;
      for (const rawKey of Object.keys(next)) {
        if ((oldId && rawKey === oldId) || (oldName && rawKey.toLocaleLowerCase('vi-VN') === oldName.toLocaleLowerCase('vi-VN'))) {
          moved += Number(next[rawKey]) || 0;
          delete next[rawKey];
        }
      }
      if (moved > 0 || orphan.source === 'categoryVolumes') next[target] = (Number(next[target]) || 0) + moved;
      return next;
    });
    setVolumeStrings((prev) => {
      const next = { ...prev };
      let moved = 0;
      for (const rawKey of Object.keys(next)) {
        if ((oldId && rawKey === oldId) || (oldName && rawKey.toLocaleLowerCase('vi-VN') === oldName.toLocaleLowerCase('vi-VN'))) {
          const parsed = evaluateMathExpression(String(next[rawKey] || ''));
          moved += parsed === null ? 0 : parsed;
          delete next[rawKey];
        }
      }
      if (moved > 0 || orphan.source === 'categoryVolumes') next[target] = formatDecimal((evaluateMathExpression(String(next[target] || '')) || 0) + moved);
      return next;
    });
    if (matches(workCategory, roomItem?.workCategoryId)) setWorkCategory(target);
    setPresetSelection(target);
    setOrphanDismissedKeys((prev) => [...new Set([...prev, orphan.key])]);
    if (focusOrphanRepair && roomItem?.id) {
      window.setTimeout(() => formRef.current?.requestSubmit(), 0);
    }
  };

  const materialAliasMap = React.useMemo(() => buildMaterialAliasMap(materialNorms), [materialNorms]);

  const canonicalMaterialKey = React.useCallback((materialId?: string, materialName?: string, unit?: string) => {
    const resolvedId = materialId ? (materialAliasMap.get(String(materialId)) || String(materialId)) : undefined;
    return getMaterialIdentityKey(resolvedId, materialName, unit);
  }, [materialAliasMap]);

  // Calculate stock balance map from inventory using one canonical material identity.
  const stockMap = React.useMemo(() => {
    const map: Record<string, number> = {};
    inventory.forEach((item) => {
      const key = canonicalMaterialKey(item.materialId, item.materialName, item.unit);
      map[key] = (map[key] || 0) + (item.type === 'in' ? 1 : -1) * (Number(item.quantity) || 0);

      // Legacy transactions without materialId can still match a norm by name + unit.
      if (!item.materialId) {
        const matchedNorm = materialNorms.find((norm) =>
          normalizeMaterialNameKey(norm.materialName) === normalizeMaterialNameKey(item.materialName) &&
          areSameUnit(norm.unit, item.unit)
        );
        if (matchedNorm) {
          const normKey = canonicalMaterialKey(resolveNormMaterialId(matchedNorm), matchedNorm.materialName, matchedNorm.unit);
          if (normKey !== key) {
            map[normKey] = (map[normKey] || 0) + (item.type === 'in' ? 1 : -1) * (Number(item.quantity) || 0);
          }
        }
      }
    });
    return map;
  }, [inventory, materialNorms, canonicalMaterialKey]);

  // Calculate active work categories from every supported room representation.
  // Legacy/imported rooms may have categoryVolumes without subItems, or may store
  // the WorkVolume ID as the categoryVolumes key. Resolve those IDs back to titles.
  const resolveCategoryOrderKey = React.useCallback(
    (title: string) => roomFormulaCategoryKey(title, workVolumes, floorId, title),
    [workVolumes, floorId],
  );
  const displayedSubItems = React.useMemo(() => orderRoomChildren(subItems, childItemOrder), [subItems, childItemOrder]);
  const itemsByCategory = React.useMemo(() => {
    const groups = new Map<string, RoomSubItem[]>();
    for (const item of displayedSubItems) {
      const title = (item.category || workCategory || 'Chưa phân nhóm').trim() || 'Chưa phân nhóm';
      const group = groups.get(title);
      if (group) group.push(item);
      else groups.set(title, [item]);
    }
    return groups;
  }, [displayedSubItems, workCategory]);
  const activeCategories = React.useMemo(() => {
    const list = new Set<string>(itemsByCategory.keys());
    Object.keys(categoryVolumes || {}).forEach((rawKey) => {
      // Resolve both legacy row IDs and stable work-category IDs; refuse
      // ambiguous aliases rather than rendering a phantom secondary group.
      const matches=workVolumes.filter(v=>!v.deletedAt&&(v.id===rawKey||v.workCategoryId===rawKey));
      const scoped=matches.filter(v=>v.floorId===floorId||v.floorIds?.includes(floorId));
      const labels=[...new Set((scoped.length?scoped:matches).map(v=>v.title.trim()).filter(Boolean))];
      const title=(labels.length===1?labels[0]:rawKey).trim();
      if (title) list.add(title);
    });
    if (workCategory?.trim()) list.add(workCategory.trim());
    return [...list];
  }, [workCategory, itemsByCategory, categoryVolumes, workVolumes, floorId]);
  const rankedCategories = React.useMemo(
    () => orderRoomCategories(activeCategories, categoryOrder, resolveCategoryOrderKey),
    [activeCategories, categoryOrder, resolveCategoryOrderKey],
  );
  const transferCategoryRank = (from: string, to: string) => {
    if (!categoryOrder || activeCategories.includes(to)) return;
    const oldKey = roomCategoryOrderKeys(activeCategories, resolveCategoryOrderKey)[activeCategories.indexOf(from)];
    const newKey = resolveCategoryOrderKey(to);
    const matches = (key: string) => key === oldKey || key === 'legacy:' + from;
    if (!categoryOrder.some(matches)) return;
    categoryOrderDirty.current = true;
    setCategoryOrder(categoryOrder.map(key => matches(key) ? newKey : key));
  };

  const getCategoryVolume = React.useCallback((cat: string) => {
    if (categoryVolumes[cat] !== undefined) return Number(categoryVolumes[cat]) || 0;
    const matched = workVolumes.find((v) => v.title.trim().toLocaleLowerCase('vi-VN') === cat.trim().toLocaleLowerCase('vi-VN'));
    if (matched && categoryVolumes[matched.id] !== undefined) return Number(categoryVolumes[matched.id]) || 0;
    if (workCategory.trim().toLocaleLowerCase('vi-VN') === cat.trim().toLocaleLowerCase('vi-VN')) return Number(workVolume || 0) || 0;
    return 0;
  }, [categoryVolumes, workVolumes, workCategory, workVolume]);

  const getCategorySourceUnit = (cat: string) => {
    const normalizedCat = cat.trim().toLocaleLowerCase('vi-VN');
    const matched = workVolumes.find((v) => v.id === cat || v.title.trim().toLocaleLowerCase('vi-VN') === normalizedCat);
    return normalizeUnit(matched?.unit || volumeUnit || 'm²') || 'm²';
  };

  // Display-only unit resolution: the catalog is authoritative for this label.
  // The room's historical quantity, categoryVolumeUnits and inventory stay unchanged.
  const getCategoryDisplayUnit = (category: string) => {
    const key = category.trim().toLocaleLowerCase('vi-VN');
    const isIdKey = workVolumes.some((item) => item.id === category || item.workCategoryId === category);
    // An existing room has a stable category ID, even if its catalog floor scope drifted.
    const roomCategoryId = roomItem?.workCategory?.trim().toLocaleLowerCase('vi-VN') === key
      ? roomItem?.workCategoryId : undefined;
    const catalogId = isIdKey ? category : roomCategoryId;
    const resolvedById = catalogId ? resolveWorkVolumeRef({
      workVolumes, workCategoryId: catalogId, floorId, floorName,
    }) : null;
    const resolvedByName = resolveWorkVolumeRef({
      workVolumes, workCategoryName: category, floorId, floorName,
    });
    // An old room ID may point to a renamed/other category. If the visible
    // category name has catalog matches but not the same ID title, use the
    // visible category rather than displaying an unrelated unit.
    const idMatchesVisibleCategory = (resolvedById?.matches || []).some((item) =>
      item.title.trim().toLocaleLowerCase('vi-VN') === key);
    const nameExists = Boolean(resolvedByName.matches?.length);
    const useLinkedId = Boolean(resolvedById && (!nameExists || idMatchesVisibleCategory));
    const resolved = useLinkedId ? resolvedById! : resolvedByName;
    // Strict floor resolution first, then DEV-compatible fallback when every exact
    // catalog match agrees on its unit. Never choose a random conflicting floor.
    const matchingUnits = Array.from(new Set((resolved.matches || [])
      .map((item) => normalizeUnit(item.unit))
      .filter(Boolean)));
    const catalogUnit = resolved.state === 'resolved'
      ? normalizeUnit(resolved.work?.unit) || (matchingUnits.length === 1 ? matchingUnits[0] : '')
      : (matchingUnits.length === 1 ? matchingUnits[0] : '');
    const savedUnit = normalizeUnit(
      savedCategoryUnits?.[category]
      || (roomItem?.workCategory?.trim().toLocaleLowerCase('vi-VN') === key ? roomItem.volumeUnit : '')
      || '',
    );
    const currentVolume = Number(categoryVolumes[category] ?? (roomItem?.workCategory?.trim().toLocaleLowerCase('vi-VN') === key ? workVolume : 0)) || 0;
    const mismatch = Boolean(catalogUnit && savedUnit && !areSameUnit(catalogUnit, savedUnit));
    const unit = catalogUnit || savedUnit || normalizeUnit(volumeUnit || 'm²') || 'm²';
    // Keep warnings compact: no alarming floor warning when the catalog has a
    // unique unit; only signal actual stored-unit conflicts with nonzero quantity.
    const warning = mismatch && currentVolume !== 0
      ? `Đơn vị đang lưu: ${savedUnit}; đơn vị hạng mục chính: ${catalogUnit}. Không tự quy đổi ${currentVolume}.`
      : !catalogUnit && matchingUnits.length > 1
        ? 'Trên các tầng có nhiều đơn vị khác nhau; không tự đoán đơn vị.'
        : '';
    return { unit, warning };
  };

  const isSubQuantityLocked = (item: RoomSubItem) => isBasicChildQuantityLocked(roomItem,item,structureReadOnly);
  const measureRoomDraft = (source:BasicRoomMetricSource):BasicMetricResult => {
    if(!roomItem?.id||!onMeasureBasicRoom||structureReadOnly||roomItem.positionLocked||roomItem.inspectionStatus==='Đạt nghiệm thu')return {valid:false,reason:'Cần lưu phòng và hiệu chuẩn mặt bằng trước.'};
    if(x!==roomItem.x||y!==roomItem.y||width!==roomItem.width||height!==roomItem.height||isPolyline!==!!roomItem.isPolyline||JSON.stringify(points||[])!==JSON.stringify(roomItem.points||[]))return {valid:false,reason:'Biên phòng đang chỉnh sửa. Lưu biên phòng rồi mở lại để đo.'};
    return onMeasureBasicRoom(roomItem,source);
  };
  const calculateMeasuredQuantityDraft = (cat: string, input: string, item?: RoomSubItem, validatingSave = false, parentOverride?: number) => {
    const fail = (reason: string) => ({ valid: false as const, reason });
    const raw=normalizeBasicFormula(input),names=basicFormulaNames(input);
    if(structureReadOnly||roomItem?.positionLocked||roomItem?.inspectionStatus==='Đạt nghiệm thu'||(item&&isSubQuantityLocked(validatingSave?{...item,inspectionStatus:'Chưa nghiệm thu'}:item)))return fail('Khối lượng đã khóa hoặc đã chốt.');
    if(!names.length)return evaluateRoomQuantityFormula(raw);
    if(names.some(name=>!['S','P','L','KL'].includes(name)))return fail('Chỉ hỗ trợ S, P, L, KL và phép tính số.');
    if(!item&&names.includes('KL'))return fail('KL chỉ dùng cho hạng mục con.');
    const norm = (value: string) => value.trim().toLocaleLowerCase('vi-VN');
    const matches = workVolumes.filter(v => !v.deletedAt && (v.id === cat || v.workCategoryId === cat || norm(v.title || '') === norm(cat)));
    const scoped = matches.filter(v => v.floorId === floorId || v.floorIds?.includes(floorId));
    const candidates = scoped.length ? scoped : matches;
    const ids = [...new Set(candidates.map(v => v.workCategoryId || v.id).filter(Boolean))];
    const units = [...new Set(candidates.map(v => normalizeUnit(v.unit || '')).filter(Boolean))];
    if (ids.length !== 1 || units.length !== 1 || (item?.workCategoryId && item.workCategoryId !== ids[0]) ||
       (!item && roomItem?.workCategoryId && norm(roomItem.workCategory||'')===norm(cat) && roomItem.workCategoryId!==ids[0]))
      return fail('Chưa xác định duy nhất hạng mục chính và đơn vị.');
    const aliases = new Set([cat, ids[0], ...candidates.flatMap(v => [v.id, v.title])]);
    const keys = Object.keys(categoryVolumes).filter(k => aliases.has(k));
    if (keys.length > 1 || (!item && keys.length===1 && keys[0]!==cat)) return fail('Khối lượng chính có khóa không thống nhất; cần đối chiếu trước.');
    const key = keys[0];
    const parent = parentOverride ?? (key ? categoryVolumes[key] : norm(workCategory) === norm(cat) && workVolume !== '' ? Number(workVolume) : undefined);
    const storedUnit = savedCategoryUnits?.[key || cat] || savedCategoryUnits?.[cat] ||
      (norm(roomItem?.workCategory || '') === norm(cat) ? roomItem?.volumeUnit : '');
    if (storedUnit && !areSameUnit(storedUnit,units[0]))return fail('ĐVT chính đang lưu không khớp danh mục.');
    if (names.includes('KL') && item?.volumeUnit && !areSameUnit(resolveEffectiveChildUnit(item.volumeUnit,units[0]),units[0]))return fail('ĐVT chính/con không khớp; chưa hỗ trợ tự quy đổi.');
    const unit=resolveEffectiveChildUnit(item?.volumeUnit,units[0]);
    return evaluateBasicMeasuredFormula(raw,unit,measureRoomDraft,item?parent:undefined);
  };
  const calculateSubQuantityDraft=(cat:string,item:RoomSubItem,input:string)=>calculateMeasuredQuantityDraft(cat,input,item);
  const storedFormula=(cat:string,item?:RoomSubItem)=>readBasicFormula(roomItem && reboundFormulas ? {...roomItem,quantityFormulaSettings:reboundFormulas} : roomItem,basicFormulaIdentity(cat,workVolumes,floorId,item),item?item.workVolume:categoryVolumes[cat]);
  const editChildQuantity=(cat:string,item:RoomSubItem,next:string)=>{
    if(isSubQuantityLocked(item))return;
    const calculated=calculateSubQuantityDraft(cat,item,next);
    if((subQuantityDrafts[item.id]??storedFormula(cat,item)?.expression)===next&&calculated.valid&&Object.is(calculated.value,item.workVolume))return;
    roomDraftDirtyRef.current=true;
    setSubQuantityDrafts(prev=>({...prev,[item.id]:next}));
    if(calculated.valid)handleUpdateSubItem(item.id,{workVolume:calculated.value});
  };
  const childUnitCatalogLocked=(item:RoomSubItem)=>Boolean(catalogProjectId||item.childCatalogId);
  const displayedChildUnit=(cat:string,item:RoomSubItem)=>{
    const main=getCategoryDisplayUnit(cat);
    const physical=resolveEffectiveChildUnit(item.volumeUnit,main.warning?undefined:main.unit);
    const identity=createProjectChildIdentityResolver(catalogRows)({...item,volumeUnit:physical},exactParent(cat,item.workCategoryId));
    return identity.unit||physical||'Chưa xác định';
  };
  const changeChildUnit=(cat:string,item:RoomSubItem,next:string)=>{
    if(isSubQuantityLocked(item)||childUnitCatalogLocked(item))return;
    const main=getCategoryDisplayUnit(cat);
    if(!next && main.warning){alert('ĐVT chính chưa rõ. Chọn ĐVT con cụ thể.');return;}
    const previous=normalizeUnit(item.volumeUnit||main.unit);
    const effective=normalizeUnit(next||main.unit);
    if(previous!==effective && !window.confirm('Đổi ĐVT không tự quy đổi KL đã lưu. Công thức đang nhập sẽ chuyển về số. Tiếp tục?'))return;
    roomDraftDirtyRef.current=true;
    if(previous!==effective)setSubQuantityDrafts(prev=>({...prev,[item.id]:item.workVolume===undefined?'':String(item.workVolume)}));
    handleUpdateSubItem(item.id,{volumeUnit:next});
    setCustomUnitStageId(null);setCustomUnitText('');
  };
  const mainMetricError=(cat:string,raw:string)=>{
    const result=calculateMeasuredQuantityDraft(cat,raw||'0');
    return result.valid===false?result.reason:!Object.is(result.value,categoryVolumes[cat])?'Nguồn đo thay đổi; nhập lại công thức để xác nhận.':'';
  };
  const editMainQuantity=(cat:string,raw:string)=>{
    if(structureReadOnly||roomItem?.positionLocked||roomItem?.inspectionStatus==='Đạt nghiệm thu')return;
    if((mainMetricDrafts[cat]??storedFormula(cat)?.expression)===raw&&!mainMetricError(cat,raw))return;
    roomDraftDirtyRef.current=true;
    setMainMetricDrafts(prev=>({...prev,[cat]:raw}));
    const result=calculateMeasuredQuantityDraft(cat,raw||'0');
    if(result.valid){
      setCategoryVolumes(prev=>({...prev,[cat]:result.value}));
      setVolumeStrings(prev=>({...prev,[cat]:String(result.value)}));
      if(workCategory.trim().toLocaleLowerCase('vi-VN')===cat.trim().toLocaleLowerCase('vi-VN'))setWorkVolume(result.value);
      const norm=(s:string)=>s.trim().toLocaleLowerCase('vi-VN');
      const recalculated=new Map<string,{raw:string;value:number}>();
      for(const stage of subItems){
        const stageCat=stage.category||workCategory||'';
        if(norm(stageCat)!==norm(cat)||isSubQuantityLocked(stage))continue;
        const saved=storedFormula(stageCat,stage),rawDraft=subQuantityDrafts[stage.id];
        const expression=rawDraft??(saved?.auto?saved.expression:undefined);
        if(!expression||!basicFormulaNames(expression).includes('KL'))continue;
        const child=calculateMeasuredQuantityDraft(stageCat,expression,stage,false,result.value);
        if(child.valid&&child.value!==stage.workVolume)recalculated.set(stage.id,{raw:expression,value:child.value});
      }
      if(recalculated.size){
        setSubQuantityDrafts(prev=>({...prev,...Object.fromEntries([...recalculated].map(([id,v])=>[id,v.raw]))}));
        setSubItems(prev=>prev.map(stage=>{const next=recalculated.get(stage.id);return next&&!isSubQuantityLocked(stage)?{...stage,workVolume:next.value}:stage;}));
      }
    }
  };

  const currentRoomAutoIssuedMap = React.useMemo(() => {
    const map: Record<string, { total: number; stableRecordQty: number }> = {};
    if (!roomItem?.id) return map;
    const legacyLocation = `${floorName} - ${roomItem.roomName}`.trim().toLowerCase();
    inventory.forEach((tx) => {
      if (tx.type !== 'out') return;
      const isCurrentAutoTx =
        (tx.sourceType === 'room-auto' && tx.sourceRoomId === roomItem.id) ||
        (!tx.sourceRoomId &&
          tx.location?.trim().toLowerCase() === legacyLocation &&
          tx.notes?.startsWith('Tự động xuất kho dự toán tổng hợp cho ['));
      if (!isCurrentAutoTx) return;

      let key = canonicalMaterialKey(tx.materialId, tx.materialName, tx.unit);
      if (!tx.materialId) {
        const matchedNorm = materialNorms.find((norm) =>
          normalizeMaterialNameKey(norm.materialName) === normalizeMaterialNameKey(tx.materialName) && areSameUnit(norm.unit, tx.unit)
        );
        if (matchedNorm) key = canonicalMaterialKey(resolveNormMaterialId(matchedNorm), matchedNorm.materialName, matchedNorm.unit);
      }
      if (!map[key]) map[key] = { total: 0, stableRecordQty: 0 };
      map[key].total += Number(tx.quantity) || 0;
      if (tx.sourceIssueKey && tx.id === createDeterministicId('AUTO-XK', tx.sourceIssueKey)) {
        map[key].stableRecordQty = Math.max(map[key].stableRecordQty, Number(tx.quantity) || 0);
      }
    });
    return map;
  }, [inventory, roomItem?.id, roomItem?.roomName, floorName, materialNorms, canonicalMaterialKey]);

  // Single source of truth: the same deterministic Material Need Engine is used by
  // Room, Warehouse floor/team summaries and AI tools. Preserve legacy UI aliases.
  const roomMaterialNeedResult = React.useMemo(() => {
    const draftRoom: RoomProgressItem = {
      ...(roomItem || {} as RoomProgressItem),
      id: roomItem?.id || '__draft_room__',
      floorId,
      floorName,
      roomName: roomName || 'Căn / Phòng mới',
      workCategory,
      workCategoryId: roomItem?.workCategoryId,
      categoryVolumes,
      subItems,
      workVolume: Number(workVolume) || 0,
      volumeUnit,
      assignedTeam,
      teamId: roomItem?.teamId,
      x: roomItem?.x || 0,
      y: roomItem?.y || 0,
      width: roomItem?.width || 1,
      height: roomItem?.height || 1,
      frameStatus: roomItem?.frameStatus || 'Chưa làm',
      boardStatus: roomItem?.boardStatus || 'Chưa làm',
      inspectionStatus: roomItem?.inspectionStatus || 'Chưa nghiệm thu',
      updatedAt: roomItem?.updatedAt || Date.now(),
    };
    return computeMaterialNeeds({
      childCatalogItems:scopedCatalog?.source==='server'?catalogRows:undefined,
      rooms: [draftRoom],
      materialNorms,
      inventory,
      workVolumes,
      teams,
      scope: { roomId: draftRoom.id },
    });
  }, [roomItem, floorId, floorName, roomName, workCategory, categoryVolumes, subItems, workVolume, volumeUnit, assignedTeam, materialNorms, inventory, workVolumes,teams,scopedCatalog]);

  const roomMaterialEstimates = React.useMemo(() => roomMaterialNeedResult.lines.map((line) => {
    const issued = currentRoomAutoIssuedMap[line.materialKey] || { total: line.rawAlreadyIssued, stableRecordQty: 0 };
    const rawAlreadyIssued = Math.max(line.rawAlreadyIssued, issued.total);
    const rawRemainingQty = Math.max(0, line.rawEstimatedQty - rawAlreadyIssued);
    const rawOverIssuedQty = Math.max(0, rawAlreadyIssued - line.rawEstimatedQty);
    return {
      ...line,
      id: line.sourceNormIds.length === 1 ? line.sourceNormIds[0] : undefined,
      estQty: line.estimatedQty,
      alreadyIssued: Math.round(rawAlreadyIssued * 100) / 100,
      rawAlreadyIssued,
      stableRecordQty: issued.stableRecordQty,
      remainingQty: Math.round(rawRemainingQty * 100) / 100,
      rawRemainingQty,
      overIssuedQty: Math.round(rawOverIssuedQty * 100) / 100,
      rawOverIssuedQty,
    };
  }), [roomMaterialNeedResult.lines, currentRoomAutoIssuedMap]);

  const handleAutoIssueForRoom = async () => {
    if (isAutoIssuing) return;
    if (!onAddInventory) {
      alert('Không có hàm tạo phiếu kho.');
      return;
    }
    if (!roomItem?.id) {
      alert('Vui lòng lưu Căn / Phòng trước, sau đó mở lại để xuất kho tự động. Điều này giúp hệ thống theo dõi chính xác vật tư đã xuất cho từng Căn / Phòng.');
      return;
    }

    const validCategories = activeCategories.filter((cat) => getCategoryVolume(cat) > 0);
    if (validCategories.length === 0) {
      alert('Vui lòng nhập khối lượng thi công (> 0) cho ít nhất một hạng mục trước khi xuất kho.');
      return;
    }
    if (roomMaterialEstimates.length === 0) {
      alert('Chưa tìm thấy định mức vật tư phù hợp với các hạng mục thi công này.');
      return;
    }
    if (roomMaterialNeedResult.failClosed) {
      const details = roomMaterialNeedResult.warnings.slice(0, 5).map((warning) => `• ${warning.message}`).join('\n');
      alert(`Không thể xuất kho tự động vì liên kết vật tư/hạng mục chưa duy nhất hoặc chưa đầy đủ. Hãy sửa dữ liệu trước:\n${details}`);
      return;
    }

    const needsIssue = roomMaterialEstimates.filter((item: any) => item.rawRemainingQty > 1e-9);
    if (needsIssue.length === 0) {
      const over = roomMaterialEstimates.filter((item: any) => item.rawOverIssuedQty > 1e-9);
      alert(over.length > 0
        ? `Căn / Phòng này đã xuất đủ vật tư theo định mức hiện tại. Có ${over.length} vật tư đang xuất vượt nhu cầu; vui lòng kiểm tra lịch sử kho.`
        : 'Căn / Phòng này đã xuất đủ vật tư theo định mức hiện tại. Không tạo thêm phiếu xuất trùng.');
      return;
    }

    const draftRoom: RoomProgressItem = {
      ...(roomItem as RoomProgressItem),
      floorId,
      floorName,
      roomName: roomName || roomItem.roomName,
      workCategory,
      workCategoryId: roomItem.workCategoryId,
      categoryVolumes,
      subItems,
      workVolume: Number(workVolume) || 0,
      volumeUnit,
      assignedTeam,
      teamId: roomItem.teamId,
    };

    // Preflight the ENTIRE auto-issue set before the first write. Each material must
    // come from exactly one Norm and one WorkCategory; team is recorded only if the
    // same provenance validator resolves it uniquely and consistently.
    const plannedIssues: Array<{ item: any; sourceNormId: string; sourceWorkCategoryId: string; sourceTeamId?: string }> = [];
    const preflightErrors: string[] = [];
    for (const item of needsIssue as any[]) {
      const normIds = Array.from(new Set((item.sourceNormIds || []).filter(Boolean))) as string[];
      const categoryIds = Array.from(new Set((item.normDetails || []).map((detail: any) => detail.workCategoryId).filter(Boolean))) as string[];
      if (normIds.length !== 1 || categoryIds.length !== 1) {
        preflightErrors.push(`${item.materialName}: nguồn định mức/hạng mục không duy nhất.`);
        continue;
      }
      if (Number(item.rawStockQty) + 1e-9 < Number(item.rawRemainingQty)) {
        preflightErrors.push(`${item.materialName}: cần ${formatDecimal(item.rawRemainingQty)} ${item.unit}, tồn ${formatDecimal(item.rawStockQty)} ${item.unit}.`);
        continue;
      }

      const probe: InventoryItem = {
        id: '__auto_issue_preflight__',
        type: 'out',
        materialId: item.materialId,
        materialName: item.materialName,
        unit: item.unit,
        quantity: Number(item.rawRemainingQty),
        location: `${floorName} - ${roomName || 'Căn / Phòng'}`,
        handler: assignedTeam || 'Đội thi công Căn / Phòng',
        date: new Date().toISOString().split('T')[0],
        sourceType: 'room-auto',
        sourceRoomId: roomItem.id,
        sourceFloorId: floorId,
        sourceNormId: normIds[0],
        sourceWorkCategoryId: categoryIds[0],
      };
      const provenance = validateInventoryOutProvenance({
        tx: probe,
        rooms: [draftRoom],
        workVolumes,
        materialNorms,
        teams,
      });
      if (provenance.state !== 'resolved' || provenance.workCategoryId !== categoryIds[0]) {
        preflightErrors.push(`${item.materialName}: ${provenance.reason || 'provenance OUT không hợp lệ'}.`);
        continue;
      }
      const norm=materialNorms.find(n=>n.id===normIds[0]);
      if(!norm){preflightErrors.push(`${item.materialName}: thiếu định mức nguồn.`);continue;}
      const owner=resolveMaterialAutoIssueOwner(draftRoom,norm,categoryIds[0],workVolumes,teams,scopedCatalog?.source==='server'?catalogRows:undefined);
      const savedOwner=resolveMaterialAutoIssueOwner(roomItem,norm,categoryIds[0],workVolumes,teams,scopedCatalog?.source==='server'?catalogRows:undefined);
      if(owner!==savedOwner){preflightErrors.push(`${item.materialName}: đội nhận đổi trong bản nháp. Lưu căn trước khi xuất.`);continue;}
      const hasAssignedTeam=Boolean(draftRoom.teamId||draftRoom.assignedTeam||(draftRoom.subItems||[]).some(s=>s.teamId||s.assignedTeam));
      if(!owner&&(hasAssignedTeam||Object.keys(norm.workCategoryChildCatalogIdsById||{}).length)){
        preflightErrors.push(`${item.materialName}: chưa xác định duy nhất đội nhận theo định mức. Xuất phiếu thủ công đúng đội.`);continue;
      }
      const deterministicId=createDeterministicId('AUTO-XK',`${roomItem.id}|${item.materialKey}`);
      const prior=inventory.find(tx=>tx.id===deterministicId);
      if(prior&&(prior.sourceTeamId!==owner||prior.sourceNormId!==normIds[0]||prior.sourceWorkCategoryId!==categoryIds[0])){
        preflightErrors.push(`${item.materialName}: nguồn phiếu tự động cũ khác nguồn hiện tại. Xuất bổ sung bằng phiếu riêng.`);continue;
      }
      plannedIssues.push({ item, sourceNormId: normIds[0], sourceWorkCategoryId: categoryIds[0], sourceTeamId: owner });
    }

    if (preflightErrors.length > 0 || plannedIssues.length !== needsIssue.length) {
      alert(`Không tạo phiếu xuất nào vì preflight chưa đạt:\n• ${preflightErrors.join('\n• ')}`);
      return;
    }

    setIsAutoIssuing(true);
    let issuedCount = 0;
    const catDetailsStr = validCategories.map(cat => `${cat} (${formatDecimal(getCategoryVolume(cat))} ${getCategorySourceUnit(cat)})`).join(', ');

    try {
      for (const planned of plannedIssues) {
        const item = planned.item;
        const sourceIssueKey = `${roomItem.id}|${item.materialKey}`;
        const deterministicId = createDeterministicId('AUTO-XK', sourceIssueKey);
        const cumulativeStableQty = Number(item.stableRecordQty || 0) + Number(item.rawRemainingQty || 0);
        await onAddInventory({
          id: deterministicId,
          type: 'out',
          materialId: item.materialId,
          materialName: item.materialName,
          unit: item.unit,
          quantity: cumulativeStableQty,
          location: `${floorName} - ${roomName || 'Căn / Phòng'}`,
          handler: teams.find(team=>team.id===planned.sourceTeamId)?.name || 'Đội thi công Căn / Phòng',
          date: new Date().toISOString().split('T')[0],
          notes: `Tự động xuất kho dự toán tổng hợp cho [${roomName || 'Căn / Phòng'}] gồm các hạng mục: ${catDetailsStr}`,
          sourceType: 'room-auto',
          sourceRoomId: roomItem.id,
          sourceFloorId: floorId,
          sourceNormId: planned.sourceNormId,
          sourceTeamId: planned.sourceTeamId,
          sourceWorkCategoryId: planned.sourceWorkCategoryId,
          sourceIssueKey,
        });
        issuedCount++;
      }
      alert(`Đã cập nhật ${issuedCount} phiếu xuất tự động theo phần vật tư còn thiếu cho [${roomName || 'Căn / Phòng'}].`);
    } finally {
      setIsAutoIssuing(false);
    }
  };

  // Handler to add custom sub item
  const handleAddSubItem = (catName?: string) => {
    if (structureReadOnly) return;
    setSubItems(prev => [
      ...prev,
      {
        id: createEntityId('sub-custom'),
        name: `Hạng mục ${prev.length + 1}`,
        status: 'Chưa làm',
        inspectionStatus: 'Chưa nghiệm thu',
        targetDate: '',
        category: catName,
      }
    ]);
  };

  const applyProgressPatch = (item: RoomSubItem, patch: Partial<RoomSubItem>): RoomSubItem => {
    const next = { ...item, ...patch };

    // Business invariant: an item can only be "Đạt nghiệm thu" after construction
    // is completed. Moving progress backwards automatically reopens inspection;
    // trying to pass an unfinished item is ignored instead of creating bad data.
    if (next.inspectionStatus === 'Đạt nghiệm thu' && next.status !== 'Đã hoàn thành') {
      if (patch.inspectionStatus === 'Đạt nghiệm thu') return item;
      next.inspectionStatus = 'Chưa nghiệm thu';
    }

    return next;
  };

  // Update sub item field
  const handleUpdateSubItem = (id: string, patch: Partial<RoomSubItem>) => {
    const effectivePatch = structureReadOnly
      ? Object.fromEntries(Object.entries(patch).filter(([key]) => ['status', 'inspectionStatus', 'targetDate', 'assignedTeam', 'teamId'].includes(key))) as Partial<RoomSubItem>
      : patch;
    if (Object.keys(effectivePatch).length === 0) return;
    roomDraftDirtyRef.current=true;
    setSubItems(prev => prev.map(item => {
      if(item.id!==id)return item;
      if((Object.prototype.hasOwnProperty.call(effectivePatch,'workVolume')||Object.prototype.hasOwnProperty.call(effectivePatch,'volumeUnit'))&&isSubQuantityLocked(item))return item;
      if(childUnitCatalogLocked(item)&&Object.prototype.hasOwnProperty.call(effectivePatch,'volumeUnit')&&effectivePatch.volumeUnit!==item.volumeUnit){
        const existing=roomItem?.subItems?.some(stage=>stage.id===item.id);
        // Only a new stage may receive the source unit from a known selection.
        if(existing)return item;
        const parent=exactParent(effectivePatch.category||item.category||workCategory,effectivePatch.workCategoryId||item.workCategoryId);
        const choice=currentCatalogChoices(effectivePatch.category||item.category||workCategory,item).find(row=>!row.issue&&(effectivePatch.childCatalogId?row.catalog?.id===effectivePatch.childCatalogId:row.name===effectivePatch.name)&&areSameUnit(row.unit,effectivePatch.volumeUnit));
        if(!canSelectCatalog||!parent||!choice)return item;
      }
      return applyProgressPatch(item,effectivePatch);
    }));
  };

  // Delete sub item
  const handleDeleteSubItem = async (id: string) => {
    if (structureReadOnly) return;
    if (subItems.length <= 1) {
      // Avoid using window.alert due to iframe restrictions
      return;
    }
    setSubItems(prev => prev.filter(item => item.id !== id));
  };

  // Xóa nhóm trong căn/phòng, không xóa danh mục Khối lượng của dự án.
  // Only an unstarted, unambiguous group may be removed. Commit via room Save
  // so the existing scoped history can restore the entire room record.
  const categoryDeleteBlockReason=(catName:string):string=>{
    if(structureReadOnly||roomItem?.positionLocked||roomItem?.inspectionStatus==='Đạt nghiệm thu')return 'Căn/phòng đang khóa hoặc đã nghiệm thu.';
    if(!rankedCategories.includes(catName)||rankedCategories.length<=1)return 'Cần giữ ít nhất một hạng mục chính. Thêm mục khác trước khi xóa.';
    const key=resolveCategoryOrderKey(catName);
    if(rankedCategories.some(cat=>cat!==catName&&resolveCategoryOrderKey(cat)===key))return 'Liên kết hạng mục chưa rõ. Đối chiếu trước khi xóa.';
    const group=itemsByCategory.get(catName)||[];
    const ids=new Set(group.map(s=>s.id));
    if(subItems.some(s=>ids.has(s.id)&&!group.includes(s)))return 'ID hạng mục con trùng. Đối chiếu trước khi xóa.';
    const historical=(roomItem?.subItems||[]).filter(s=>ids.has(s.id)||(s.category||roomItem?.workCategory||'').trim()===catName);
    if([...group,...historical].some(s=>s.status!=='Chưa làm'||(s.inspectionStatus&&s.inspectionStatus!=='Chưa nghiệm thu')))return 'Hạng mục đã có tiến độ/nghiệm thu. Không xóa lịch sử.';
    const matchKey=(raw:string)=>raw.trim()===catName||(key.startsWith('id:')&&resolveCategoryOrderKey(raw)===key);
    const values=[...new Set(Object.entries<number>(categoryVolumes).filter(([raw])=>matchKey(raw)).map(([,value])=>value))];
    if(values.length>1)return 'Nhiều khóa khối lượng của cùng hạng mục không khớp. Cần đối chiếu trước khi xóa.';
    if(workCategory.trim()===catName){
      const next=rankedCategories.find(cat=>cat!==catName), nextKey=next?resolveCategoryOrderKey(next):'';
      const nextValues=[...new Set(Object.entries<number>(categoryVolumes).filter(([raw])=>raw.trim()===next||(nextKey.startsWith('id:')&&resolveCategoryOrderKey(raw)===nextKey)).map(([,value])=>value))];
      if(nextValues.length>1)return 'Khối lượng hạng mục chính thay thế đang lệch. Cần đối chiếu trước khi xóa.';
    }
    // PROD has no advanced geometry editor. Never delete unsupported historic
    // advanced geometry silently if imported from another build.
    const raw=roomItem as unknown as Record<string,unknown>|null;
    if(['categoryHighlightRegions','categoryHighlightTotalVolumes','categoryHighlightTotalShapes','categoryHighlightShapes','categoryHighlightAutoMode'].some(field=>{
      const map=raw?.[field];return map!=null&&(typeof map!=='object'||Array.isArray(map)||Object.keys(map).some(matchKey));
    }))return 'Hạng mục có dữ liệu Highlight nâng cao. Đối chiếu trước khi xóa.';
    const parentId=key.startsWith('id:')?key.slice(3):undefined;
    if(roomItem?.id&&inventory.some(tx=>tx.type==='out'&&(
      (tx.sourceRoomId===roomItem.id&&(!tx.sourceWorkCategoryId||!parentId||tx.sourceWorkCategoryId===parentId))||
      (!tx.sourceRoomId&&tx.location?.trim().toLowerCase()===`${floorName} - ${roomItem.roomName}`.trim().toLowerCase()&&tx.notes?.startsWith('Tự động xuất kho dự toán tổng hợp cho ['))
    )))return 'Hạng mục có lịch sử xuất kho. Không xóa liên kết.';
    return '';
  };
  const getCategoryRemovalPlan=(catName:string)=>{
    const reason=categoryDeleteBlockReason(catName),group=itemsByCategory.get(catName)||[],key=resolveCategoryOrderKey(catName);
    const matchKey=(raw:string)=>raw.trim()===catName||(key.startsWith('id:')&&resolveCategoryOrderKey(raw)===key);
    const ids=new Set(group.map(s=>s.id));
    const remaining=rankedCategories.filter(cat=>cat!==catName);
    return {reason,group,key,matchKey,ids,remaining,scope:JSON.stringify([roomItem?.id,roomItem?.revision,floorId,isOpen,structureReadOnly]),
      quantity:Object.entries<number>(categoryVolumes).find(([raw])=>matchKey(raw))?.[1]??getCategoryVolume(catName),unit:getCategoryDisplayUnit(catName).unit,
      signature:JSON.stringify([roomItem?.id,roomItem?.updatedAt,workCategory,rankedCategories,group,categoryVolumes,volumeStrings,childItemOrder,mainMetricDrafts,subQuantityDrafts,reboundFormulas??roomItem?.quantityFormulaSettings,savedCategoryUnits])};
  };
  const categoryRemovalRef=React.useRef(getCategoryRemovalPlan);
  categoryRemovalRef.current=getCategoryRemovalPlan;
  const deletingCategoryRef=React.useRef(false);
  const handleDeleteCategory=async(catName:string)=>{
    if(deletingCategoryRef.current)return;
    const plan=getCategoryRemovalPlan(catName);
    if(plan.reason){window.alert(plan.reason);return;}
    deletingCategoryRef.current=true;
    try{
      const confirmed=await confirmAsync(`Xóa “${catName}” khỏi căn/phòng này cùng ${plan.group.length} hạng mục con, KL ${formatDecimal(plan.quantity)} ${plan.unit} và công thức của nhóm? Danh mục chung dự án không bị xóa. Chỉ áp dụng khi nhấn Lưu.`,{title:'Xóa hạng mục chính',confirmLabel:'Xóa',cancelLabel:'Hủy'});
      if(!confirmed)return;
      const current=categoryRemovalRef.current(catName);
      if(current.scope!==plan.scope||current.reason||current.signature!==plan.signature){window.alert('Dữ liệu căn/phòng đã thay đổi. Chưa xóa hạng mục.');return;}
      const removeKeys=<T,>(values:Record<string,T>):Record<string,T>=>Object.fromEntries(Object.entries(values).filter(([key])=>!current.matchKey(key)));
      const targetBinding=(binding:string)=>binding===current.key||current.matchKey(binding.replace(/^(id:|legacy:)/,''));
      const isTargetFormula=(id:string,setting:RoomQuantityFormulaSetting)=>current.ids.has(id.startsWith('sub:')?id.slice(4):'')||targetBinding(setting.categoryKey)||
        (id.startsWith('main:')&&targetBinding(id.slice(5)));
      roomDraftDirtyRef.current=true;categoryOrderDirty.current=true;childItemOrderDirty.current=true;
      setCategoryOrder(roomCategoryOrderKeys(current.remaining,resolveCategoryOrderKey));
      setChildItemOrder(prev=>orderRoomChildren(subItems,prev).filter(s=>!current.ids.has(s.id)).map(s=>s.id));
      setSubItems(prev=>prev.filter(s=>!current.ids.has(s.id)));
      setSelectedSubItemIds(prev=>prev.filter(id=>!current.ids.has(id)));
      setCategoryVolumes(removeKeys);setVolumeStrings(removeKeys);setMainMetricDrafts(removeKeys);
      setSubQuantityDrafts(prev=>Object.fromEntries(Object.entries(prev).filter(([id])=>!current.ids.has(id))));
      setReboundUnits(prev=>removeKeys(prev??roomItem?.categoryVolumeUnits??{}));
      setReboundFormulas(prev=>Object.fromEntries(Object.entries<RoomQuantityFormulaSetting>(prev??roomItem?.quantityFormulaSettings??{}).filter(([id,s])=>!isTargetFormula(id,s))));
      if(workCategory.trim()===catName){
        const next=current.remaining[0];
        const nextKey=resolveCategoryOrderKey(next);
        const aliases=Object.entries<number>(categoryVolumes).filter(([raw])=>raw.trim()===next||(nextKey.startsWith('id:')&&resolveCategoryOrderKey(raw)===nextKey));
        setWorkCategory(next);setWorkVolume(aliases[0]?.[1]??getCategoryVolume(next));setVolumeUnit(normalizeUnit(savedCategoryUnits?.[next]||getCategoryDisplayUnit(next).unit)||'m²');
      }
    }finally{deletingCategoryRef.current=false;}
  };

  // Move category up or down
  const handleMoveCategory = (catName: string, direction: 'up' | 'down') => {
    if (structureReadOnly) return;
    const currentCats = [...rankedCategories];
    const index = currentCats.indexOf(catName);
    if (index === -1) return;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= currentCats.length) return;
    
    [currentCats[index], currentCats[targetIndex]] = [currentCats[targetIndex], currentCats[index]];
    categoryOrderDirty.current = true;
    roomDraftDirtyRef.current = true;
    setCategoryOrder(roomCategoryOrderKeys(currentCats, resolveCategoryOrderKey));
  };

  const handleMoveSubItem = (itemId: string, direction: 'up' | 'down') => {
    if (structureReadOnly) return;
    const index = displayedSubItems.findIndex(item => item.id === itemId);
    if (index < 0 || displayedSubItems.filter(item => item.id === itemId).length !== 1) return;
    const category = displayedSubItems[index].category || workCategory || 'Chưa phân nhóm';
    const positions = displayedSubItems.flatMap((item, i) =>
      (item.category || workCategory || 'Chưa phân nhóm') === category ? [i] : []);
    const target = positions[positions.indexOf(index) + (direction === 'up' ? -1 : 1)];
    if (target === undefined) return;
    const ids = displayedSubItems.map(item => item.id);
    if (ids.filter(id => id === ids[target]).length !== 1) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    childItemOrderDirty.current = true;
    roomDraftDirtyRef.current = true;
    setChildItemOrder(ids);
  };

  const savingRoomRef = React.useRef(false);
  const handleSubmit = async (e: React.FormEvent) => {
    if (savingRoomRef.current) return;
    e.preventDefault();
    if (!roomName.trim()) {
      alert('Vui lòng nhập tên hoặc mã Căn / Phòng!');
      return;
    }

    const normalizedRoomName = roomName.trim().toLocaleLowerCase('vi-VN');
    if (existingRoomNames.some((name) => String(name || '').trim().toLocaleLowerCase('vi-VN') === normalizedRoomName)) {
      alert(`Tên Căn / Phòng “${roomName.trim()}” đã tồn tại trên mặt bằng này. Vui lòng dùng tên khác để tránh liên kết Defect/Checklist nhầm phòng.`);
      return;
    }

    const contradictorySubItems = subItems.filter(
      (item) => item.inspectionStatus === 'Đạt nghiệm thu' && item.status !== 'Đã hoàn thành'
    );
    if (contradictorySubItems.length > 0) {
      const names = contradictorySubItems.slice(0, 5).map((item) => `• ${item.name}: ${item.status} → ${item.inspectionStatus}`).join('\n');
      const suffix = contradictorySubItems.length > 5 ? `\n• ... và ${contradictorySubItems.length - 5} hạng mục khác` : '';
      alert(
        `⚠️ Không thể lưu vì có ${contradictorySubItems.length} hạng mục “Đạt nghiệm thu” nhưng thi công chưa hoàn thành.\n\n${names}${suffix}\n\nHãy chuyển Tiến độ sang “Đã hoàn thành” hoặc đưa Nghiệm thu về “Chưa nghiệm thu”.`
      );
      return;
    }

    // Never silently save a stale draft. Parent quantities may change while editing.
    if (!structureReadOnly) {
      for(const [cat,raw] of Object.entries<string>(mainMetricDrafts)){
        if(!activeCategories.includes(cat))continue;
        const error=mainMetricError(cat,raw);if(error){alert('Khối lượng chính '+cat+': '+error);return;}
      }
      for (const item of subItems) {
        const raw = subQuantityDrafts[item.id];
        if (raw === undefined) continue;
        if(raw===''&&item.workVolume===undefined)continue;
        const result = calculateMeasuredQuantityDraft(item.category || workCategory || '',raw,item,true);
        // A newly accepted draft may be validated and saved in the same operation; previously accepted values stay frozen.
        if (result.valid === false || result.value !== item.workVolume) {
          alert(`Khối lượng con “${item.name}” chưa hợp lệ hoặc đã thay đổi nguồn/khóa. Hãy sửa công thức trước khi lưu.`);
          return;
        }
      }
    }
    const invalidVolumeFormula = Object.entries(volumeStrings).find(([, raw]) => {
      const text = String(raw || '').trim();
      return Boolean(text) && evaluateMathExpression(text) === null;
    });
    if (invalidVolumeFormula) {
      alert(`Khối lượng của hạng mục “${invalidVolumeFormula[0]}” có công thức không hợp lệ. Ví dụ: 100*5 hoặc 1220/3.`);
      return;
    }

    // Determine overall inspection status across subItems
    let overall: RoomInspectionResult = 'Chưa nghiệm thu';
    const allPassed = subItems.length > 0 && subItems.every(s => s.inspectionStatus === 'Đạt nghiệm thu');
    const anyDefect = subItems.some(s => s.inspectionStatus === 'Chưa đạt (Cần sửa)');
    
    if (allPassed) {
      overall = 'Đạt nghiệm thu';
    } else if (anyDefect) {
      overall = 'Chưa đạt (Cần sửa)';
    }

    const firstSub = subItems[0] || { status: 'Chưa làm', inspectionStatus: 'Chưa nghiệm thu', targetDate: '' };
    const secondSub = subItems[1] || firstSub;

    const parsedVol = workVolume !== '' ? parseFloat(String(workVolume)) : undefined;

    const matchingTeam = displayTeams.find(t => t.name.trim().toLowerCase() === assignedTeam.trim().toLowerCase());
    const finalTeamId = matchingTeam?.id || undefined;

    const activeDefaultCategory = projectWorkCategoryTitles[0] || '';
    const effectiveWorkCategory = workCategory.trim() || activeDefaultCategory;
    const finalWorkCategoryId = exactParent(effectiveWorkCategory) || (roomItem?.workCategory===effectiveWorkCategory?roomItem.workCategoryId:undefined);

    if(catalogProjectId&&subItems.some(stage=>{
      const before=roomItem?.subItems?.find(old=>old.id===stage.id);
      return before&&before.volumeUnit!==stage.volumeUnit;
    })){alert('ĐVT hạng mục con chỉ sửa trong Khối lượng. Chưa lưu; mở lại căn để giữ ĐVT và công thức cũ.');return;}
    const finalSubItems = subItems.map(s => {
      const sCat = s.category || effectiveWorkCategory || '';
      const subWorkCategoryId = exactParent(sCat,s.workCategoryId) || s.workCategoryId || undefined;

      const sTeam = s.assignedTeam || '';
      const matchingSubTeam = displayTeams.find(t => t.name.trim().toLowerCase() === sTeam.trim().toLowerCase());
      const subTeamId = matchingSubTeam?.id || undefined;

      return {
        ...s,
        workCategoryId: subWorkCategoryId,
        teamId: subTeamId
      };
    });

    // Child units are independent. Do not silently relabel historic main quantities.
    const categoryVolumeUnits = {...(savedCategoryUnits||{})};
    for(const cat of activeCategories){
      if(categoryVolumeUnits[cat])continue;
      const previous=roomItem?.workCategory?.trim().toLocaleLowerCase('vi-VN')===cat.trim().toLocaleLowerCase('vi-VN')?roomItem.volumeUnit:'';
      categoryVolumeUnits[cat]=normalizeUnit(previous||getCategoryDisplayUnit(cat).unit)||'m²';
    }

    const quantityFormulaSettings: Record<string,RoomQuantityFormulaSetting>={...(reboundFormulas ?? roomItem?.quantityFormulaSettings ?? {})};
    if(!structureReadOnly){
      for(const cat of activeCategories){
        const raw=mainMetricDrafts[cat],value=categoryVolumes[cat];
        const identity=basicFormulaIdentity(cat,workVolumes,floorId);
        if(raw!==undefined&&/[A-Za-z+*/()\-×÷:]/.test(raw)&&!identity){alert('Chưa xác định ID hạng mục để lưu công thức: '+cat);return;}
        if(identity&&raw!==undefined&&typeof value==='number'){
          writeBasicFormula(quantityFormulaSettings,identity,raw,value);
        }
      }
      for(const stage of finalSubItems){
        const raw=subQuantityDrafts[stage.id],identity=basicFormulaIdentity(stage.category||effectiveWorkCategory,workVolumes,floorId,stage);
        if(raw!==undefined&&/[A-Za-z+*/()\-×÷:]/.test(raw)&&!identity){alert('Chưa xác định ID hạng mục để lưu công thức: '+stage.name);return;}
        if(raw!==undefined&&identity&&typeof stage.workVolume==='number')writeBasicFormula(quantityFormulaSettings,identity,raw,stage.workVolume);
      }
      // Removed stages or categories cannot inherit an old expression if an ID is reused.
      const liveIds=new Set([...activeCategories.map(cat=>basicFormulaIdentity(cat,workVolumes,floorId)?.id),...finalSubItems.map(s=>'sub:'+s.id)]);
      for(const [id,setting] of Object.entries(quantityFormulaSettings)){
        if(!liveIds.has(id)&&setting.auto&&!roomItem?.positionLocked&&roomItem?.inspectionStatus!=='Đạt nghiệm thu'&&!(id.startsWith('sub:')&&roomItem?.subItems?.some(s=>s.id===id.slice(4)&&s.inspectionStatus==='Đạt nghiệm thu')))quantityFormulaSettings[id]={...setting,auto:false,expression:String(setting.value)};
      }
    }
    const roomData: Omit<RoomProgressItem, 'updatedAt'> = {
      id: roomItem?.id,
      floorId,
      floorName,
      roomName: roomName.trim(),
      workCategory: effectiveWorkCategory,
      workCategoryId: finalWorkCategoryId,
      categoryVolumes,
      categoryVolumeUnits,
      ...(Object.keys(quantityFormulaSettings).length||roomItem?.quantityFormulaSettings?{quantityFormulaSettings}:{}),
      ...(categoryOrderDirty.current && categoryOrder ? {categoryOrder: roomCategoryOrderKeys(rankedCategories, resolveCategoryOrderKey)} : {}),
      ...(childItemOrderDirty.current && childItemOrder ? {childItemOrder: orderRoomChildren(finalSubItems, childItemOrder).map(item => item.id)} : {}),
      subItems: finalSubItems,
      workVolume: parsedVol !== undefined && !isNaN(parsedVol) ? parsedVol : undefined,
      volumeUnit: normalizeUnit(volumeUnit) || 'm²',
      x,
      y,
      width,
      height,
      points,
      frameStatus: firstSub.status,
      boardStatus: secondSub.status,
      frameInspectionStatus: firstSub.inspectionStatus || 'Chưa nghiệm thu',
      boardInspectionStatus: secondSub.inspectionStatus || 'Chưa nghiệm thu',
      inspectionStatus: overall,
      inspectorName: inspectorName.trim(),
      notes: notes.trim(),
      assignedTeam,
      teamId: finalTeamId,
      color: selectedColor || undefined,
      isPolyline,
      targetFrameDate: firstSub.targetDate || '',
      targetBoardDate: secondSub.targetDate || '',
    };

    savingRoomRef.current = true;
    let roomSaved=false;
    try {
    if (structureReadOnly && roomItem) {
      const {categoryOrder: _categoryOrder, childItemOrder: _childItemOrder, ...operationalRoom} = roomItem;
      await onSaveRoom({
        ...operationalRoom,
        frameStatus: roomData.frameStatus,
        boardStatus: roomData.boardStatus,
        frameInspectionStatus: roomData.frameInspectionStatus,
        boardInspectionStatus: roomData.boardInspectionStatus,
        inspectionStatus: roomData.inspectionStatus,
        inspectorName: roomData.inspectorName,
        notes: roomData.notes,
        assignedTeam: roomData.assignedTeam,
        teamId: roomData.teamId,
        targetFrameDate: roomData.targetFrameDate,
        targetBoardDate: roomData.targetBoardDate,
        subItems: (roomItem.subItems || []).map((original) => {
          const edited = roomData.subItems?.find((item) => item.id === original.id);
          if (!edited) return original;
          return {
            ...original,
            status: edited.status,
            inspectionStatus: edited.inspectionStatus,
            targetDate: edited.targetDate,
            assignedTeam: edited.assignedTeam,
            teamId: edited.teamId,
          };
        }),
      });
    } else {
      const additions:ProjectChildCatalogItem[]=[];
      const replacements=new Map<string,RoomSubItem>();
      if(catalogProjectId){
        // A later deliberate room Save can reconcile the first persisted preset
        // after its registration was acknowledged. Never replay the room save.
        if(canSelectCatalog&&roomItem?.subItems?.length){
          const stored=finalSubItems.filter(stage=>roomItem.subItems!.some(old=>old.id===stage.id)&&!isSubQuantityLocked(stage)&&!stage.childCatalogId&&/^sub-(?:preset|init)-/.test(stage.id)&&stage.workCategoryId);
          for(const parent of new Set<string>(stored.map(stage=>String(stage.workCategoryId)))){
            const fresh=await readProjectChildCatalog(catalogProjectId,catalogUid,parent);
            if(scopeRef.current!==catalogScope)throw Error('Phiên hoặc dự án đã thay đổi.');
            for(const stage of stored.filter(stage=>stage.workCategoryId===parent)){
              const linked=resolveStoredPresetCatalogLink(stage,parent,fresh,getCategoryDisplayUnit(stage.category||effectiveWorkCategory).unit);
              if(linked)replacements.set(stage.id,linked);
            }
          }
          if(replacements.size)roomData.subItems=finalSubItems.map(stage=>replacements.get(stage.id)||stage);
        }
        const candidates=finalSubItems.filter(stage=>isNewRoomPreset(stage,roomItem?.subItems??[])&&Boolean(stage.workCategoryId));
        if(candidates.length){
          if(!canSelectCatalog)throw Error('Cần kết nối trước khi lưu mẫu hạng mục con mới.');
          for(const parent of new Set<string>(candidates.map(s=>String(s.workCategoryId)))){
            const group=candidates.filter(s=>s.workCategoryId===parent);
            const catalog=await readProjectChildCatalog(catalogProjectId,catalogUid,parent);
            if(scopeRef.current!==catalogScope)throw Error('Phiên hoặc dự án đã thay đổi.');
            const mainUnit=getCategoryDisplayUnit(group[0].category||effectiveWorkCategory).unit;
            const inventory=getCurrentProjectChildInventory(parent,catalog,childSuggestionRooms,workVolumes,[]);
            const plan=planRoomPresetCatalogRegistration(parent,group,catalog,mainUnit,()=>createEntityId('child'),inventory.rows);
            additions.push(...plan.additions);
            const known=new Set(catalog.map(item=>item.id));
            plan.linked.filter(s=>s.childCatalogId&&known.has(s.childCatalogId)).forEach(s=>replacements.set(s.id,s));
          }
          roomData.subItems=finalSubItems.map(s=>replacements.get(s.id)||s);
        }
      }
      // A newly registered catalog ID must not appear in a room until that ID
      // exists. New rows retain their exact legacy identity; the confirmed
      // metadata alias provides display and an explicit later linking path.
      if(additions.length&&catalogProjectId){
        if(scopeRef.current!==catalogScope)throw Error('Phiên hoặc dự án đã thay đổi; chưa lưu mẫu.');
        const roomId=roomData.id||createEntityId('ROOM');
        roomData.id=roomId;
        const expected=(roomData.subItems||[]).filter(s=>isNewRoomPreset(s,roomItem?.subItems??[]));
        const outcome=await persistCatalogAfterRoomAcknowledgement({
          saveRoom:()=>onSaveRoom(roomData),
          stillScoped:()=>scopeRef.current===catalogScope,
          readConfirmedRoom:async()=>{
            const saved=await getDocFromServer(doc(db,'projects',catalogProjectId,'rooms',roomId));
            if(!saved.exists()||saved.metadata.fromCache||saved.metadata.hasPendingWrites)return false;
            const data=saved.data() as RoomProgressItem;
            if(data.deletedAt||data.floorId!==floorId||data.roomName!==roomData.roomName)return false;
            return expected.every(stage=>data.subItems?.filter(s=>s.id===stage.id&&s.name===stage.name&&s.workCategoryId===stage.workCategoryId&&(s.volumeUnit||'')===(stage.volumeUnit||'')).length===1);
          },
          register:async()=>{
            for(let i=0;i<additions.length;i+=3){
              if(scopeRef.current!==catalogScope)throw Error('Phiên hoặc dự án đã thay đổi; kiểm tra danh mục.');
              await writeProjectChildCatalogQuickBatch(catalogProjectId,catalogUid,additions.slice(i,i+3).map(next=>({next})));
            }
          },
        });
        roomSaved=outcome.acknowledged;
        if(!outcome.acknowledged){
          alert('Căn đã gửi vào luồng đồng bộ nhưng chưa xác nhận máy chủ. Chưa ghi danh mục. Mở lại căn sau khi đồng bộ, kiểm tra trong Khối lượng. Không tạo lại căn.');
          onClose();return;
        }
        if(!outcome.registered)throw outcome.error??Error('Danh mục con chưa được xác minh.');
      }else{
        await onSaveRoom(roomData);
        roomSaved=true;
      }
    }

    onClose();
    } catch (err) {
      alert(`Không thể hoàn thành: ${err instanceof Error ? err.message : String(err)}. ${roomSaved?'Căn đã được lưu; danh mục mới chưa được xác minh đầy đủ. Mở Khối lượng để đối chiếu, không nhập lại căn.':'Chưa xác minh lưu căn; không ghi danh mục mới.'}`);
      if(roomSaved)onClose();
    } finally {
      savingRoomRef.current = false;
    }
  };

  // Combined checklist items list for dropdown selection
  const allChecklistTitles = Array.from(
    new Set([
      ...DEFAULT_CHECKLIST_CRITERIA,
      ...checklistItems.map(c => c.title)
    ])
  );

  if (!isOpen) return null;

  return (
    <div data-hnl-pc-v32-window="room-editor" className="hnl-ios-safe-modal fixed inset-y-0 right-0 left-0 lg:left-[84px] bg-slate-900/60 backdrop-blur-xs z-[200] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
      <div className="hnl-ios-safe-dialog bg-white w-full sm:max-w-3xl lg:max-w-[1200px] xl:max-w-[1280px] rounded-t-3xl sm:rounded-2xl p-4 sm:p-5 lg:p-6 space-y-4 max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col border border-slate-100 shadow-2xl overflow-hidden">
        
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {roomItem ? `${structureReadOnly ? 'Cập nhật hiện trường' : 'Sửa nghiệm thu'} - ${roomItem.roomName}` : `Tạo vùng Căn / Phòng`}
              </h3>
              <p className="text-xs text-slate-500">Mặt bằng: {floorName}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {contextReturnLabel && <button type="button" onClick={() => closeRoomWithDraftGuard('Quay lại')}
              className="min-h-9 rounded-lg bg-indigo-50 px-3 text-xs font-bold text-indigo-700 hover:bg-indigo-100" data-hnl-room-context-back="true">← Quay lại {contextReturnLabel}</button>}
          <button
            type="button" onClick={() => closeRoomWithDraftGuard('Đóng Căn/Phòng')}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            title="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
          </div>
        </div>

        {/* Form Body */}
        <form data-hnl-pc-v32-region="room-form" ref={formRef} onSubmit={handleSubmit}
          onChangeCapture={event => { if(!(event.target as HTMLElement).closest('[data-hnl-ui-only]'))roomDraftDirtyRef.current=true; }}
          onInputCapture={event => { if(!(event.target as HTMLElement).closest('[data-hnl-ui-only]'))roomDraftDirtyRef.current=true; }}
          onClickCapture={(event) => {
            // Interactive buttons can also mutate nested subitems without input events.
            const element = event.target as HTMLElement;
            const button = element.closest('button');
            if (button?.type === 'button' && !button.hasAttribute('data-hnl-ui-only')) roomDraftDirtyRef.current = true;
          }}
          className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain space-y-3.5 pr-1 text-xs">
          {structureReadOnly && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-[11px] font-semibold text-indigo-800">
              Kỹ sư chỉ cập nhật tiến độ, nghiệm thu, đội thi công, hạn hoàn thành và ghi chú. Tên Căn/Phòng, khối lượng và hình học mặt bằng do Admin quản lý.
            </div>
          )}

          {orphanWorkCategoryRefs.length > 0 && (
            <div ref={orphanRepairRef} className="rounded-2xl border-2 border-rose-300 bg-rose-50 p-3 space-y-2 shadow-sm">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <div>
                  <div className="text-xs font-black text-rose-800">Hạng mục mồ côi cần xử lý</div>
                  <div className="mt-0.5 text-[10px] font-semibold text-rose-700">Các hạng mục dưới đây đã bị xóa/không còn trong Khối lượng. HNL không dùng chúng để tính AI/vật tư và không cho chọn lại trong dropdown thường.</div>
                </div>
              </div>
              {orphanWorkCategoryRefs.map((orphan) => (
                <div key={orphan.key} className="rounded-xl border border-rose-200 bg-white p-2.5 space-y-2">
                  <div className="text-[11px] font-black text-slate-900">⚠️ {orphan.label}</div>
                  <div className="text-[9px] font-semibold text-slate-500">Nguồn tham chiếu: {orphan.source === 'room' ? 'Căn/Phòng' : orphan.source === 'categoryVolumes' ? 'Khối lượng theo hạng mục' : 'Hạng mục con'}</div>
                  {!structureReadOnly && (
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <select
                        value={orphanRepairTargets[orphan.key] || ''}
                        onChange={(e) => setOrphanRepairTargets((prev) => ({ ...prev, [orphan.key]: e.target.value }))}
                        className="min-w-0 flex-1 rounded-lg border border-rose-200 bg-white px-2.5 py-2 text-[10.5px] font-bold text-slate-800"
                      >
                        <option value="">-- Chọn hạng mục đang còn để gán lại --</option>
                        {projectWorkCategoryTitles.map((title) => <option key={title} value={title}>{title}</option>)}
                      </select>
                      <button
                        type="button"
                        disabled={!orphanRepairTargets[orphan.key]}
                        onClick={() => void remapOrphanCategory(orphan)}
                        className="rounded-lg bg-rose-600 px-3 py-2 text-[10.5px] font-extrabold text-white disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {focusOrphanRepair ? 'Gán lại & lưu' : 'Gán lại hạng mục'}
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {!structureReadOnly && projectWorkCategoryTitles.length === 0 && <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10px] font-bold text-amber-800">Chưa có hạng mục active trong Khối lượng để gán lại. Hãy tạo hạng mục hợp lệ ở Khối lượng trước.</div>}
            </div>
          )}
          
          {/* Room / Apartment Name */}
          <div>
            <label className="block font-bold text-slate-800 mb-1">Tên Căn / Phòng *</label>
            <input
              type="text"
              placeholder="VD: Căn A101 (Phòng Khách), Phòng WC 2..."
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              disabled={structureReadOnly}
              className="w-full border border-slate-200 rounded-xl p-2.5 font-bold text-slate-800 focus:ring-2 focus:ring-indigo-500"
              required
            />
          </div>

          {/* Custom Highlight Color Option (Collapsible) */}
          {!structureReadOnly && <div className="bg-slate-50/90 rounded-2xl border border-slate-200 overflow-hidden">
            <button aria-expanded={showColorPicker}
              type="button"
              onClick={() => setShowColorPicker(!showColorPicker)}
              className="w-full p-3 flex items-center justify-between text-left hover:bg-slate-100/80 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[11px] font-extrabold text-slate-800 truncate">
                  🎨 Tùy Chọn Màu Sắc
                </span>
                {selectedColor && (
                  <span
                    className="w-3.5 h-3.5 rounded-full border border-slate-400 inline-block shrink-0 shadow-2xs"
                    style={{ backgroundColor: selectedColor }}
                  />
                )}
              </div>
              <div className="flex items-center gap-1 text-slate-500 text-xs font-semibold shrink-0">
                <span>{showColorPicker ? 'Thu gọn' : 'Tùy chỉnh'}</span>
                <ChevronDown data-open={showColorPicker} className="hnl-disclosure-chevron w-4 h-4" aria-hidden="true" />
              </div>
            </button>

            {showColorPicker && (
              <div className="px-3 pb-3 pt-1 border-t border-slate-200/80 space-y-2 bg-white/50">
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[10.5px] font-bold text-slate-600">Bảng màu gợi ý:</span>
                  {selectedColor && (
                    <button
                      type="button"
                      onClick={() => setSelectedColor('')}
                      className="text-[10px] text-amber-700 hover:text-amber-800 font-extrabold bg-amber-100 hover:bg-amber-200 px-2 py-0.5 rounded-lg transition-colors cursor-pointer"
                    >
                      ↺ Tự động (Mỗi căn 1 màu)
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {ROOM_COLOR_PALETTE.map((c) => {
                    const isSelected = selectedColor?.toLowerCase() === c.hex.toLowerCase();
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelectedColor(c.hex)}
                        style={{ backgroundColor: c.hex }}
                        className={`w-6 h-6 rounded-full transition-all flex items-center justify-center border-2 cursor-pointer ${
                          isSelected
                            ? 'scale-125 border-slate-900 shadow-md ring-2 ring-indigo-400 z-10'
                            : 'border-white hover:scale-110 opacity-90 hover:opacity-100'
                        }`}
                        title={c.name}
                      >
                        {isSelected && <span className="text-white text-[10px] font-black drop-shadow-xs">✓</span>}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px] text-slate-500 font-medium">
                  {!selectedColor
                    ? '✨ Đang dùng chế độ tự động: Hệ thống sẽ tự cấp mỗi căn 1 màu đa sắc phân biệt.'
                    : '🎨 Bạn đã chọn màu tùy chỉnh riêng cho Căn / Phòng này.'}
                </p>
              </div>
            )}
          </div>}





          {/* ROOM WORK CATEGORIES: single section for picking and managing work */}
          <div data-hnl-room-work-categories="true" className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200/90 space-y-3">
            {!structureReadOnly && roomItem?.id && (roomItem.positionLocked === true || roomItem.inspectionStatus === 'Đạt nghiệm thu') && (
              <p data-hnl-highlight-draw-block-reason="true" className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10.5px] font-semibold text-amber-800">
                {roomItem.positionLocked === true ? 'Phòng đang khóa vị trí. Mở khóa trước khi vẽ Highlight trên mặt bằng.' : 'Phòng đã đạt nghiệm thu. Khối lượng con đã chốt được giữ nguyên; kiểm tra trạng thái trước khi chỉnh sửa.'}
              </p>
            )}
            <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
              <div className="p-1.5 bg-indigo-600 text-white rounded-lg shrink-0 shadow-2xs">
                <ListChecks className="w-4 h-4" />
              </div>
              <h4 className="min-w-0 font-extrabold text-slate-900 text-xs uppercase tracking-wide break-words">
                <span>Hạng mục thi công ({subItems.length})</span>
              </h4>
            </div>

            {/* Keep preset controls inside the same section; read-only users still see the saved list. */}
            {!structureReadOnly && (
              <div className="space-y-2">
                <div data-hnl-room-preset-inline-row="true" className="flex flex-col gap-2 lg:flex-row lg:items-center">
                  <div className="min-w-0 flex-1">
                    <label htmlFor="hnl-room-work-category-preset" className="sr-only">Chọn hạng mục thi công</label>
                    <select
                      id="hnl-room-work-category-preset"
                      value={presetSelection}
                      onChange={(e) => setPresetSelection(e.target.value)}
                      className="w-full min-w-0 border border-indigo-200 rounded-xl p-2.5 text-xs font-bold text-slate-800 bg-white focus:ring-2 focus:ring-indigo-500 shadow-2xs truncate"
                    >
                      {presetWorkCategories.map((catName) => (
                        <option key={catName} value={catName}>
                          {catName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div data-hnl-pc-v35-actions="room-preset" className="flex flex-col gap-2 lg:shrink-0">
                    <button
                      type="button"
                      onClick={() => presetSelection && handleApplyPreset(presetSelection)}
                      disabled={!presetSelection||roomItem?.positionLocked===true||roomItem?.inspectionStatus==='Đạt nghiệm thu'}
                      className="w-full lg:w-auto px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded-xl text-xs shadow-2xs active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <PlusCircle className="w-3.5 h-3.5" />
                      <span>Thêm vào phòng</span>
                    </button>
                  </div>
                </div>
                {presetWorkCategories.length === 0 && (
                  <p className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2">
                    Chưa có hạng mục đang hoạt động. Hãy tạo hạng mục ở tab Khối lượng trước; ứng dụng không tự phục hồi hạng mục đã xóa.
                  </p>
                )}
              </div>
            )}

            {/* Select All & Bulk Actions Toolbar */}
            {subItems.length > 0 && (
              <div className="bg-white border border-slate-200 p-3 rounded-2xl space-y-2.5 shadow-2xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="flex items-center gap-2 font-black text-slate-700 cursor-pointer select-none text-[11px]">
                    <input
                      type="checkbox"
                      checked={subItems.length > 0 && subItems.every(s => selectedSubItemIds.includes(s.id))}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedSubItemIds(subItems.map(s => s.id));
                        } else {
                          setSelectedSubItemIds([]);
                        }
                      }}
                      className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    <span>Chọn tất cả ({subItems.length})</span>
                  </label>

                  {!structureReadOnly && selectedSubItemIds.length > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (await confirmAsync(`⚠️ Bạn có chắc muốn xóa ${selectedSubItemIds.length} hạng mục đã chọn không?`)) {
                          setSubItems(prev => prev.filter(s => !selectedSubItemIds.includes(s.id)));
                          setSelectedSubItemIds([]);
                        }
                      }}
                      className="text-rose-600 hover:text-rose-700 font-extrabold flex items-center gap-1 cursor-pointer transition-colors text-[10.5px]"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Xóa {selectedSubItemIds.length} Đã Chọn
                    </button>
                  )}
                </div>

                {/* Bulk updating controls panel */}
                {selectedSubItemIds.length > 0 ? (
                  <div className="bg-slate-50/80 p-2.5 rounded-xl border border-slate-100 space-y-2.5 text-[10px]">
                    <div className="font-extrabold text-slate-800 text-[10.5px] border-b border-slate-200/50 pb-1.5 flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Cập nhật nhanh {selectedSubItemIds.length} hạng mục đã chọn:</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {/* Progress Status */}
                      <div>
                        <span className="font-bold text-slate-600 block mb-1">Tiến độ thi công:</span>
                        <div data-hnl-pc-v36-room-status="bulk" className="grid grid-cols-3 gap-1">
                          {(['Chưa làm', 'Đang làm', 'Đã hoàn thành'] as AcceptanceStatus[]).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={async () => {
                                setSubItems(prev => prev.map(s => selectedSubItemIds.includes(s.id) ? applyProgressPatch(s, { status: st }) : s));
                              }}
                              className="py-1 px-0.5 bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 hover:border-slate-300 rounded-lg font-bold text-[9.5px] cursor-pointer transition-colors text-center"
                            >
                              {st === 'Đã hoàn thành' ? '✅ Xong' : st === 'Đang làm' ? '🚧 Làm' : '⏳ Chưa'}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Inspection Status */}
                      <div>
                        <span className="font-bold text-slate-600 block mb-1">Nghiệm thu:</span>
                        <div data-hnl-pc-v36-room-status="bulk" className="grid grid-cols-3 gap-1">
                          {(['Chưa nghiệm thu', 'Đạt nghiệm thu', 'Chưa đạt (Cần sửa)'] as RoomInspectionResult[]).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={async () => {
                                if (st === 'Đạt nghiệm thu') {
                                  const blockedCount = subItems.filter(s => selectedSubItemIds.includes(s.id) && s.status !== 'Đã hoàn thành').length;
                                  if (blockedCount > 0) {
                                    alert(`⚠️ Có ${blockedCount} hạng mục chưa hoàn thành nên không thể chuyển sang “Đạt nghiệm thu”. Hãy cập nhật Tiến độ = “Đã hoàn thành” trước.`);
                                  }
                                }
                                setSubItems(prev => prev.map(s => selectedSubItemIds.includes(s.id) ? applyProgressPatch(s, { inspectionStatus: st }) : s));
                              }}
                              className="py-1 px-0.5 bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 hover:border-slate-300 rounded-lg font-bold text-[9.5px] cursor-pointer transition-colors text-center"
                            >
                              {st === 'Đạt nghiệm thu' ? '🏆 Đạt' : st === 'Chưa đạt (Cần sửa)' ? '⚠️ Lỗi' : '⏳ Chờ'}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-slate-200/40">
                      {/* Assigned Team */}
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-bold text-slate-600 shrink-0 text-[10.5px]">👷 Đội thi công:</span>
                        <select
                          value=""
                          onChange={(e) => {
                            const team = e.target.value;
                            if (team !== '') {
                              setSubItems(prev => prev.map(s => selectedSubItemIds.includes(s.id) ? { ...s, assignedTeam: team } : s));
                            }
                          }}
                          className="flex-1 font-bold border border-slate-200 rounded-lg px-2 py-1 text-[10.5px] bg-white max-w-full truncate outline-none"
                        >
                          <option value="">-- Chọn áp dụng --</option>
                          {displayTeams.map((t) => (
                            <option key={t.id || t.name} value={t.name}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Target Date */}
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-bold text-slate-600 shrink-0 text-[10.5px]">📅 Hạn xong:</span>
                        <input
                          type="date"
                          onChange={(e) => {
                            const date = e.target.value;
                            setSubItems(prev => prev.map(s => selectedSubItemIds.includes(s.id) ? { ...s, targetDate: date } : s));
                          }}
                          className="flex-1 text-[10.5px] border border-slate-200 rounded-lg px-2 py-1 bg-white outline-none"
                        />
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            )}

            {/* List of sub items grouped by category */}
            <div className="space-y-4">
              {rankedCategories.map((catName) => {
                const itemsInCat = itemsByCategory.get(catName) || [];
                return (
                <div key={catName} data-hnl-room-category-group={catName} className="space-y-3 bg-slate-50/70 p-3 rounded-2xl border border-slate-100">
                  {/* Category Header */}
                  <div className="flex flex-col border-b border-slate-200 pb-2 mb-1 gap-2.5">
                    <div data-hnl-room-category-title-row="true" className="flex flex-col gap-2 w-full min-w-0 xl:flex-row xl:items-center">
                      {/* Main category selector and standardized trash icon. */}
                      <div className="flex w-full min-w-0 xl:flex-1 items-center gap-1.5">
                      <select
                        disabled={structureReadOnly}
                        value={activeWorkCategoryNameMap.has(catName.trim().toLocaleLowerCase('vi-VN')) ? catName : ''}
                        onChange={(e) => {
                          const newCat = e.target.value;
                          if (newCat && newCat !== catName) {
                            if(itemsInCat.some(stage=>stage.childCatalogId)&&exactParent(catName)!==exactParent(newCat)){alert('Hạng mục con đã liên kết danh mục. Không đổi sang hạng mục chính khác.');return;}
                            // The displayed group trims legacy names, but existing write
                            // paths match exact labels. Never move only one part of a group.
                            const mismatched = (label: string) => label !== catName && label.trim() === catName;
                            if (itemsInCat.some(item => (item.category || workCategory || 'Chưa phân nhóm') !== catName) ||
                              mismatched(workCategory || '') || Object.keys(categoryVolumes).some(mismatched)) {
                              alert('Nhóm này có tên hạng mục cũ không đồng nhất. Chưa chuyển hạng mục hay khối lượng.');
                              return;
                            }
                            const settings=reboundFormulas ?? roomItem?.quantityFormulaSettings ?? {};
                            if (Object.keys(settings).length || Object.keys(mainMetricDrafts).length || Object.keys(subQuantityDrafts).length) {
                              try {
                                const change=planRoomFormulaCategorySwap({opened:roomItem,floorId,primary:workCategory,source:catName,target:newCat,catalog:workVolumes,stages:subItems,volumes:categoryVolumes,units:savedCategoryUnits||{},settings,activeCategories});
                                transferCategoryRank(catName, newCat);
                                setReboundFormulas(change.settings); setReboundUnits(change.units);
                                setSubItems(change.stages); setCategoryVolumes(change.volumes);
                                setMainMetricDrafts(prev=>{const next={...prev};if(Object.prototype.hasOwnProperty.call(next,catName)){next[newCat]=next[catName];delete next[catName];}return next;});
                                setVolumeStrings(prev=>{const next={...prev,[newCat]:prev[catName]??String(change.volumes[newCat])};delete next[catName];return next;});
                                if(workCategory===catName)setWorkCategory(newCat);
                                roomDraftDirtyRef.current=true;
                              } catch (error) {alert(error instanceof Error?error.message:'Không thể chuyển công thức.');}
                              return;
                            }
                            transferCategoryRank(catName, newCat);
                            // Update sub-items categories
                            setSubItems(prev => prev.map(item => {
                              const itemCat = item.category || workCategory || 'Chưa phân nhóm';
                              if (itemCat === catName) {
                                return { ...item, category: newCat, workCategoryId:exactParent(newCat) };
                              }
                              return item;
                            }));
                            // Update categoryVolumes
                            setCategoryVolumes(prev => {
                              const updated = { ...prev };
                              updated[newCat] = updated[catName] || 0;
                              delete updated[catName];
                              return updated;
                            });
                            setVolumeStrings(prev => {
                              const updated = { ...prev };
                              updated[newCat] = updated[catName] || '';
                              delete updated[catName];
                              return updated;
                            });
                            // Update workCategory if matches
                            if (workCategory === catName) {
                              setWorkCategory(newCat);
                            }
                          }
                        }}
                        className="w-full min-w-0 xl:flex-1 font-black text-[13px] text-indigo-950 bg-indigo-50/80 hover:bg-indigo-100 border border-indigo-200 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer shadow-3xs"
                      >
                        {!activeWorkCategoryNameMap.has(catName.trim().toLocaleLowerCase('vi-VN')) && (
                          <option value="" disabled>⚠️ Đã xóa: {catName} — chọn hạng mục mới</option>
                        )}
                        {availableWorkCategories.map(c => (
                          <option key={c} value={c}>🏗️ {c}</option>
                        ))}
                      </select>
                      {!structureReadOnly&&<button type="button" data-hnl-room-delete-primary={catName} aria-label={'Xóa hạng mục chính '+catName}
                        disabled={Boolean(categoryDeleteBlockReason(catName))} title={categoryDeleteBlockReason(catName)||'Xóa hạng mục chính trong căn/phòng'}
                        onClick={()=>void handleDeleteCategory(catName)}
                        className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed">
                        <Trash2 className="w-4 h-4" />
                      </button>}
                      </div>
                      <div data-hnl-room-category-inline-actions="true" className="flex w-full xl:w-auto xl:shrink-0 flex-wrap items-center justify-between gap-2 mt-0.5 xl:mt-0">
                        {/* Interactive Input Volume directly in the list */}
                        <div data-hnl-main-quantity-row="true" className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full bg-emerald-50/70 border border-emerald-100 rounded-xl px-2.5 py-1">
                          <span className="shrink-0 whitespace-nowrap text-[10px] font-extrabold text-emerald-800">Khối lượng chính:</span>
                          <RoomQuantityCalculator label={'hạng mục chính '+catName} unit={getCategoryDisplayUnit(catName).unit} unitWarning={getCategoryDisplayUnit(catName).warning || undefined}
                            raw={mainMetricDrafts[catName] ?? storedFormula(catName)?.expression ?? (volumeStrings[catName] !== undefined ? volumeStrings[catName] : (categoryVolumes[catName] !== undefined ? formatDecimal(categoryVolumes[catName]) : ''))}
                            result={categoryVolumes[catName] ?? null}
                            auto={mainMetricDrafts[catName]!==undefined?hasLinkedQuantityVariables(mainMetricDrafts[catName]):!!storedFormula(catName)?.auto} refreshKey={JSON.stringify([roomItem?.revision,roomItem?.updatedAt,getCategoryDisplayUnit(catName).unit])} error={mainMetricDrafts[catName]===undefined?undefined:mainMetricError(catName,mainMetricDrafts[catName])}
                            disabled={structureReadOnly||roomItem?.positionLocked===true||roomItem?.inspectionStatus==='Đạt nghiệm thu'}
                            onEdit={raw=>editMainQuantity(catName,raw)}
                            onRecalculate={()=>{const raw=mainMetricDrafts[catName]??storedFormula(catName)?.expression;if(raw&&hasLinkedQuantityVariables(raw))editMainQuantity(catName,raw);}}/>


                          {!structureReadOnly && activeCategories.length > 1 && (
                            <div data-hnl-main-quantity-actions="true" className="contents">
                              <MoveOrderControls
                              onMoveUp={() => handleMoveCategory(catName, 'up')}
                              onMoveDown={() => handleMoveCategory(catName, 'down')}
                              className="shrink-0 ml-1"
                              label="Sắp thứ tự hạng mục chính"
                              />
                            </div>
                          )}
                        </div>
                        {!structureReadOnly && (
                          <button data-hnl-room-add-subitem-inline="true" type="button"
                            onClick={() => handleAddSubItem(catName)}
                            className="hidden lg:inline-flex px-3 py-1.5 bg-white hover:bg-indigo-50 text-indigo-600 border border-indigo-200 border-dashed hover:border-indigo-300 font-bold rounded-xl text-[11px] items-center justify-center gap-1.5 transition-all cursor-pointer shadow-3xs active:scale-98">
                            <Plus className="w-3.5 h-3.5" /><span>Thêm hạng mục con</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Mobile/tablet standalone action, same existing handler. */}
                  {!structureReadOnly && <button
                    data-hnl-room-add-subitem-mobile="true" type="button"
                    onClick={() => handleAddSubItem(catName)}
                    className="lg:hidden w-full lg:w-auto lg:px-4 py-2 bg-white hover:bg-indigo-50 text-indigo-600 border border-indigo-200 border-dashed hover:border-indigo-300 font-bold rounded-xl text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shadow-3xs active:scale-98 mb-2"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Thêm hạng mục con</span>
                  </button>}

                  <div className="hidden xl:grid xl:grid-cols-[minmax(0,1.15fr)_minmax(360px,1fr)] gap-3 px-3 py-2 rounded-xl border border-slate-200 bg-slate-100/80 text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
                    <div>Hạng mục con &amp; đội thi công</div>
                    <div>Tiến độ · Nghiệm thu · Hạn hoàn thành</div>
                  </div>

                  <div className="space-y-3">
                    {itemsInCat.map((item) => {
                      const originalIndex = subItems.findIndex(s => s.id === item.id);
                      return (
                        <div data-hnl-room-subitem-card={item.id} key={`${item.id}-${originalIndex}`} className="bg-white p-2.5 sm:p-3 rounded-xl border border-slate-200 shadow-2xs space-y-2.5 xl:space-y-0 xl:grid xl:grid-cols-[minmax(0,1.15fr)_minmax(360px,1fr)] xl:gap-3 xl:items-start overflow-x-hidden">
                          <div className="min-w-0 space-y-2 xl:min-h-[104px]">
                            <div data-hnl-room-catalog-choice-row="true" className="flex items-center justify-between gap-1.5 min-w-0">
                            <div className="flex items-center gap-2 shrink-0">
                              <input
                                type="checkbox"
                                checked={selectedSubItemIds.includes(item.id)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedSubItemIds(prev => [...prev, item.id]);
                                  } else {
                                    setSelectedSubItemIds(prev => prev.filter(id => id !== item.id));
                                  }
                                }}
                                className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                              />
                              <span className="font-black text-indigo-700 text-[11px] bg-indigo-50 px-1.5 py-0.5 rounded-md">
                                #{originalIndex + 1}
                              </span>
                              {!structureReadOnly && itemsInCat.length > 1 && (
                                <MoveOrderControls
                                  onMoveUp={() => handleMoveSubItem(item.id, 'up')}
                                  onMoveDown={() => handleMoveSubItem(item.id, 'down')}
                                  compact
                                  label="Sắp thứ tự hạng mục con"
                                />
                              )}
                            </div>
                            {catalogProjectId&&exactParent(catName,item.workCategoryId)?(()=>{
                              const parent=exactParent(catName,item.workCategoryId)!;
                              const current=catalogRows.find(row=>row.id===item.childCatalogId&&row.parentId===parent);
                              const choices=currentCatalogChoices(catName,item);
                              const historical=Boolean(roomItem?.subItems?.some(stage=>stage.id===item.id));
                              const blocked=!canSelectCatalog||isSubQuantityLocked(item);
                              return <select data-hnl-room-catalog-choice="true" aria-label="Hạng mục con" disabled={blocked}
                                value={current?'id:'+current.id:'__legacy__'}
                                className="flex-1 min-w-0 text-xs font-normal border border-slate-200 rounded-lg px-2 py-1 bg-white text-slate-800"
                                onChange={event=>{
                                  const choice=choices.find(row=>row.key===event.target.value&&!row.issue);
                                  if(!choice)return;
                                  try{
                                    if(choice.catalog){
                                      const linked=linkStageToCatalog(item,parent,choice.catalog,historical||Boolean(item.workVolume),getCategoryDisplayUnit(catName).unit);
                                      handleUpdateSubItem(item.id,{childCatalogId:linked.childCatalogId,name:linked.name,volumeUnit:linked.volumeUnit,workCategoryId:parent});
                                    }else if(!historical&&!item.childCatalogId&&!item.workVolume)handleUpdateSubItem(item.id,{name:choice.name,volumeUnit:choice.unit,workCategoryId:parent});
                                    roomDraftDirtyRef.current=true;
                                  }catch(error){alert(error instanceof Error?error.message:String(error));}
                                }}>
                                {!current&&<option value="__legacy__">{item.name||'Chọn hạng mục con'}</option>}
                                {choices.filter(row=>!row.issue).map(row=><option value={row.key} key={row.key}>{row.name}</option>)}
                              </select>;
                            })():<input
                              type="text" value={item.name} disabled={structureReadOnly}
                              onChange={(e) => handleUpdateSubItem(item.id, { name: e.target.value })}
                              placeholder="Tên hạng mục thi công..."
                              className="flex-1 font-extrabold text-slate-900 text-xs border border-slate-200 rounded-lg px-2 py-1 focus:ring-1 focus:ring-indigo-500 outline-none min-w-0"
                            />}
                            {!structureReadOnly && (deletingSubItemId === item.id ? (
                              <div className="flex items-center gap-1 bg-rose-50 border border-rose-200 px-1.5 py-1 rounded-lg animate-in fade-in shrink-0">
                                <span className="text-[10px] font-bold text-rose-800">Xóa?</span>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    handleDeleteSubItem(item.id);
                                    setDeletingSubItemId(null);
                                  }}
                                  className="px-1.5 py-0.5 bg-rose-600 text-white rounded text-[10px] font-bold hover:bg-rose-700 cursor-pointer shadow-2xs shrink-0"
                                >
                                  Đồng ý
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeletingSubItemId(null)}
                                  className="px-1.5 py-0.5 bg-slate-200 text-slate-700 rounded text-[10px] font-bold hover:bg-slate-300 cursor-pointer shrink-0"
                                >
                                  Hủy
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setDeletingSubItemId(item.id)}
                                className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0"
                                title="Xóa hạng mục này"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            ))}
                            </div>

                            {/* Basic quantity candidate: numeric snapshot for unlocked ADMIN only; unit stays read-only. */}
                            <div data-hnl-sub-quantity-group="true" className="bg-emerald-50/40 p-2 rounded-xl border border-emerald-100 text-[10.5px]">
                              <div data-hnl-subitem-readonly-quantity={item.id} data-hnl-room-catalog-quantity={childUnitCatalogLocked(item)} className="flex flex-wrap items-center gap-1.5">
                                <span className="shrink-0 whitespace-nowrap font-bold text-slate-600" aria-label="Khối lượng con"><span className="hnl-child-kl-label-full">Khối lượng con:</span><span className="hnl-child-kl-label-short">KL con:</span></span>
                                {isSubQuantityLocked(item) ? <output aria-label={'Khối lượng con '+item.name} className="min-w-0 rounded-lg border border-emerald-200 bg-white px-2 py-1.5 font-bold tabular-nums text-emerald-950">{typeof item.workVolume==='number' && Number.isFinite(item.workVolume) ? formatDecimal(item.workVolume) : 'Chưa có'}</output> : (() => {
                                  const raw = subQuantityDrafts[item.id] ?? storedFormula(catName,item)?.expression;
                                  const result = raw === undefined ? undefined : calculateSubQuantityDraft(catName,item,raw);
                                  const error = result?.valid === false ? result.reason : result?.valid === true && result.value !== item.workVolume ? 'Nguồn KL đã đổi; nhập lại công thức để xác nhận.' : '';
                                  return <RoomQuantityCalculator label={'hạng mục con '+item.name} allowParent unit={childUnitCatalogLocked(item)?displayedChildUnit(catName,item):undefined}
                                    raw={raw ?? (item.workVolume===undefined?'':String(item.workVolume))}
                                    result={result?.valid===true?result.value:item.workVolume??null}
                                    auto={subQuantityDrafts[item.id]!==undefined?hasLinkedQuantityVariables(raw||''):!!storedFormula(catName,item)?.auto} error={error}
                                    refreshKey={JSON.stringify([roomItem?.revision,roomItem?.updatedAt,categoryVolumes[catName],item.volumeUnit,getCategoryDisplayUnit(catName).unit])}
                                    onEdit={next=>editChildQuantity(catName,item,next)}
                                    onRecalculate={()=>{if(raw&&hasLinkedQuantityVariables(raw))editChildQuantity(catName,item,raw);}}/>;
                                })()}
                              </div>
                              {(!childUnitCatalogLocked(item)||isSubQuantityLocked(item))&&<div data-hnl-sub-unit-spacing="true" data-hnl-sub-unit-locked={isSubQuantityLocked(item)?'true':'false'} className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                                {(isSubQuantityLocked(item)||childUnitCatalogLocked(item))?<><span className="shrink-0 whitespace-nowrap font-bold text-slate-600">Đơn vị con:</span><output aria-label={'Đơn vị con '+item.name} className="min-w-0 rounded-lg border border-emerald-200 bg-white px-2 py-1.5 font-bold text-emerald-950">{displayedChildUnit(catName,item)}</output></>:<>
                                  <label className="font-bold text-slate-600"><span className="whitespace-nowrap">Đơn vị con:</span>
                                  <select aria-label={'Đơn vị hạng mục con '+item.name} data-hnl-sub-count-unit="true"
                                    className="min-w-0 max-w-full rounded-lg border border-slate-200 px-2 py-1.5 bg-white text-slate-800"
                                    value={customUnitStageId===item.id?'__custom__':!item.volumeUnit?'__main__':['m²','m','md','m³','Cái','Thanh'].includes(normalizeUnit(item.volumeUnit))?normalizeUnit(item.volumeUnit):'__custom__'}
                                    onChange={event=>{const next=event.target.value;if(next==='__custom__'){setCustomUnitStageId(item.id);setCustomUnitText(item.volumeUnit||'');return;}changeChildUnit(catName,item,next==='__main__'?'':next);}}>
                                    <option value="__main__">Theo chính ({getCategoryDisplayUnit(catName).unit})</option>
                                    {['m²','m','md','m³','Cái','Thanh'].map(unit=><option key={unit} value={unit}>{unit}</option>)}
                                    <option value="__custom__">{item.volumeUnit&&!['m²','m','md','m³','Cái','Thanh'].includes(normalizeUnit(item.volumeUnit))?item.volumeUnit+' (tùy chỉnh)':'Nhập đơn vị khác…'}</option>
                                  </select></label>
                                  {item.volumeUnit&&!['m²','m','md','m³','Cái','Thanh'].includes(normalizeUnit(item.volumeUnit))&&customUnitStageId!==item.id&&<button type="button" className="text-indigo-700 underline font-bold" onClick={()=>{setCustomUnitStageId(item.id);setCustomUnitText(item.volumeUnit||'');}}>Sửa đơn vị</button>}
                                  {customUnitStageId===item.id&&<div data-hnl-sub-unit-custom-editor="true" className="flex items-center gap-1.5 min-w-0">
                                    <input aria-label={'Nhập đơn vị tùy chỉnh cho '+item.name} value={customUnitText} maxLength={24} onChange={e=>setCustomUnitText(e.target.value)} placeholder="VD: md, bộ, m²" className="w-28 min-w-0 rounded-lg border border-indigo-300 bg-white px-2 py-1.5 text-xs"/>
                                    <button type="button" className="shrink-0 whitespace-nowrap rounded-lg bg-indigo-700 px-2 py-1.5 font-bold text-white" onClick={()=>{const next=normalizeUnit(customUnitText);if(!next||next.length>24){alert('ĐVT phải có 1–24 ký tự.');return;}changeChildUnit(catName,item,next);}}>Áp dụng</button>
                                    <button type="button" className="shrink-0 whitespace-nowrap px-1 text-slate-500" onClick={()=>setCustomUnitStageId(null)}>Hủy</button>
                                  </div>}
                                </>}
                              </div>}
                            </div>
                            <div data-hnl-sub-team-group="true" className="mt-3 bg-slate-50 p-2 rounded-xl border border-slate-100 text-[10.5px]">
                              <div className="flex items-center gap-1.5 mb-1.5">
                                <User className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                                <span className="font-bold text-slate-600">Đội thi công:</span>
                              </div>
                              <div data-hnl-room-team-contact-row="true" className="flex min-w-0 flex-col gap-1.5 xl:flex-row xl:items-center">
                              <select
                                value={item.assignedTeam || ''}
                                onChange={(e) => handleUpdateSubItem(item.id, { assignedTeam: e.target.value })}
                                className="order-1 w-full min-w-0 xl:flex-1 font-bold border border-slate-200 rounded-lg px-2 py-1.5 text-xs focus:ring-1 focus:ring-indigo-500 outline-none bg-white"
                              >
                                <option value="">-- Chọn đội (Quân số) --</option>
                                {displayTeams.map((t) => (
                                  <option key={t.id || t.name} value={t.name}>
                                    👷 {t.name} ({t.leader || 'Trưởng đội'})
                                  </option>
                                ))}
                                {item.assignedTeam && !displayTeams.some(t => t.name === item.assignedTeam) && (
                                  <option value={item.assignedTeam}>👷 {item.assignedTeam}</option>
                                )}
                              </select>
                              {(() => {
                                const matchingTeam = displayTeams.find(t => t.name === item.assignedTeam);
                                if (matchingTeam?.phone) {
                                  return (
                                    <div className="order-2 flex justify-end xl:shrink-0">
                                      <ContactMenu
                                        target={{ name: matchingTeam.leader || matchingTeam.name, phone: matchingTeam.phone }}
                                        context={{ type: 'room', shareText: `HNL QLTC – Liên hệ đội thi công\nĐội: ${matchingTeam.name}\nĐội trưởng: ${matchingTeam.leader || 'Chưa cập nhật'}\nSĐT: ${matchingTeam.phone}` }}
                                        triggerLabel="Liên hệ"
                                      />
                                    </div>
                                  );
                                }
                                return null;
                              })()}
                              </div>
                            </div>
                          </div>

                          <div data-hnl-room-pc-status-column="true" className="min-w-0 space-y-2 xl:space-y-2.5">
                          {/* Status buttons: Thi công */}
                          <div>
                            <span className="text-[10.5px] font-bold text-slate-500 block mb-1">Tiến độ thi công:</span>
                            <div data-hnl-pc-v36-room-status="item" className="grid grid-cols-3 gap-1.5 mb-1.5">
                              {(['Chưa làm', 'Đang làm', 'Đã hoàn thành'] as AcceptanceStatus[]).map((st) => (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() => handleUpdateSubItem(item.id, { status: st })}
                                  className={`py-1.5 px-1 rounded-xl font-bold text-[10px] transition-all border cursor-pointer ${
                                    item.status === st
                                      ? st === 'Đã hoàn thành'
                                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs font-black'
                                        : st === 'Đang làm'
                                        ? 'bg-amber-500 text-white border-amber-500 shadow-xs font-black'
                                        : 'bg-slate-800 text-white border-slate-800 shadow-xs font-black'
                                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                  }`}
                                >
                                  {st === 'Đã hoàn thành' ? '✅ Xong' : st === 'Đang làm' ? '🚧 Đang làm' : '⏳ Chưa làm'}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Status buttons: Nghiệm thu */}
                          <div className="pt-2 border-t border-slate-200">
                            <span className="text-[10.5px] font-bold text-indigo-700 block mb-1">Nghiệm thu hạng mục này:</span>
                            <div data-hnl-pc-v36-room-status="item" className="grid grid-cols-3 gap-1.5 mb-1.5">
                              {(['Chưa nghiệm thu', 'Đạt nghiệm thu', 'Chưa đạt (Cần sửa)'] as RoomInspectionResult[]).map((st) => (
                                <button
                                  key={st}
                                  type="button"
                                  disabled={st === 'Đạt nghiệm thu' && item.status !== 'Đã hoàn thành'}
                                  title={st === 'Đạt nghiệm thu' && item.status !== 'Đã hoàn thành' ? 'Phải hoàn thành thi công trước khi đạt nghiệm thu' : undefined}
                                  onClick={() => handleUpdateSubItem(item.id, { inspectionStatus: st })}
                                  className={`py-1.5 px-1 rounded-xl font-bold text-[10px] transition-all border ${
                                    st === 'Đạt nghiệm thu' && item.status !== 'Đã hoàn thành' ? 'opacity-40 cursor-not-allowed bg-slate-50 text-slate-400 border-slate-200' : 'cursor-pointer'
                                  } ${
                                    item.inspectionStatus === st
                                      ? st === 'Đạt nghiệm thu'
                                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs font-black'
                                        : st === 'Chưa đạt (Cần sửa)'
                                        ? 'bg-rose-600 text-white border-rose-600 shadow-xs font-black'
                                        : 'bg-slate-700 text-white border-slate-700 shadow-xs'
                                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                  }`}
                                >
                                  {st === 'Đạt nghiệm thu' ? '🏆 Đạt NT' : st === 'Chưa đạt (Cần sửa)' ? '⚠️ Lỗi NT' : '⏳ Chờ NT'}
                                </button>
                              ))}
                            </div>

                            {/* Target Date */}
                            <div className="flex items-center gap-2 mt-2">
                              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <label className="text-[10.5px] font-bold text-slate-600 shrink-0">Hạn xong:</label>
                              <input
                                type="date"
                                value={item.targetDate || ''}
                                onChange={(e) => handleUpdateSubItem(item.id, { targetDate: e.target.value })}
                                className="flex-1 text-[10.5px] border border-slate-200 rounded-lg px-2 py-1 focus:ring-1 focus:ring-indigo-500 outline-none"
                              />
                            </div>
                          </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                );
              })}
            </div>


          </div>

          {/* MATERIAL ESTIMATES LINKED FROM WAREHOUSE (Collapsible) */}
          <div className="bg-emerald-50/90 rounded-2xl border border-emerald-200/90 overflow-hidden">
            <button aria-expanded={showMaterialEstimates}
              type="button"
              onClick={() => setShowMaterialEstimates(!showMaterialEstimates)}
              className="w-full p-3.5 flex items-center justify-between text-left hover:bg-emerald-100/60 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <div className="p-1.5 bg-emerald-600 text-white rounded-lg shrink-0 shadow-2xs">
                  <PackageCheck className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h4 className="font-extrabold text-emerald-950 text-xs uppercase tracking-wide truncate">
                    Vật tư dự toán liên kết từ kho
                  </h4>
                  <p className="text-[10.5px] text-emerald-700 font-medium truncate">
                    Tự động tính từ khối lượng các hạng mục &amp; định mức hao phí tương ứng
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 text-emerald-900 text-xs font-bold shrink-0 ml-2">
                {roomMaterialEstimates.length > 0 && (
                  <span className="bg-emerald-200 text-emerald-900 text-[10px] font-extrabold px-2 py-0.5 rounded-full">
                    {roomMaterialEstimates.length} loại
                  </span>
                )}
                <span>{showMaterialEstimates ? 'Thu gọn' : 'Chi tiết'}</span>
                <ChevronDown data-open={showMaterialEstimates} className="hnl-disclosure-chevron w-4 h-4" aria-hidden="true" />
              </div>
            </button>

            {showMaterialEstimates && (
              <div className="p-3.5 pt-2 border-t border-emerald-200/80 space-y-3 bg-white/40">
                {onAddInventory && roomMaterialEstimates.length > 0 && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleAutoIssueForRoom}
                      disabled={!roomItem?.id || isAutoIssuing}
                      title={!roomItem?.id ? 'Lưu Căn / Phòng trước để theo dõi chống xuất trùng' : 'Chỉ xuất phần vật tư còn thiếu so với định mức'}
                      className="bg-emerald-600 disabled:bg-slate-300 disabled:cursor-not-allowed hover:bg-emerald-700 text-white font-extrabold text-[11px] px-3 py-1.5 rounded-xl shadow-xs active:scale-95 transition-all flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      {isAutoIssuing ? 'Đang tạo phiếu...' : roomItem?.id ? 'Xuất phần còn thiếu' : 'Lưu trước khi xuất kho'}
                    </button>
                  </div>
                )}

                {roomMaterialEstimates.length === 0 ? (
                  <p className="text-[11px] text-slate-500 italic text-center py-2 bg-white/60 rounded-xl">
                    Chưa có định mức vật tư phù hợp với đơn vị khối lượng của hạng mục này hoặc khối lượng đang bằng 0. Vui lòng thiết lập ở mục "Kho vật tư &gt; Định mức".
                  </p>
                ) : (
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                    {roomMaterialEstimates.map((item, idx) => (
                      <div key={`${item.id || idx}-${idx}`} className="bg-white p-2.5 rounded-xl border border-emerald-200/80 text-[11px] space-y-1 shadow-2xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap gap-1">
                              <span className="text-[8.5px] font-extrabold px-1.5 py-0.2 bg-emerald-100 text-emerald-800 rounded uppercase">
                                {item.category}
                              </span>
                              {item.workCategory && (
                                <span className="text-[8.5px] font-bold px-1.5 py-0.2 bg-indigo-50 text-indigo-700 rounded">
                                  🏗️ {item.workCategory}
                                </span>
                              )}
                            </div>
                            <p className="font-bold text-slate-900 truncate mt-1">{item.materialName}</p>
                            <p className="text-[10px] text-slate-500">
                              {item.normDetails?.length === 1 && item.unitNormPerM2 !== undefined ? (
                                <>Định mức / đơn vị: <strong className="text-slate-700">{formatAdaptiveDecimal(item.unitNormPerM2)} {item.unit}/{item.normBasisUnit || getCategorySourceUnit(item.workCategory || workCategory)}</strong></>
                              ) : (
                                <>Tổng hợp từ <strong className="text-slate-700">{item.normDetails?.length || item.sourceNormIds.length}</strong> định mức liên kết.</>
                              )}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-xs font-black text-emerald-700">
                              Tổng cần: {formatDecimal(item.estQty)} {item.unit}
                            </p>
                            {roomItem?.id && (
                              <p className="text-[9.5px] text-slate-500 font-semibold">
                                Đã xuất tự động: {formatDecimal(item.alreadyIssued)} · Còn: <strong className="text-indigo-700">{formatDecimal(item.remainingQty)}</strong> {item.unit}
                              </p>
                            )}
                            {item.overIssuedQty > 0 && (
                              <span className="text-[9px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded inline-block">
                                Xuất vượt nhu cầu: {formatDecimal(item.overIssuedQty)} {item.unit}
                              </span>
                            )}
                            <span className={`text-[9.5px] font-bold px-1.5 py-0.2 rounded inline-block mt-0.5 ${
                              item.sufficient ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}>
                              {item.sufficient ? `Tồn kho: ${formatDecimal(item.stockQty)} (Đủ phần còn thiếu)` : `Tồn kho: ${formatDecimal(item.stockQty)} (Thiếu ${formatDecimal(Math.max(0, item.remainingQty - item.stockQty))})`}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Inspector & Notes */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-2">
            <div className="lg:col-span-1">
              <label className="block font-bold text-slate-700 mb-1">Kỹ sư phụ trách nghiệm thu</label>
              <input
                type="text"
                value={inspectorName}
                onChange={(e) => setInspectorName(e.target.value)}
                placeholder="VD: KS. Nguyễn Văn Bình"
                className="w-full border border-slate-200 rounded-xl p-2.5 font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div className="lg:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">Ghi chú nghiệm thu Căn / Phòng</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ghi chú chi tiết về chất lượng trần/vách, mối nối, độ phẳng..."
                rows={2}
                className="w-full border border-slate-200 rounded-xl p-2.5 font-medium text-slate-800 focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Zone Geometry Adjustments & 2-Point Redraw Option (Collapsible) */}
          {!structureReadOnly && <div className="bg-amber-50/80 rounded-2xl border border-amber-200/90 overflow-hidden">
            <button aria-expanded={showDimensionSettings}
              type="button"
              onClick={() => setShowDimensionSettings(!showDimensionSettings)}
              className="w-full p-3.5 flex items-center justify-between text-left hover:bg-amber-100/50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                <span className="font-extrabold text-amber-950 text-xs truncate">
                  Tùy chỉnh kích thước &amp; tọa độ
                </span>
              </div>
              <div className="flex items-center gap-1 text-amber-900 text-xs font-semibold shrink-0">
                <span>{showDimensionSettings ? 'Thu gọn' : 'Tùy chỉnh'}</span>
                <ChevronDown data-open={showDimensionSettings} className="hnl-disclosure-chevron w-4 h-4" aria-hidden="true" />
              </div>
            </button>

            {showDimensionSettings && (
              <div className="p-3.5 pt-0 border-t border-amber-200/70 space-y-3">
                {!structureReadOnly && roomItem && onStartRedraw2Point && (
                  <div className="mt-2.5 space-y-2">
                    <p className="text-[11px] font-extrabold text-amber-900 flex items-center gap-1.5">
                      🎨 Chọn chế độ để vẽ lại vùng cho căn này:
                    </p>
                    <div data-hnl-pc-v39-room-redraw-tools="true" className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          onStartRedraw2Point(roomItem, 'freehand');
                          onClose();
                        }}
                        className="py-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black rounded-xl shadow-2xs flex flex-col items-center justify-center gap-1 transition-all active:scale-95 text-[10.5px] border border-amber-400 cursor-pointer"
                        title="Vẽ tự do bằng cách nhấn giữ và kéo chuột/tay trên mặt bằng"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Vẽ Tự Do</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          onStartRedraw2Point(roomItem, 'polygon');
                          onClose();
                        }}
                        className="py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-black rounded-xl shadow-2xs flex flex-col items-center justify-center gap-1 transition-all active:scale-95 text-[10.5px] border border-indigo-500 cursor-pointer"
                        title="Chấm từng điểm góc trên mặt bằng để vẽ đa giác"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Vẽ Đa Giác</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          onStartRedraw2Point(roomItem, '2point');
                          onClose();
                        }}
                        className="py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-black rounded-xl shadow-2xs flex flex-col items-center justify-center gap-1 transition-all active:scale-95 text-[10.5px] border border-slate-950 cursor-pointer"
                        title="Chấm 2 điểm đối góc để vẽ khung hình chữ nhật"
                      >
                        <span className="text-xs leading-none">📦</span>
                        <span>Vẽ Chữ Nhật</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* 2 Free Points Coordinate Inputs */}
                <div className="bg-white p-3 rounded-xl border border-amber-200/80 space-y-2 text-[11px] min-w-0 overflow-hidden">
                  <p className="font-extrabold text-slate-800 text-[11px] leading-snug break-words">📍 Tọa độ 2 điểm khung (% trên mặt bằng, hỗ trợ số thập phân):</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-700">
                    <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 space-y-1.5 min-w-0">
                      <span className="font-extrabold text-indigo-700 block text-[10.5px] leading-tight truncate">• Điểm góc 1 (trái - trên):</span>
                      <div className="grid grid-cols-2 gap-1.5 items-center">
                        <div className="flex items-center gap-1 min-w-0">
                          <label className="font-bold text-slate-500 shrink-0 text-[10px]">X1:</label>
                          <MathNumberInput
                            minValue={0}
                            maxValue={100}
                            value={x}
                            onValueChange={(raw) => {
                              const val = Math.min(100, Math.max(0, Number(raw || 0)));
                              const oldX2 = x + width;
                              setX(val);
                              if (oldX2 > val) setWidth(oldX2 - val);
                            }}
                            className="w-full min-w-0 border border-slate-300 rounded px-1.5 py-1 font-bold text-slate-900 text-xs focus:ring-1 focus:ring-indigo-500 bg-white"
                          />
                        </div>
                        <div className="flex items-center gap-1 min-w-0">
                          <label className="font-bold text-slate-500 shrink-0 text-[10px]">Y1:</label>
                          <MathNumberInput
                            minValue={0}
                            maxValue={100}
                            value={y}
                            onValueChange={(raw) => {
                              const val = Math.min(100, Math.max(0, Number(raw || 0)));
                              const oldY2 = y + height;
                              setY(val);
                              if (oldY2 > val) setHeight(oldY2 - val);
                            }}
                            className="w-full min-w-0 border border-slate-300 rounded px-1.5 py-1 font-bold text-slate-900 text-xs focus:ring-1 focus:ring-indigo-500 bg-white"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 space-y-1.5 min-w-0">
                      <span className="font-extrabold text-indigo-700 block text-[10.5px] leading-tight truncate">• Điểm góc 2 (phải - dưới):</span>
                      <div className="grid grid-cols-2 gap-1.5 items-center">
                        <div className="flex items-center gap-1 min-w-0">
                          <label className="font-bold text-slate-500 shrink-0 text-[10px]">X2:</label>
                          <MathNumberInput
                            minValue={0}
                            maxValue={100}
                            value={Number((x + width).toFixed(2))}
                            onValueChange={(raw) => {
                              const val = Math.min(100, Math.max(0, Number(raw || 0)));
                              if (val > x) setWidth(val - x);
                            }}
                            className="w-full min-w-0 border border-slate-300 rounded px-1.5 py-1 font-bold text-slate-900 text-xs focus:ring-1 focus:ring-indigo-500 bg-white"
                          />
                        </div>
                        <div className="flex items-center gap-1 min-w-0">
                          <label className="font-bold text-slate-500 shrink-0 text-[10px]">Y2:</label>
                          <MathNumberInput
                            minValue={0}
                            maxValue={100}
                            value={Number((y + height).toFixed(2))}
                            onValueChange={(raw) => {
                              const val = Math.min(100, Math.max(0, Number(raw || 0)));
                              if (val > y) setHeight(val - y);
                            }}
                            className="w-full min-w-0 border border-slate-300 rounded px-1.5 py-1 font-bold text-slate-900 text-xs focus:ring-1 focus:ring-indigo-500 bg-white"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Geometry Sliders */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-[11px]">
                  <div>
                    <label className="text-slate-600 font-semibold block mb-0.5">Vị trí X: {Number(x.toFixed(1))}%</label>
                    <input
                      type="range"
                      step="0.1"
                      min="0"
                      max="90"
                      value={x}
                      onChange={(e) => setX(Number(e.target.value))}
                      className="w-full accent-indigo-600"
                    />
                  </div>
                  <div>
                    <label className="text-slate-600 font-semibold block mb-0.5">Vị trí Y: {Number(y.toFixed(1))}%</label>
                    <input
                      type="range"
                      step="0.1"
                      min="0"
                      max="90"
                      value={y}
                      onChange={(e) => setY(Number(e.target.value))}
                      className="w-full accent-indigo-600"
                    />
                  </div>
                  <div>
                    <label className="text-slate-600 font-semibold block mb-0.5">Chiều rộng (W): {Number(width.toFixed(1))}%</label>
                    <input
                      type="range"
                      step="0.1"
                      min="5"
                      max="80"
                      value={width}
                      onChange={(e) => setWidth(Number(e.target.value))}
                      className="w-full accent-indigo-600"
                    />
                  </div>
                  <div>
                    <label className="text-slate-600 font-semibold block mb-0.5">Chiều cao (H): {Number(height.toFixed(1))}%</label>
                    <input
                      type="range"
                      step="0.1"
                      min="5"
                      max="80"
                      value={height}
                      onChange={(e) => setHeight(Number(e.target.value))}
                      className="w-full accent-indigo-600"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>}

          {/* Submit Actions */}
          <div data-hnl-pc-v35-actions="room-save" className="pt-2 flex flex-wrap gap-2">
            {!structureReadOnly && roomItem && onDeleteRoom && (
              isConfirmingDelete ? (
                <div className="flex items-center gap-1.5 w-full bg-rose-50 p-2 rounded-xl border border-rose-200">
                  <span className="text-[11px] font-bold text-rose-800 flex-1">Xác nhận xóa highlight?</span>
                  <button
                    type="button"
                    onClick={async () => {
                      onDeleteRoom(roomItem.id);
                      onClose();
                    }}
                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-extrabold rounded-lg text-xs shadow-xs active:scale-95 transition-all cursor-pointer"
                  >
                    Đồng ý xóa
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsConfirmingDelete(false)}
                    className="px-3 py-1.5 bg-slate-200 text-slate-700 font-bold rounded-lg text-xs hover:bg-slate-300 transition-all cursor-pointer"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsConfirmingDelete(true)}
                  className="px-3 py-2.5 bg-rose-50 text-rose-600 hover:bg-rose-100 font-bold rounded-xl text-xs flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  Xóa
                </button>
              )
            )}

            <button
              type="submit"
              className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded-xl shadow-md text-xs flex items-center justify-center gap-1.5 active:scale-98 transition-all cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              {roomItem ? 'Lưu thay đổi nghiệm thu' : 'Tạo vùng Căn / Phòng'}
            </button>
          </div>
        </form>
      </div>

    </div>
  );
};
