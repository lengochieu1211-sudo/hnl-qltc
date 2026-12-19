import type { CrewRecord } from '../types';

export interface CrewTaskDescriptionInput {
  categoryName: string;
  subItems?: readonly string[] | null;
}

export function sanitizeCrewTaskDescriptionText(value?: string | null): string {
  return String(value || '')
    .replace(/\s*\(\s*\)(?=\s*(?:;|\||$))/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function formatCrewTaskDescription(input: CrewTaskDescriptionInput): string {
  const categoryName = String(input.categoryName || '').trim();
  const subItems = (input.subItems || [])
    .map((item) => String(item || '').trim())
    .filter(Boolean);

  return subItems.length > 0
    ? `${categoryName} (${subItems.join(', ')})`
    : categoryName;
}

// A saved task description is a snapshot. Render current structured work when
// available, and keep free-text history as-is when there is no usable structure.
export function getCrewTaskDescription(record: Pick<CrewRecord, 'floorWorks' | 'taskDescription'>): string {
  const structured = (Array.isArray(record.floorWorks) ? record.floorWorks : []).flatMap((work) => {
    const details = (Array.isArray(work?.categories) ? work.categories : [])
      .filter((category) => String(category?.categoryName || '').trim())
      .map((category) => formatCrewTaskDescription({
        categoryName: category.categoryName,
        subItems: Array.isArray(category.subItems) ? category.subItems : [],
      }));
    return details.length ? [`[${String(work.floorName || '').trim() || 'Tầng'}]: ${details.join('; ')}`] : [];
  });
  return structured.length ? structured.join(' | ') : (record.taskDescription || '');
}
