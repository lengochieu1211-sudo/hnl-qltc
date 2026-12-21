type CrewPhotoPrintEntry = {
  date: string;
  team: string;
  floor: string;
  workers: number;
  task?: string;
  photos: readonly string[];
};

const escapePrint = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char] ?? char));

/** Keep only an individual photo strip together, not the whole appendix.
 * Block layout avoids forcing a long flex container through print pagination. */
export const renderCrewPhotoAppendix = (entries: readonly CrewPhotoPrintEntry[]): string => {
  const groups = entries.filter(entry => entry.photos.length > 0);
  if (!groups.length) return '';
  const stripSize = 3;
  return `<section data-hnl-crew-photo-appendix style="margin-top:16px">
    <h4 style="break-after:avoid;page-break-after:avoid;margin:0 0 10px;font-size:11.5px;color:#1e3a8a;font-weight:800;border-bottom:1.5px solid #93c5fd;padding-bottom:4px">
      PHỤ LỤC HÌNH ẢNH THI CÔNG THEO ĐỘI (${groups.length} nhật ký có ảnh)
    </h4>
    ${groups.map(entry => {
      const parts = Math.ceil(entry.photos.length / stripSize);
      return Array.from({length: parts}, (_, part) => `
        <div data-hnl-crew-photo-strip style="display:block;break-inside:avoid;page-break-inside:avoid;margin-bottom:8px;border:1px solid #cbd5e1;border-radius:8px;padding:7px;background:#fff">
          <div style="font-weight:700;font-size:10px;color:#1d4ed8;margin-bottom:3px">
            ${escapePrint(entry.date)} | Đội: <strong>${escapePrint(entry.team)}</strong> · ${escapePrint(entry.floor)} · ${escapePrint(entry.workers)} người${parts > 1 ? ` · Ảnh ${part + 1}/${parts}` : ''}
          </div>
          ${part === 0 ? `<div style="font-size:9px;color:#334155;margin-bottom:5px">Nhiệm vụ: ${escapePrint(entry.task)}</div>` : ''}
          ${entry.photos.slice(part * stripSize, (part + 1) * stripSize).map((url, index) => `
            <span style="display:inline-block;vertical-align:top;width:30%;max-width:120px;height:100px;box-sizing:border-box;margin:0 4px 0 0;border:1px solid #cbd5e1;border-radius:4px;overflow:hidden">
              <img src="${escapePrint(url)}" alt="Ảnh ${part * stripSize + index + 1}" style="width:100%;height:100%;object-fit:contain;display:block" />
            </span>`).join('')}
        </div>`).join('');
    }).join('')}
  </section>`;
};
