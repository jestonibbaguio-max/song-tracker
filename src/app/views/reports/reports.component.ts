import { AfterViewInit, Component, DoCheck, ElementRef, HostListener, OnDestroy, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { Chart, ChartConfiguration } from 'chart.js';
import { SharedDataService } from '../../services/shared-data.service';

interface CalendarDay {
  date: Date;
  iso: string;
  inMonth: boolean;
  isToday: boolean;
}

type ReportChart = 'summary' | 'details';
type ComboChart = Chart<'bar' | 'line', number[], string>;

interface ChartPoint {
  label: string;
  target: number;
  current: number;
}

interface ReportChartSettings {
  xTitle: string;
  yTitle: string;
  yMin: number;
  yMax: number;
  yStep: number;
  points: ChartPoint[];
}

interface ChartDraft extends Omit<ReportChartSettings, 'yMin' | 'yMax' | 'yStep' | 'points'> {
  yMin: number | null;
  yMax: number | null;
  yStep: number | null;
  points: { label: string; target: number | null; current: number | null }[];
}

const ATTENDANCE_LABELS = ['WFH', 'RTO', 'NITC', 'VL', 'SL', 'EL'] as const;

interface ReportAttendance {
  label: typeof ATTENDANCE_LABELS[number];
  count: number | null;
  eids: string;
}

interface SavedReport {
  group: string;
  date: string;
  attendance: ReportAttendance[];
  onboardedEntry: string;
  onboardedEntries: string[];
  deploymentEntry: string;
  deploymentEntries: string[];
  charts: Record<ReportChart, ReportChartSettings>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isChartSettings(value: unknown): value is ReportChartSettings {
  if (!isRecord(value) || typeof value['xTitle'] !== 'string' || typeof value['yTitle'] !== 'string') return false;
  const min = value['yMin'], max = value['yMax'], step = value['yStep'];
  return typeof min === 'number' && Number.isFinite(min) &&
    typeof max === 'number' && Number.isFinite(max) && max > min &&
    typeof step === 'number' && Number.isFinite(step) && step > 0 &&
    step <= max - min && (max - min) / step <= 100 &&
    Array.isArray(value['points']) && value['points'].length === 5 &&
    value['points'].every((point: unknown) => isRecord(point) &&
      typeof point['label'] === 'string' && !!point['label'].trim() &&
      typeof point['target'] === 'number' && Number.isFinite(point['target']) && point['target'] >= min && point['target'] <= max &&
      typeof point['current'] === 'number' && Number.isFinite(point['current']) && point['current'] >= min && point['current'] <= max);
}

function isSavedReport(value: unknown): value is SavedReport {
  return isRecord(value) && typeof value['group'] === 'string' &&
    typeof value['date'] === 'string' && !!parseIso(value['date']) &&
    Array.isArray(value['attendance']) && value['attendance'].length === ATTENDANCE_LABELS.length &&
    value['attendance'].every((row: unknown, index: number) => isRecord(row) &&
      row['label'] === ATTENDANCE_LABELS[index] && typeof row['eids'] === 'string' &&
      (row['count'] === null || (typeof row['count'] === 'number' && Number.isFinite(row['count'])))) &&
    typeof value['onboardedEntry'] === 'string' && typeof value['deploymentEntry'] === 'string' &&
    Array.isArray(value['onboardedEntries']) && value['onboardedEntries'].every((entry: unknown) => typeof entry === 'string') &&
    Array.isArray(value['deploymentEntries']) && value['deploymentEntries'].every((entry: unknown) => typeof entry === 'string') &&
    isRecord(value['charts']) && isChartSettings(value['charts']['summary']) && isChartSettings(value['charts']['details']);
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
export class ReportsComponent implements AfterViewInit, DoCheck, OnDestroy {
  readonly weekdays = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

  @ViewChild('summaryChart') private summaryChartElement!: ElementRef<HTMLCanvasElement>;
  @ViewChild('detailsChart') private detailsChartElement!: ElementRef<HTMLCanvasElement>;
  @ViewChild('chartEditor') private chartEditor!: ElementRef<HTMLDialogElement>;

  dateFilter = '';
  calendarOpen = false;
  viewYear: number;
  viewMonth: number;
  savedDate = '';
  reportError = '';
  reportMessage = '';
  reportLoadFailed = false;
  attendance: ReportAttendance[] = this.emptyAttendance();
  chartError = '';
  editingChart: ReportChart | null = null;
  chartDraft: ChartDraft | null = null;
  chartFormError = '';
  onboardedEntry = '';
  onboardedEntries: string[] = [];
  deploymentEntry = '';
  deploymentEntries: string[] = [];
  onboardedSuggestionsOpen = false;
  activeOnboardedSuggestion = -1;

  get onboardedSuggestions() {
    const query = this.onboardedEntry.trim().toLowerCase();
    const selectedEids = new Set(this.onboardedEntries.map(entry => entry.trim().toLowerCase()));
    return this.sharedData.onboardingResources.filter(resource =>
      resource.eid && resource.eid.toLowerCase().includes(query) &&
      !selectedEids.has(resource.eid.trim().toLowerCase())
    );
  }

  openOnboardedSuggestions(): void {
    this.onboardedSuggestionsOpen = true;
    this.activeOnboardedSuggestion = -1;
  }

  closeOnboardedSuggestions(): void {
    this.onboardedSuggestionsOpen = false;
    this.activeOnboardedSuggestion = -1;
  }

  selectOnboardedSuggestion(eid: string): void {
    this.onboardedEntry = eid;
    this.closeOnboardedSuggestions();
  }

  onOnboardedKeydown(event: KeyboardEvent): void {
    const suggestions = this.onboardedSuggestions;
    if (event.key === 'Escape') {
      this.closeOnboardedSuggestions();
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && suggestions.length) {
      event.preventDefault();
      this.onboardedSuggestionsOpen = true;
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      this.activeOnboardedSuggestion = this.activeOnboardedSuggestion < 0
        ? (direction === 1 ? 0 : suggestions.length - 1)
        : (this.activeOnboardedSuggestion + direction + suggestions.length) % suggestions.length;
      this.host.nativeElement.querySelector(`#report-onboarded-option-${this.activeOnboardedSuggestion}`)
        ?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && this.onboardedSuggestionsOpen && this.activeOnboardedSuggestion >= 0) {
      event.preventDefault();
      const suggestion = suggestions[this.activeOnboardedSuggestion];
      if (suggestion) this.selectOnboardedSuggestion(suggestion.eid);
    }
  }

  addOnboardedEntry(): void {
    const entry = this.onboardedEntry.trim();
    if (!entry) {
      return;
    }
    this.onboardedEntries.unshift(entry);
    this.onboardedEntry = '';
    this.closeOnboardedSuggestions();
  }

  addDeploymentEntry(): void {
    const entry = this.deploymentEntry.trim();
    if (!entry) {
      return;
    }
    this.deploymentEntries.unshift(entry);
    this.deploymentEntry = '';
  }

  private readonly chartSettings: Record<ReportChart, ReportChartSettings> = {
    summary: this.initialChartSettings([30,25,20,15,10], [26,21,16,12,8]),
    details: this.initialChartSettings([24,20,16,12,8], [22,17,14,10,6])

  };
  private summaryChart?: ComboChart;
  private detailsChart?: ComboChart;
  private destroyed = false;
  private lastGroup: string | null = null;

  get hasSelectedGroup(): boolean {
    return !!this.sharedData.attendanceGroup;
  }

  get isEditingReport(): boolean {
    return !!this.savedDate;
  }

  constructor(private readonly host: ElementRef<HTMLElement>, public readonly sharedData: SharedDataService) {
    const today = new Date();
    this.viewYear = today.getFullYear();
    this.viewMonth = today.getMonth();
  }

  ngAfterViewInit(): void {
    void this.initializeCharts();
  }

  ngDoCheck(): void {
    if (this.lastGroup !== this.sharedData.attendanceGroup) {
      this.lastGroup = this.sharedData.attendanceGroup;
      this.loadReport();
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.summaryChart?.destroy();
    this.detailsChart?.destroy();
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
    if (!this.isDateInvalid) this.loadReport();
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
    this.loadReport();
  }

  selectToday(): void {
    const today = new Date();
    this.selectDay({ date: today, iso: toIso(today), inMonth: true, isToday: true });
  }

  clearDate(): void {
    this.dateFilter = '';
    this.calendarOpen = false;
    this.loadReport();
  }

  saveReport(): void {
    if (this.reportLoadFailed) return;
    this.reportError = '';
    this.reportMessage = '';
    if (!this.hasSelectedGroup || this.isDateInvalid || this.editingChart) {
      this.reportError = 'Select a group and a valid date, and finish editing the chart before saving.';
      return;
    }
    const date = this.savedDate || this.dateFilter.trim() || toIso(new Date());
    const report: SavedReport = {
      group: this.sharedData.attendanceGroup, date,
      attendance: this.attendance,
      onboardedEntry: this.onboardedEntry, onboardedEntries: this.onboardedEntries,
      deploymentEntry: this.deploymentEntry, deploymentEntries: this.deploymentEntries,
      charts: this.chartSettings
    };
    try {
      if (!this.isEditingReport && localStorage.getItem(this.storageKey(report.group, date)) !== null) {
        this.reportError = `A report already exists for ${date}. Select that date again to load and edit it instead.`;
        return;
      }
      localStorage.setItem(this.storageKey(report.group, date), JSON.stringify(report));
      const action = this.isEditingReport ? 'updated' : 'saved';
      this.savedDate = date;
      this.dateFilter = date;
      const parsed = parseIso(date);
      if (parsed) this.showMonthOf(parsed);
      this.reportMessage = `Report ${action} for ${date}.`;
    } catch (error) {
      console.error('Unable to save report.', error);
      this.reportError = 'Unable to save report to local storage. Your changes have not been saved.';
    }
  }

  private storageKey(group: string, date: string): string {
    return `reports:${group}:${date}`;
  }

  private emptyAttendance(): ReportAttendance[] {
    return ATTENDANCE_LABELS.map(label => ({ label, count: null, eids: '' }));
  }

  private loadReport(): void {
    if (this.editingChart) this.closeChartEditor();
    this.closeOnboardedSuggestions();
    this.savedDate = '';
    this.reportError = '';
    this.reportMessage = '';
    this.reportLoadFailed = false;
    this.attendance = this.emptyAttendance();
    this.onboardedEntry = '';
    this.onboardedEntries = [];
    this.deploymentEntry = '';
    this.deploymentEntries = [];
    this.chartSettings.summary = this.initialChartSettings([30,25,20,15,10], [26,21,16,12,8]);
    this.chartSettings.details = this.initialChartSettings([24,20,16,12,8], [22,17,14,10,6]);
    if (this.hasSelectedGroup && !this.isDateInvalid) {
      const group = this.sharedData.attendanceGroup;
      const date = this.dateFilter.trim() || toIso(new Date());
      try {
        const raw = localStorage.getItem(this.storageKey(group, date));
        if (raw !== null) {
          const report: unknown = JSON.parse(raw);
          if (!isSavedReport(report) || report.group !== group || report.date !== date) {
            throw new Error('Invalid saved report data.');
          }
          this.savedDate = report.date;
          this.attendance = report.attendance;
          this.onboardedEntry = report.onboardedEntry;
          this.onboardedEntries = report.onboardedEntries;
          this.deploymentEntry = report.deploymentEntry;
          this.deploymentEntries = report.deploymentEntries;
          this.chartSettings.summary = report.charts.summary;
          this.chartSettings.details = report.charts.details;
        } else if (this.dateFilter) {
          this.reportMessage = `No saved report found for ${date}. Fill in the panels and select Save report to add a report for this date.`;
        }
      } catch (error) {
        console.error('Unable to load saved report.', error);
        this.reportLoadFailed = true;
        this.reportError = 'Unable to load the saved report. Stored data has not been changed.';
      }
    }
    this.refreshChart(this.summaryChart, this.chartSettings.summary);
    this.refreshChart(this.detailsChart, this.chartSettings.details);
  }

  private refreshChart(chart: ComboChart | undefined, settings: ReportChartSettings): void {
    if (!chart) return;
    const config = this.chartConfig(settings);
    chart.data = config.data;
    chart.options = config.options;
    chart.update();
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

  openChartEditor(chart: ReportChart): void {
    this.editingChart = chart;
    const settings = this.chartSettings[chart];
    this.chartDraft = { ...settings, points: settings.points.map(point => ({ ...point })) };
    this.chartFormError = '';
    this.calendarOpen = false;
    this.chartEditor.nativeElement.showModal();
  }

  closeChartEditor(): void {
    this.chartEditor.nativeElement.close();
    this.editingChart = null;
    this.chartDraft = null;
    this.chartFormError = '';
  }

  saveChartSettings(): void {
    const draft = this.chartDraft;
    const chart = this.editingChart === 'summary' ? this.summaryChart : this.detailsChart;
    if (!draft || !this.editingChart || !chart) {
      this.chartFormError = 'The chart is not ready. Close this dialog and try again.';
      return;
    }

    const { yMin, yMax, yStep } = draft;
    if (yMin === null || yMax === null || yStep === null ||
        !Number.isFinite(yMin) || !Number.isFinite(yMax) || !Number.isFinite(yStep) ||
        yMax <= yMin || yStep <= 0 || yStep > yMax - yMin) {
      this.chartFormError = 'Enter finite Y-axis numbers: maximum must exceed minimum, and the tick interval must be positive and no larger than the range.';
      return;
    }
    if ((yMax - yMin) / yStep > 100) {
      this.chartFormError = 'Choose a larger tick interval (at most 100 intervals are allowed).';
      return;
    }

    const points: ChartPoint[] = [];
    for (const point of draft.points) {
      if (!point.label.trim() || point.target === null || point.current === null ||
          !Number.isFinite(point.target) || !Number.isFinite(point.current)) {
        this.chartFormError = 'Each of the five points needs an X-axis label and numeric target and current status values.';
        return;
      }
      if (point.target < yMin || point.target > yMax || point.current < yMin || point.current > yMax) {
        this.chartFormError = 'All target and current status values must fit within the Y-axis minimum and maximum.';
        return;
      }
      points.push({ label: point.label.trim(), target: point.target, current: point.current });
    }

    const settings: ReportChartSettings = {
      xTitle: draft.xTitle.trim(), yTitle: draft.yTitle.trim(), yMin, yMax, yStep, points
    };
    const config = this.chartConfig(settings);
    chart.data = config.data;
    chart.options = config.options;
    chart.update();
    this.chartSettings[this.editingChart] = settings;
    this.closeChartEditor();
  }

  private initialChartSettings(targets: number[], currentStatus: number[]): ReportChartSettings {
    return {
      xTitle: '', yTitle: '', yMin: 0, yMax: 30, yStep: 10,
      points: targets.map((target, index) => ({
        label: `Week ${index + 1}`, target, current: currentStatus[index]
      }))
    };
  }

  private showMonthOf(date: Date): void {
    this.viewYear = date.getFullYear();
    this.viewMonth = date.getMonth();
  }

  private async initializeCharts(): Promise<void> {
    try {
      const chartJs = await import('chart.js');
      if (this.destroyed) return;

      chartJs.Chart.register(
        chartJs.BarController,
        chartJs.BarElement,
        chartJs.CategoryScale,
        chartJs.Legend,
        chartJs.LinearScale,
        chartJs.LineController,
        chartJs.LineElement,
        chartJs.PointElement,
        chartJs.Tooltip
      );

      this.summaryChart = new chartJs.Chart(this.summaryChartElement.nativeElement, this.chartConfig(this.chartSettings.summary));
      this.detailsChart = new chartJs.Chart(this.detailsChartElement.nativeElement, this.chartConfig(this.chartSettings.details));
    } catch (error) {
      console.error('Unable to load report charts.', error);
      this.chartError = 'Unable to load report charts.';
    }
  }

  private chartConfig(settings: ReportChartSettings) {
    return {
      type: 'bar' as const,
      data: {
        labels: settings.points.map(point => point.label),
        datasets: [
          {
            type: 'bar' as const,
            label: 'Target',
            data: settings.points.map(point => point.target),
            backgroundColor: 'rgba(161, 0, 255, 0.18)',
            borderColor: '#A100FF',
            borderWidth: 1,
            borderRadius: 4,
            maxBarThickness: 36
          },
          {
            type: 'line' as const,
            label: 'Current status',
            data: settings.points.map(point => point.current),
            borderColor: '#D4A017',
            backgroundColor: '#D4A017',
            borderWidth: 2,
            pointRadius: 4,
            pointHoverRadius: 6,
            tension: 0.3
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: 'index' as const,
          intersect: false
        },
        plugins: {
          legend: {
            position: 'bottom' as const
          }
        },
        scales: {
          x: {
            title: { display: !!settings.xTitle, text: settings.xTitle },
            grid: {
              display: false
            }
          },
          y: {
            title: { display: !!settings.yTitle, text: settings.yTitle },
            min: settings.yMin,
            max: settings.yMax,
            ticks: {
              stepSize: settings.yStep
            }
          }
        }
      }
    } satisfies ChartConfiguration<'bar' | 'line', number[], string>;
  }
}
