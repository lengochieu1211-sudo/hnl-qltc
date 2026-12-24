export type TransactionType = 'in' | 'out';
export type InventoryItemKind = 'material' | 'equipment';
export type InventoryIssuePurpose = 'project-work' | 'external-project' | 'project-transfer' | 'other';
export type NumericInputExpressions = Record<string, string>;

/** Canonical Firestore lifecycle fields for Firebase-only records.
 * Legacy rows may omit them; migration/normalization must treat missing deletedAt as active. */
export interface CloudRecordLifecycle {
  revision?: number;
  createdByUid?: string;
  updatedByUid?: string;
  deletedAt?: number | null;
  deletedByUid?: string | null;
  deletedBy?: string | null;
}


export interface InventoryItem {
  id: string;
  type: TransactionType; // 'in': Nhập kho, 'out': Xuất kho
  /** Warehouse item class. Legacy rows omit it and are treated as material. */
  itemKind?: InventoryItemKind;
  materialId?: string;
  materialName: string;
  unit: string;
  quantity: number;
  /** Original safe arithmetic expressions entered by the user. Numeric fields stay authoritative for calculations. */
  inputExpressions?: NumericInputExpressions;
  location: string;
  handler: string;
  date: string;
  notes?: string;
  updatedAt?: number;
  /** Optional provenance for automatically generated warehouse transactions. */
  sourceType?: 'room-auto' | 'manual' | string;
  /** OUT purpose. Legacy rows may omit it; scoped legacy OUT is treated as project work. */
  issuePurpose?: InventoryIssuePurpose;
  /** Immutable metadata for atomic cross-project transfer vouchers. */
  warehouseTransferId?: string;
  transferToProjectId?: string;
  transferFromProjectId?: string;
  /** Optional project hierarchy scope. All fields are independently optional. */
  sourceStructureGroupId?: string;
  sourceRoomId?: string;
  sourceFloorId?: string;
  /** Durable team provenance for new warehouse issues. Legacy rows may omit it. */
  sourceTeamId?: string;
  /** Optional work-category provenance to support exact team/category allocation. */
  sourceWorkCategoryId?: string;
  sourceNormId?: string;
  sourceIssueKey?: string;
  revision?: number;
  createdAt?: number;
  createdByUid?: string;
  updatedByUid?: string;
  deletedAt?: number | null;
  deletedByUid?: string | null;
  deletedBy?: string | null;
}

export type CategoryType = string;

export interface WorkVolume {
  id: string;
  workCategoryId?: string;
  title: string;
  floor: string;
  floorId?: string;
  floorIds?: string[];
  category: CategoryType;
  unit: string;
  planned: number;
  actual: number;
  unitPrice: number;
  /** Original safe arithmetic expressions entered by the user (for example planned/unitPrice). */
  inputExpressions?: NumericInputExpressions;
  status: 'Chưa thi công' | 'Đang thi công' | 'Đã hoàn thành';
  dueDate?: string; // Hạn định hoàn thành (YYYY-MM-DD)
  /** ADMIN-managed presentation rank; legacy rows without order remain valid. */
  order?: number;
  subItems?: string[]; // Hạng mục con / công đoạn lấy từ căn hộ
  updatedAt?: number;
  revision?: number;
  createdAt?: number;
  createdByUid?: string;
  updatedByUid?: string;
  deletedAt?: number | null;
  deletedByUid?: string | null;
  deletedBy?: string | null;
}

export interface FloorMetricCalibration {
  floorId: string;
  sourceKey: string;
  sourceWidthPx: number;
  sourceHeightPx: number;
  first: Point2D;  // Original, unrotated image percentages (0..100)
  second: Point2D;
  actualMetres: number;
  metresPerPixel: number;
  updatedAt: number;
}

export interface FloorPlan {
  id: string;
  floorName: string;
  /** Optional project-level Khu/Khối membership. Legacy floors omit it and resolve to the configured default group. */
  structureGroupId?: string;
  imageUrl: string;
  uploadedAt: string;
  order?: number;
  driveFileId?: string;
  driveUrl?: string;
  storageProvider?: 'r2' | 'firebase-storage' | 'google-drive-primary' | 'firestore-fallback' | string;
  cloudFileId?: string;
  imageMimeType?: string;
  imageFileSize?: number;
  imageRevision?: number;
  /** Cách 2: optional source-bound image calibration; invalidated by changed binary/revision. */
  highlightMetricCalibration?: FloorMetricCalibration;
  /** Back-to-front room IDs for map rendering only; legacy floors omit this field. */
  highlightLayerOrder?: string[];
  imageCloudRevision?: number;
  imageCloudSyncedAt?: number;
  /** Durable shared binary identity. Multiple floors may reference the same immutable asset. */
  imageAssetId?: string | null;
  imageAssetOwnerFloorId?: string | null;
  /** Runtime-only display metadata. Never written as business data to Firestore. */
  imageDisplayRevision?: number;
  imageDisplaySource?: 'memory' | 'cache' | 'cloud' | 'legacy' | 'remote-url' | string;
  imageOfflineStale?: boolean;
  /**
   * Optional mapping from the immutable DXF coordinate space to the currently displayed
   * floor-plan image. Legacy/CAD-native floors default to the full 0..100 canvas.
   */
  cadAlignment?: {
    left: number;
    top: number;
    width: number;
    height: number;
    rotation: 0 | 90 | 180 | 270;
    updatedAt?: number;
  };
  storagePath?: string;
  thumbnailPath?: string;
  storageMd5Hash?: string;
  storageEtag?: string;
  updatedAt?: number;
  revision?: number;
  createdAt?: number;
  createdByUid?: string;
  updatedByUid?: string;
  deletedAt?: number | null;
  deletedByUid?: string | null;
  deletedBy?: string | null;
  targetFrameDate?: string; // YYYY-MM-DD
  targetBoardDate?: string; // YYYY-MM-DD
}

export type DefectCategory = 
  | 'Khung trần'
  | 'Tấm thạch cao'
  | 'Vách thạch cao'
  | 'Hoàn thiện bả sơn'
  | 'Khe hở / mối nối'
  | 'Ty treo / phụ kiện'
  | 'Sai vị trí / sai cao độ'
  | 'Thiết bị liên quan'
  | 'Vệ sinh / bảo vệ thành phẩm'
  | 'Khung trần lệch/xô lệch'
  | 'Bắn thiếu vít / thưa vít tấm'
  | 'Hở khe / Nứt mối nối tấm'
  | 'Ty treo lỏng / Sai khoảng cách'
  | 'Tấm trần bị ẩm / ố vàng / móp'
  | 'Chừa thiếu lỗ điện/máy lạnh'
  | 'Khác';

export type DefectSeverity = 'Thấp' | 'Trung bình' | 'Nghiêm trọng';
export type DefectStatus = 'Mới phát hiện' | 'Đang sửa' | 'Đã khắc phục' | 'Đã nghiệm thu';

export interface DefectItem {
  id: string;
  floorId: string;
  floorName: string;
  archivedFloorId?: string; // ID tầng đã xóa nhưng vẫn giữ lịch sử Defect
  archivedFloorName?: string; // Tên tầng tại thời điểm lưu lịch sử
  archivedAt?: string; // ISO timestamp khi mặt bằng nguồn bị xóa
  roomId?: string;
  axisGrid?: string;
  positionDetail?: string;
  teamId?: string;
  category: DefectCategory;
  x: number; // percentage 0-100
  y: number; // percentage 0-100
  description: string;
  severity: DefectSeverity;
  assignedTo: string; // Người / Đội chịu trách nhiệm
  createdBy?: string; // Người tạo (QC, Giám sát,...)
  /** Đồng bộ khóa vị trí ghim giữa các thiết bị. Legacy records omit this flag. */
  positionLocked?: boolean;
  dueDate?: string; // Deadline sửa (YYYY-MM-DD)
  completedAt?: string; // Ngày hoàn thành sửa (YYYY-MM-DD)
  imageUrl?: string; // Ảnh trước khi sửa
  afterImageUrl?: string; // Ảnh sau khi sửa
  updatedAt?: number;
  status: DefectStatus;
  createdAt: string; // Ngày tạo
  revision?: number;
  createdByUid?: string;
  updatedByUid?: string;
  deletedAt?: number | null;
  deletedByUid?: string | null;
  deletedBy?: string | null;
}

export type ChecklistStatus = 'passed' | 'pending' | 'defect';

export interface ChecklistItem {
  id: string;
  floorId?: string;
  floorName: string;
  archivedFloorId?: string; // ID tầng đã xóa nhưng vẫn giữ lịch sử Checklist
  archivedFloorName?: string;
  archivedAt?: string;
  roomId?: string;
  teamId?: string;
  category: string;
  title: string;
  status: ChecklistStatus;
  dueDate?: string; // Hạn định thực hiện (YYYY-MM-DD)
  notes?: string;
  inspectedBy?: string;
  inspectedAt?: string;
  updatedAt?: number;
  revision?: number;
  createdAt?: number;
  createdByUid?: string;
  updatedByUid?: string;
  deletedAt?: number | null;
  deletedByUid?: string | null;
  deletedBy?: string | null;
}

export interface GoogleAuthStatus {
  authenticated: boolean;
  email?: string;
  name?: string;
  picture?: string;
}

export interface MaterialNorm {
  id: string;
  materialId?: string;
  category: string; // Chủng loại vật tư (Tấm thạch cao, Khung xương, Phụ kiện, Sơn bả...)
  workCategory?: string; // Hạng mục thi công căn hộ áp dụng (VD: Trần Thạch Cao Khung Chìm Tấm Tiêu Chuẩn)
  workCategoryId?: string; // ID hạng mục thi công liên kết chính xác
  workCategories?: string[]; // Danh sách các hạng mục thi công áp dụng (chọn nhiều)
  workCategoryIds?: string[]; // Danh sách ID các hạng mục thi công áp dụng
  materialName: string; // Tên vật tư
  /** Optional display rank only; does not affect warehouse IDs or quantities. */
  order?: number;
  unit: string; // Tên đơn vị tính (Tấm, Thanh, Hộp, Bao, Bộ, m2...)
  kgPerUnit?: number | null; // Khối lượng một ĐVT (kg), chỉ dùng lập đơn đặt hàng; không tính tồn kho.
  quotaQuantity: number; // Số lượng định mức công trình
  unitNormPerM2?: number; // Legacy field name: hao phí trên 1 đơn vị khối lượng nguồn (VD: 0.35 Tấm/m²)
  normBasisUnit?: string; // Đơn vị khối lượng nguồn áp dụng cho unitNormPerM2 (m², m, bộ...).
  workCategoryNorms?: Record<string, number>; // Định mức riêng theo tên hạng mục
  workCategoryNormsById?: Record<string, number>; // Định mức riêng theo ID hạng mục
  /** Optional stable child catalog IDs for material usage, per canonical parent ID.
   * Missing parent key = all available children; [] = main-only; neither splits
   * the main norm by stage quantity or progress. Project-specific IDs only. */
  workCategoryChildCatalogIdsById?: Record<string, string[]>;
  /** Original safe arithmetic expressions for general/specific norm inputs. */
  inputExpressions?: NumericInputExpressions;
  notes?: string;
  updatedAt?: number;
  revision?: number;
  createdAt?: number;
  createdByUid?: string;
  updatedByUid?: string;
  deletedAt?: number | null;
  deletedByUid?: string | null;
  deletedBy?: string | null;
}

export type AcceptanceStatus = 'Chưa làm' | 'Đang làm' | 'Đã hoàn thành';
export type RoomInspectionResult = 'Chưa nghiệm thu' | 'Đạt nghiệm thu' | 'Chưa đạt (Cần sửa)';

export interface Point2D {
  x: number;
  y: number;
}

/** Advanced floor-plan highlights: 0–100% within the existing room bounding box.
 * This optional representation never replaces the original room geometry. */
export interface HighlightRegionRect { x: number; y: number; width: number; height: number; }
/** Opt-in geometric overlay in room-local percent coordinates; old rect records stay valid. */
export type HighlightRegionShape = HighlightRegionRect | { kind: 'polygon'; drawMode: 'polygon' | 'freehand'; points: Point2D[] };

export interface RoomSubItem {
  /** Optional explicit project catalog reference; room stage ID remains independent. */
  childCatalogId?: string;
  /** Optional independent highlight areas for this stage (union of rectangles). */
  highlightRegions?: HighlightRegionRect[];
  /** Optional advanced shape overlays. Legacy highlightRegions stay intact. */
  highlightShapes?: HighlightRegionShape[];
  /** Manual remains default for all legacy stages. */
  highlightVolumeMode?: 'manual' | 'area';
  /** Optional per-stage count markers, in room-local percent coordinates; legacy workVolume stays authoritative. */
  highlightCountPoints?: { id: string; x: number; y: number; count?: number }[];
  highlightCountMode?: 'manual' | 'points';
  /** Display scope only; does not convert square metres into units. */
  highlightCountRegionMode?: 'main' | 'own' | 'none';
  highlightColor?: string;
  id: string;
  name: string; // Tên công đoạn / hạng mục con (VD: Thi công khung, Thi công tấm mặt 1, Thi công tấm mặt 2...)
  category?: string; // Hạng mục thi công tổng (VD: Trần Thạch Cao Khung Chìm Tấm Tiêu Chuẩn)
  workCategoryId?: string;
  status: AcceptanceStatus; // Trạng thái thi công
  inspectionStatus?: RoomInspectionResult; // Trạng thái nghiệm thu
  targetDate?: string; // Hạn hoàn thành (YYYY-MM-DD)
  assignedTeam?: string; // Đội thi công phụ trách riêng cho hạng mục này
  teamId?: string;
  workVolume?: number; // Khối lượng riêng cho hạng mục này (VD: 45.5)
  volumeUnit?: string; // Đơn vị tính riêng (VD: m2, m, bộ)
  progressWeight?: number; // Trọng số tiến độ (VD: 25 cho 25%, 1 cho trọng số bình thường)
}

/** Opt-in room quantity formula metadata; numeric workVolume remains authoritative. */
export interface RoomQuantityFormulaSetting {
  expression: string;
  auto: boolean;
  categoryKey: string;
  unit: string;
  value: number;
}
export interface RoomProgressItem {
  /** Optional settings keyed by main category identity or sub-item ID. Legacy rooms omit this. */
  quantityFormulaSettings?: Record<string, RoomQuantityFormulaSetting>;
  /** Optional area of each main category; missing means the whole room. */
  categoryHighlightRegions?: Record<string, HighlightRegionRect>;
  /** Per-category independent TOTAL quantity and highlighted TOTAL zone. */
  categoryHighlightTotalVolumes?: Record<string, number>;
  categoryHighlightTotalShapes?: Record<string, HighlightRegionShape[]>;
  /** Optional main-category polygons; legacy categoryHighlightRegions remain readable. */
  categoryHighlightShapes?: Record<string, HighlightRegionShape[]>;
  /** Automatic quantity for main category is opt-in; historical manual values remain. */
  categoryHighlightAutoMode?: Record<string, boolean>;
  id: string;
  floorId: string; // ID mặt bằng tầng
  floorName?: string; // Tên tầng tương ứng
  /** User-defined list position within the floor; legacy rooms may omit it. */
  order?: number;
  roomName: string; // Tên phòng / Căn hộ (VD: Căn A101, Phòng Khách, WC 1...)
  workCategory?: string; // Loại hạng mục thi công (VD: Trần Thạch Cao Khung Chìm Tấm Tiêu Chuẩn, Vách Thạch Cao Hai Mặt...)
  workCategoryId?: string;
  /** Optional manual display order for the room's main categories (identity tokens). */
  categoryOrder?: string[];
  /** Optional child display rank by ID; the legacy subItems array is not reordered. */
  childItemOrder?: string[];
  categoryVolumes?: Record<string, number>; // Khối lượng riêng theo từng hạng mục thi công đang có trong căn hộ
  categoryVolumeUnits?: Record<string, string>; // ĐVT riêng theo từng hạng mục (m², m, bộ, cái...). Nếu thiếu sẽ fallback volumeUnit.
  subItems?: RoomSubItem[]; // Danh sách các hạng mục/công đoạn thi công & nghiệm thu chi tiết
  /** P21 server migration marker; never inferred from local cache. */
  subItemProgressMigrated?: boolean;
  workVolume?: number; // Khối lượng thi công (VD: 45.5 m2)
  volumeUnit?: string; // Đơn vị tính (VD: m2, m, căn)
  x: number; // Tỷ lệ vị trí X trên MB (0-100%)
  y: number; // Tỷ lệ vị trí Y trên MB (0-100%)
  width: number; // Chiều rộng vùng highlight (0-100%)
  height: number; // Chiều cao vùng highlight (0-100%)
  points?: Point2D[]; // Các điểm tọa độ vẽ tự do (polygon freehand)
  isPolyline?: boolean; // Nếu true: Vẽ đường thẳng / đường gấp khúc hở, ngược lại vẽ Đa giác khép kín
  /** Khóa tọa độ / hình dạng Căn/Phòng trên Cloud. Chỉ ADMIN sửa hình học. */
  positionLocked?: boolean;
  /** Optional immutable CAD source geometry used to re-align highlights when a drawing background changes. */
  cadSource?: { format: 'DXF'; rawPoints: Point2D[]; extents?: { minX: number; minY: number; maxX: number; maxY: number }; layer?: string; source?: 'HATCH' | 'LWPOLYLINE' };
  frameStatus: AcceptanceStatus; // Thi công Khung trần
  boardStatus: AcceptanceStatus; // Thi công Bắn tấm
  frameInspectionStatus?: RoomInspectionResult; // Nghiệm thu Khung trần riêng
  boardInspectionStatus?: RoomInspectionResult; // Nghiệm thu Tấm trần riêng
  inspectionStatus: RoomInspectionResult; // Trạng thái nghiệm thu tổng hợp
  inspectorName?: string; // Người nghiệm thu
  notes?: string; // Ghi chú nghiệm thu
  assignedTeam?: string; // Đội thi công phụ trách
  teamId?: string;
  targetFrameDate?: string; // YYYY-MM-DD
  targetBoardDate?: string; // YYYY-MM-DD
  color?: string; // Mã màu hex hoặc tên màu chọn riêng cho căn
  createdAt?: number; // Ngày tạo Căn / Phòng, cố định sau lần tạo đầu tiên
  updatedAt: number;
  revision?: number;
  createdByUid?: string;
  updatedByUid?: string;
  deletedAt?: number | null;
  deletedByUid?: string | null;
  deletedBy?: string | null;
}

export interface TeamInfo {
  id: string;
  name: string;
  leader: string;
  defaultCount: number;
  phone?: string;
  notes?: string;
  updatedAt?: number;
  revision?: number;
  createdAt?: number;
  createdByUid?: string;
  updatedByUid?: string;
  deletedAt?: number | null;
  deletedByUid?: string | null;
  deletedBy?: string | null;
}

export interface CrewFloorCategoryWork {
  categoryName: string;
  subItems: string[];
}

export interface CrewFloorWork {
  floorId: string;
  floorName: string;
  categories: CrewFloorCategoryWork[];
}

export interface CrewRecord {
  id: string;
  teamId?: string;
  date: string;
  teamName: string;
  leaderName: string;
  workerCount: number;
  /** Per-shift headcount. Optional for backward compatibility with legacy records. */
  morningCount?: number;
  afternoonCount?: number;
  eveningCount?: number;
  workersInside?: number;
  workersOutside?: number;
  floorId?: string;
  floorName?: string;
  /** Optional explicit Khu/Khối for records without a single floor. Legacy records derive it from floorId/floorWorks. */
  structureGroupId?: string;
  floorWorks?: CrewFloorWork[];
  taskDescription: string;
  shift?: string;
  notes?: string;
  updatedAt?: number;
  revision?: number;
  createdAt?: number;
  createdByUid?: string;
  updatedByUid?: string;
  deletedAt?: number | null;
  deletedByUid?: string | null;
  deletedBy?: string | null;
}

export interface ProjectInfo {
  id: string;
  name: string;
  contractorName?: string;
  inspectorName?: string;
  projectLocation?: string;
  createdAt: string | number;
  updatedAt?: string | number;
  createdAtSource?: 'cloud' | 'local' | 'migrating';
  ownerUid?: string;
  syncCode?: string;
  description?: string;
  isDefault?: boolean;
}

export interface SingleProjectBackup {
  schemaVersion: 3 | 4;
  backupType: 'single-project';
  project: ProjectInfo;
  data: {
    projectName?: string;
    contractorName?: string;
    inspectorName?: string;
    projectLocation?: string;
    /** Project-scoped shared settings. Security membership/RBAC/PIN/secrets are intentionally excluded. */
    sharedSettings?: {
      driveAutoSyncEnabled?: boolean;
      syncOptions?: Record<string, boolean>;
      report?: Record<string, any>;
      workflow?: Record<string, any>;
      photoBackup?: Record<string, any>;
      trash?: { enabled?: boolean; retentionDays?: number };
      structure?: import('./utils/structureGroupUtils').ProjectStructureConfig;
      superAdminUi?: Record<string, any>;
    };
    materialNorms: MaterialNorm[];
    inventory: InventoryItem[];
    workVolumes: WorkVolume[];
    floorPlans: FloorPlan[];
    defects: DefectItem[];
    roomProgressList: RoomProgressItem[];
    checklist: ChecklistItem[];
    crewRecords: CrewRecord[];
    teams: TeamInfo[];
    tombstones?: Record<string, number>;
    updatedAt?: number;
  };
  tombstones?: Record<string, number>;
  categoryUpdatedAt?: Record<string, number>;
}

export interface TeamRoomDetail {
  roomId: string;
  roomName: string;
  floorId: string;
  floorName: string;
  workCategoryId?: string;
  workCategoryName: string;
  unit: string;
  teamId: string;
  teamName: string;
  assignedVolume: number;
  constructedVolume: number;
  frameVolume: number;
  boardVolume: number;
  inspectedVolume: number;
  progress: number;
  frameStatus: AcceptanceStatus;
  boardStatus: AcceptanceStatus;
  inspectionStatus: RoomInspectionResult;
  targetDate?: string;
  notes?: string;
}
