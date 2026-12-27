import { contactActions, hoursFor, weekdayIn, weekHours } from './storefront-model';

describe('contactActions', () => {
  it('builds dialler, WhatsApp and directions links', () => {
    expect(
      contactActions(
        { phone: '+919876543210', whatsapp: null, email: null, website: null },
        { addressLine: 'FC Road', city: 'Pune', latitude: 18.52, longitude: 73.84 },
        'Chai Point',
      ),
    ).toEqual({
      call: 'tel:+919876543210',
      whatsapp: 'https://wa.me/919876543210',
      directions: 'https://www.google.com/maps/dir/?api=1&destination=18.52%2C73.84',
    });
  });

  it('prefers the WhatsApp number, falls back to the address and omits what is missing', () => {
    expect(
      contactActions(
        { phone: null, whatsapp: '+91 91234 56789', email: null, website: null },
        { addressLine: 'MG Road', city: null, latitude: null, longitude: null },
        'Biryani House',
      ),
    ).toEqual({
      call: null,
      whatsapp: 'https://wa.me/919123456789',
      directions: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent('Biryani House, MG Road')}`,
    });
    expect(
      contactActions({ phone: null, whatsapp: null, email: null, website: null }, null, 'X'),
    ).toEqual({ call: null, whatsapp: null, directions: null });
  });
});

describe('opening hours', () => {
  const hours = [
    { day: 'mon' as const, opens: '16:00', closes: '22:00' },
    { day: 'mon' as const, opens: '09:00', closes: '13:00' },
    { day: 'sat' as const, opens: '10:00', closes: '01:00' },
  ];

  it('finds the weekday in the business zone', () => {
    // 2026-10-26T20:00Z is Tuesday 01:30 in India and still Monday in UTC.
    expect(weekdayIn(Date.parse('2026-10-26T20:00:00Z'), 'Asia/Kolkata')).toBe('tue');
    expect(weekdayIn(Date.parse('2026-10-26T20:00:00Z'), 'UTC')).toBe('mon');
  });

  it("orders a day's windows and lays out the week Monday first", () => {
    expect(hoursFor(hours, 'mon').map((window) => window.opens)).toEqual(['09:00', '16:00']);
    const week = weekHours(hours);
    expect(week.map((day) => day.day)).toEqual(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
    expect(week[1]?.windows).toEqual([]);
    expect(week[5]?.windows).toHaveLength(1);
  });
});
