import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { MONTH_NAMES, countMonths, currentMonth, formatMonth, formatMonthRange, monthIndex } from '../../utils/monthPeriod';

function MonthCalendarPicker({ mode = 'single', value, onChange, minMonths = 1, maxMonths, minDate, maxDate, panelAlign = 'xl' }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [year, setYear] = useState(Number((mode === 'single' ? value : value?.from)?.slice(0, 4)) || Number(currentMonth().slice(0, 4)));
  const root = useRef(null);
  const isRange = mode === 'range';
  const selected = isRange ? value?.from : value;
  const activeMonth = currentMonth();
  const label = isRange ? formatMonthRange(value ?? {}) : formatMonth(value);
  const min = minDate?.slice(0, 7);
  const max = maxDate?.slice(0, 7);
  const monthsSelected = isRange ? countMonths(draft?.from, draft?.to) : 1;
  const valid = !isRange || (monthsSelected >= minMonths && (!maxMonths || monthsSelected <= maxMonths));

  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (event.key === 'Escape' || (event.type === 'pointerdown' && !root.current?.contains(event.target))) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); };
  }, [open]);

  const choose = (month) => {
    if (!isRange) { onChange(month); setOpen(false); return; }
    if (!draft?.from || draft?.to) { setDraft({ from: month, to: null }); return; }
    setDraft(monthIndex(month) < monthIndex(draft.from)
      ? { from: month, to: draft.from }
      : { from: draft.from, to: month });
  };
  const openPanel = () => {
    setDraft(value);
    setYear(Number((isRange ? value?.from : value)?.slice(0, 4)) || Number(activeMonth.slice(0, 4)));
    setOpen(!open);
  };

  return <div ref={root} className="relative min-w-0">
    <button type="button" onClick={openPanel} aria-expanded={open} aria-label={isRange ? 'Pilih rentang bulan' : 'Pilih bulan'} className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-[#E7E6E1] bg-white px-3 py-2 text-left text-xs font-medium text-[#55534D] focus-visible:outline-2 focus-visible:outline-[#84CC16] sm:w-auto">
      <CalendarDays size={15} className="shrink-0 text-[#8A887F]"/><span className="min-w-0 flex-1 truncate">{label}</span><ChevronDown size={14} className="shrink-0 text-[#8A887F]"/>
    </button>
    {open && <div className={`absolute left-0 z-50 mt-2 w-[min(21rem,calc(100vw-1.5rem))] max-w-[calc(100vw-1.5rem)] rounded-2xl border border-[#E7E6E1] bg-white p-3 shadow-xl sm:p-4 ${panelAlign === 'md' ? 'md:right-0 md:left-auto' : 'xl:right-0 xl:left-auto'}`}>
      <div className="mb-3 flex items-center justify-between"><button type="button" onClick={() => setYear(year - 1)} aria-label="Tahun sebelumnya" className="grid h-11 w-11 place-items-center rounded-lg hover:bg-[#F5F5F0]"><ChevronLeft size={16}/></button><strong className="text-sm">{year}</strong><button type="button" onClick={() => setYear(year + 1)} aria-label="Tahun berikutnya" className="grid h-11 w-11 place-items-center rounded-lg hover:bg-[#F5F5F0]"><ChevronRight size={16}/></button></div>
      <div className="grid grid-cols-3 gap-2">{MONTH_NAMES.map((name, index) => {
        const month = `${year}-${String(index + 1).padStart(2, '0')}`;
        const disabled = (min && monthIndex(month) < monthIndex(min)) || (max && monthIndex(month) > monthIndex(max));
        const picked = isRange ? draft?.from === month || draft?.to === month : selected === month;
        const between = isRange && draft?.from && draft?.to && monthIndex(month) > monthIndex(draft.from) && monthIndex(month) < monthIndex(draft.to);
        return <button key={month} type="button" disabled={disabled} onClick={() => choose(month)} aria-pressed={picked} className={`min-h-11 rounded-xl px-1 py-2 text-xs transition disabled:cursor-not-allowed disabled:opacity-30 ${picked ? 'bg-[#111111] font-semibold text-white' : between ? 'bg-[#EAF7C7] text-[#283817]' : month === activeMonth ? 'border border-[#84CC16] bg-[#F6FBEA]' : 'hover:bg-[#F5F5F0]'}`}>{name}</button>;
      })}</div>
      {isRange && <div className="mt-4 border-t border-[#E7E6E1] pt-3"><p className="text-xs text-[#77756E]">{draft?.from ? formatMonthRange(draft) : 'Pilih bulan awal, lalu bulan akhir.'}</p>{!valid && <p role="status" className="mt-1 text-xs text-[#C34242]">Pilih minimal {minMonths} bulan{maxMonths ? ` dan maksimal ${maxMonths} bulan` : ''} berturut-turut.</p>}<button type="button" disabled={!valid} onClick={() => { onChange(draft); setOpen(false); }} className="mt-3 min-h-11 w-full rounded-xl bg-[#111111] px-4 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">Terapkan</button></div>}
    </div>}
  </div>;
}

MonthCalendarPicker.propTypes = { mode: PropTypes.oneOf(['single', 'range']), value: PropTypes.oneOfType([PropTypes.string, PropTypes.shape({ from: PropTypes.string, to: PropTypes.string })]), onChange: PropTypes.func.isRequired, minMonths: PropTypes.number, maxMonths: PropTypes.number, minDate: PropTypes.string, maxDate: PropTypes.string, panelAlign: PropTypes.oneOf(['md', 'xl']) };
export default MonthCalendarPicker;
