export interface DesktopRefreshState {
  ready: boolean;
  online: boolean;
  draft: boolean;
  dirty: boolean;
  pending: boolean;
  busy: boolean;
  failed: boolean;
}
export type ChatRefreshState = 'clean' | 'pending' | 'unknown';
export function desktopRefreshProblem(state: DesktopRefreshState, chat?: ChatRefreshState): string | undefined {
  if (state.draft) return 'Biểu mẫu đang có nội dung nhập chưa xác nhận. Hãy lưu hoặc đóng biểu mẫu trước khi tải lại.';
  if (!state.online) return 'Đang ngoại tuyến, chưa thể xác minh dữ liệu với máy chủ. Trang hiện tại được giữ nguyên.';
  if (state.failed) return 'Lần lưu hoặc đồng bộ gần nhất gặp lỗi. Hãy kiểm tra Trung tâm đồng bộ trước khi tải lại.';
  if (state.dirty || state.pending || state.busy || chat === 'pending')
    return 'Còn dữ liệu đang lưu hoặc đang chờ đồng bộ. Trang hiện tại được giữ nguyên; hãy đợi xử lý xong rồi thử lại.';
  if (!state.ready || chat === 'unknown') return 'Chưa xác minh được trạng thái đồng bộ hoặc phiên đăng nhập. Trang hiện tại được giữ nguyên.';
  return undefined;
}
