import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

type Mode = 'hover' | 'focus' | 'pinned';
type Position = { left: number; top: number };

/** Only for the Khối lượng view: keep the percentage and row geometry unchanged,
 * revealing the existing equivalent-quantity context on hover/focus or tap. */
export function WorkVolumeProgressValue({ children, detail, className = '' }: {
  children: React.ReactNode;
  detail?: string | readonly string[];
  className?: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const leave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const id = useId();
  const [mode, setMode] = useState<Mode | null>(null);
  const [position, setPosition] = useState<Position | null>(null);
  const lines = typeof detail === 'string' ? [detail] : detail ?? [];
  const hasDetail = lines.length > 0;
  const open = mode !== null && hasDetail;
  const clearLeave = useCallback(() => {
    if (leave.current !== undefined) clearTimeout(leave.current);
    leave.current = undefined;
  }, []);
  const close = useCallback(() => {
    clearLeave();
    setMode(null);
    setPosition(null);
  }, [clearLeave]);
  const show = (next: Mode) => {
    clearLeave();
    setMode(current => current === 'pinned' ? current : next === 'hover' && current === 'focus' ? current : next);
  };
  const scheduleLeave = () => {
    clearLeave();
    leave.current = setTimeout(() => {
      setMode(current => current === 'hover' ? null : current);
      leave.current = undefined;
    }, 140);
  };
  useEffect(() => () => clearLeave(), [clearLeave]);
  useEffect(() => { if (!hasDetail) close(); }, [hasDetail, close]);

  useLayoutEffect(() => {
    if (!open || !trigger.current || !tip.current) return;
    const anchor = trigger.current.getBoundingClientRect();
    const box = tip.current.getBoundingClientRect();
    const edge = 8;
    const gap = 4;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const left = Math.max(edge, Math.min(anchor.right - box.width, viewportWidth - box.width - edge));
    const above = anchor.top - box.height - gap;
    const below = anchor.bottom + gap;
    const top = above >= edge ? above : Math.min(Math.max(edge, below), Math.max(edge, viewportHeight - box.height - edge));
    setPosition({ left, top });
  }, [open, lines.join('\n')]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const node = event.target as Node | null;
      if (!node || trigger.current?.contains(node) || tip.current?.contains(node)) return;
      close();
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape);
    // A scroll/reflow can move an anchor inside the table's overflow container.
    // Dismiss instead of leaving a detached tip over other rows.
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open, close]);

  if (!hasDetail) return <span className={className}>{children}</span>;
  return <>
    <button
      ref={trigger}
      type="button"
      data-hnl-progress-equivalent-trigger="true"
      className={`cursor-help whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 ${className || 'inline border-0 bg-transparent p-0 align-baseline text-inherit [font:inherit]'}`}
      aria-describedby={open ? id : undefined}
      onPointerEnter={event => { if (event.pointerType === 'mouse') show('hover'); }}
      onPointerLeave={event => { if (event.pointerType === 'mouse') scheduleLeave(); }}
      onFocus={event => { if (event.currentTarget.matches(':focus-visible')) show('focus'); }}
      onBlur={close}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => {
        event.stopPropagation();
        clearLeave();
        if (mode === 'pinned') close();
        else setMode('pinned');
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(); }
      }}
      onDragStart={event => { event.preventDefault(); event.stopPropagation(); }}
    >{children}</button>
    {open && createPortal(
      <div
        id={id}
        ref={tip}
        role="tooltip"
        data-hnl-progress-equivalent-tip="true"
        className={`fixed z-[170] break-words rounded-lg bg-slate-900 px-2.5 py-1.5 text-left text-[11px] font-medium leading-4 text-white shadow-lg ${position ? 'visible' : 'invisible'}`}
        style={{ ...(position ?? { left: 8, top: 8 }), maxWidth: 'min(20rem, calc(100vw - 16px))' }}
        onPointerEnter={clearLeave}
        onPointerLeave={scheduleLeave}
        onPointerDown={event => event.stopPropagation()}
        onClick={event => event.stopPropagation()}
      >{lines.map((line, index) => <div key={index}>{line}</div>)}</div>,
      document.body,
    )}
  </>;
}
