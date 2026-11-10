import { Component, ElementRef, HostListener } from '@angular/core';
import { FormsModule } from '@angular/forms';

interface CalendarDay {
  date: Date;
  iso: string;
  inMonth: boolean;
  isToday: boolean;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function toIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseIso(value: string): Date | null {
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const date = new Date(+match[1], +match[2] - 1, +match[3]);
  // Rejects rollover dates like 2026-02-31
  return toIso(date) === trimmed ? date : null;
}

@Component({
  selector: 'app-reports',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './reports.component.html',
  styleUrl: './reports.component.css'
})
export class ReportsComponent {
  readonly weekdays = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

  dateFilter = '';
  calendarOpen = false;
  viewYear: number;
  viewMonth: number;
  generating = false;
  lastGeneratedFor = '';

  constructor(private readonly host: ElementRef<HTMLElement>) {
    const today = new Date();
    this.viewYear = today.getFullYear();
    this.viewMonth = today.getMonth();
  }

  get monthLabel(): string {
    return `${MONTH_NAMES[this.viewMonth]} ${this.viewYear}`;
  }

  get isDateInvalid(): boolean {
    return !!this.dateFilter.trim() && !parseIso(this.dateFilter);
  }

  get calendarDays(): CalendarDay[] {
    const first = new Date(this.viewYear, this.viewMonth, 1);
    const todayIso = toIso(new Date());
    return Array.from({ length: 42 }, (_, i) => {
      const date = new Date(this.viewYear, this.viewMonth, 1 - first.getDay() + i);
      const iso = toIso(date);
      return { date, iso, inMonth: date.getMonth() === this.viewMonth, isToday: iso === todayIso };
    });
  }

  onDateInput(value: string): void {
    this.dateFilter = value;
    const parsed = parseIso(value);
    if (parsed) this.showMonthOf(parsed);
  }

  toggleCalendar(): void {
    this.calendarOpen = !this.calendarOpen;
    if (this.calendarOpen) this.showMonthOf(parseIso(this.dateFilter) ?? new Date());
  }

  changeMonth(delta: number): void {
    const next = new Date(this.viewYear, this.viewMonth + delta, 1);
    this.showMonthOf(next);
  }

  selectDay(day: CalendarDay): void {
    this.dateFilter = day.iso;
    this.showMonthOf(day.date);
    this.calendarOpen = false;
  }

  selectToday(): void {
    const today = new Date();
    this.selectDay({ date: today, iso: toIso(today), inMonth: true, isToday: true });
  }

  clearDate(): void {
    this.dateFilter = '';
    this.calendarOpen = false;
  }

  startReportGeneration(): void {
    if (this.isDateInvalid) return;
    this.generating = true;
    this.lastGeneratedFor = this.dateFilter || toIso(new Date());
    // Placeholder until a report generation API exists
    setTimeout(() => (this.generating = false), 800);
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.calendarOpen) return;
    const picker = this.host.nativeElement.querySelector('.report-date-filter');
    if (picker && !picker.contains(event.target as Node)) this.calendarOpen = false;
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.calendarOpen = false;
  }

  private showMonthOf(date: Date): void {
    this.viewYear = date.getFullYear();
    this.viewMonth = date.getMonth();
  }
}
