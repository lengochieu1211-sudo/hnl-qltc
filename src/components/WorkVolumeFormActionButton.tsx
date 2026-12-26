import type { ButtonHTMLAttributes } from 'react';

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'primary' | 'secondary' };

/** The existing work-volume form action styling, shared by parent and child forms.
 * Keep these buttons direct children of the existing volume-save action bar so the
 * modern-PC compact layout and touch two-column layout stay consistent. */
export function WorkVolumeFormActionButton({tone='primary',className='',...props}:Props){
  const style=tone==='primary'
    ?'py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold shadow-md'
    :'py-2.5 rounded-xl border border-indigo-200 bg-indigo-50 font-bold text-indigo-700 transition hover:bg-indigo-100 active:scale-95';
  return <button {...props} className={style+' disabled:opacity-50 '+className} />;
}

/** Standard compact text action used in the main hạng mục list. */
export const workVolumeInlineActionClass = 'text-indigo-700 hover:text-indigo-800 flex items-center gap-1 font-semibold text-[11px]';
