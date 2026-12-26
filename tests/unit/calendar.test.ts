import { describe, expect, it } from 'vitest';
import { calendarLink, cleanDate, dateLabel, upcomingDays } from '../../shared/calendar';

describe('dates and calendar', () => {
  it('keeps real dates only', () => {
    for (const good of ['2026-12-29', '2026-12-29T18:30']) expect(cleanDate(good)).toBe(good);
    for (const bad of ['', 'Friday', '2026-02-30', '2026-13-01', '2026-12-29T25:00', '2026-12-29T18:30:00Z']) expect(cleanDate(bad)).toBe('');
  });
  it('fills in one hour for a time, and a whole day for a date, also over the end of a month', () => {
    const event = (start: string) => new URL(calendarLink({ title: 'Nộp báo cáo', start, place: 'Phòng A1', details: 'x' })).searchParams;
    expect(event('2026-12-31T23:30').get('dates')).toBe('20261231T233000/20270101T003000');
    expect(event('2026-12-31').get('dates')).toBe('20261231/20270101');
    expect(event('2026-12-31').get('text')).toBe('Nộp báo cáo');
    expect(event('2026-12-31').get('ctz')).toBe('Asia/Ho_Chi_Minh');
  });
  it('shows the spoken time, whatever the time zone of the computer', () => {
    expect(dateLabel('2026-12-29T18:30', 'en')).toContain('18:30');
    expect(dateLabel('2026-12-29', 'en')).not.toContain(':');
  });
  it('tells the AI the day in Vietnam, not on the server', () => {
    const days = upcomingDays(new Date('2026-12-25T18:00:00Z')).split('\n');
    expect(days[0]).toBe('It is now 01:00 on Saturday 2026-12-26.');
    expect(days[1]).toBe('Sunday 2026-12-27');
    expect(days).toHaveLength(15);
  });
});
