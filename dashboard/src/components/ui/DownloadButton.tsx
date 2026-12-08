import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, Download } from 'lucide-react';

/** Each export returns the number of data rows it wrote (downloadCsv already does). */
type ExportFn = () => number | void;

function useDownloadStatus() {
  const [status, setStatus] = useState('');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const run = (fn: ExportFn) => {
    const count = fn();
    window.clearTimeout(timer.current);
    setStatus(typeof count === 'number' ? `Downloaded ${count.toLocaleString('en-IN')} ${count === 1 ? 'row' : 'rows'}` : 'Download started');
    timer.current = window.setTimeout(() => setStatus(''), 4000);
  };
  return { status, run };
}

function Status({ text }: { text: string }) {
  return (
    <span role="status" aria-live="polite" className="text-xs font-medium text-ink-secondary">
      {text}
    </span>
  );
}

interface DownloadButtonProps {
  onDownload: ExportFn;
  /** Rows the export would contain; the button is disabled at 0. */
  rowCount: number;
  label?: string;
  className?: string;
  title?: string;
}

export function DownloadButton({ onDownload, rowCount, label = 'Download CSV', className = '', title }: DownloadButtonProps) {
  const { status, run } = useDownloadStatus();
  const disabled = rowCount === 0;
  return (
    <span className={`inline-flex flex-wrap items-center gap-2 ${className}`}>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        disabled={disabled}
        onClick={() => run(onDownload)}
        title={disabled ? 'Nothing to download for the current filters' : title}
      >
        <Download aria-hidden="true" size={14} /> {label}
      </button>
      <Status text={status} />
    </span>
  );
}

export interface DownloadMenuItem {
  label: string;
  description?: string;
  onSelect: ExportFn;
  disabled?: boolean;
}

interface DownloadMenuProps {
  items: DownloadMenuItem[];
  label?: string;
  className?: string;
  /** Which edge of the button the menu lines up with. */
  align?: 'left' | 'right';
}

/** One button that opens a keyboard-navigable list of CSV exports. */
export function DownloadMenu({ items, label = 'Download CSV', className = '', align = 'right' }: DownloadMenuProps) {
  const { status, run } = useDownloadStatus();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const wrapper = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const allDisabled = items.every(item => item.disabled);

  const enabledIndexes = items.map((item, index) => (item.disabled ? -1 : index)).filter(index => index >= 0);
  const focusItem = (index: number) => itemRefs.current[index]?.focus();
  const firstEnabled = enabledIndexes[0] ?? -1;

  useEffect(() => {
    if (!open) return;
    if (firstEnabled >= 0) itemRefs.current[firstEnabled]?.focus();
    const onPointer = (event: PointerEvent) => {
      if (wrapper.current && !wrapper.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open, firstEnabled]);

  const close = (returnFocus = true) => {
    setOpen(false);
    if (returnFocus) trigger.current?.focus();
  };

  const onMenuKeyDown = (event: React.KeyboardEvent) => {
    const current = itemRefs.current.findIndex(element => element === document.activeElement);
    const position = enabledIndexes.indexOf(current);
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    else if (event.key === 'Tab') setOpen(false);
    else if (event.key === 'ArrowDown') { event.preventDefault(); focusItem(enabledIndexes[(position + 1) % enabledIndexes.length]); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); focusItem(enabledIndexes[(position - 1 + enabledIndexes.length) % enabledIndexes.length]); }
    else if (event.key === 'Home') { event.preventDefault(); focusItem(enabledIndexes[0]); }
    else if (event.key === 'End') { event.preventDefault(); focusItem(enabledIndexes[enabledIndexes.length - 1]); }
  };

  return (
    <span ref={wrapper} className={`relative inline-flex flex-wrap items-center gap-2 ${className}`}>
      <button
        ref={trigger}
        type="button"
        className="btn btn-secondary btn-sm"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={allDisabled}
        title={allDisabled ? 'Nothing to download for the current filters' : undefined}
        onClick={() => setOpen(value => !value)}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' && !open) { event.preventDefault(); setOpen(true); }
        }}
      >
        <Download aria-hidden="true" size={14} /> {label}
        <ChevronDown aria-hidden="true" size={14} />
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
          className={`popover absolute top-full z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] border border-line p-1 ${align === 'right' ? 'right-0' : 'left-0'}`}
        >
          {items.map((item, index) => (
            <button
              key={item.label}
              ref={element => { itemRefs.current[index] = element; }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={item.disabled}
              aria-disabled={item.disabled || undefined}
              onClick={() => { close(); run(item.onSelect); }}
              className="flex min-h-11 w-full flex-col items-start justify-center rounded-md px-3 py-2 text-left text-sm text-ink-primary hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="font-medium">{item.label}</span>
              {item.description && <span className="text-xs text-ink-muted">{item.description}{item.disabled ? ' · no rows' : ''}</span>}
            </button>
          ))}
        </div>
      )}
      <Status text={status} />
    </span>
  );
}
