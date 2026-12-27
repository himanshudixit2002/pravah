import { describe, expect, it } from 'vitest';
import {
  directionsHref,
  formatAddress,
  geoHref,
  mailtoHref,
  safeExternalUrl,
  telHref,
  whatsappHref,
} from './contact-links';

describe('contact links', () => {
  it('dials Indian numbers in international form', () => {
    expect(telHref('98765 43210')).toBe('tel:+919876543210');
    expect(telHref('+91-98765-43210')).toBe('tel:+919876543210');
  });

  it('gives no link for missing or unparseable numbers', () => {
    expect(telHref(null)).toBeNull();
    expect(telHref('call me')).toBeNull();
    expect(whatsappHref('12')).toBeNull();
  });

  it('opens WhatsApp without the plus sign and with an optional message', () => {
    expect(whatsappHref('9876543210')).toBe('https://wa.me/919876543210');
    expect(whatsappHref('9876543210', 'Hi, is the masala chai available?')).toBe(
      'https://wa.me/919876543210?text=Hi%2C+is+the+masala+chai+available%3F',
    );
  });

  it('formats an address skipping empty parts', () => {
    expect(
      formatAddress({ line1: '12 FC Road', line2: null, city: 'Pune', state: 'Maharashtra', postalCode: '411004' }),
    ).toBe('12 FC Road, Pune, Maharashtra 411004');
    expect(formatAddress({ line1: null, line2: null, city: null, state: null, postalCode: null })).toBe('');
  });

  it('prefers coordinates for directions and falls back to the address', () => {
    expect(directionsHref({ location: { latitude: 18.52, longitude: 73.85 }, address: 'ignored' })).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=18.52%2C73.85',
    );
    expect(directionsHref({ location: null, address: 'FC Road, Pune' })).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=FC+Road%2C+Pune',
    );
    expect(directionsHref({ location: null, address: '  ' })).toBeNull();
  });

  it('builds geo: URIs with an encoded label', () => {
    expect(geoHref({ latitude: 18.52, longitude: 73.85 }, 'Chai Point')).toBe(
      'geo:18.52,73.85?q=18.52,73.85(Chai%20Point)',
    );
    expect(geoHref(null)).toBeNull();
  });

  it('accepts only plausible emails and http(s) websites', () => {
    expect(mailtoHref('hello@chaipoint.in')).toBe('mailto:hello@chaipoint.in');
    expect(mailtoHref('not an email')).toBeNull();
    expect(safeExternalUrl('chaipoint.in')).toBe('https://chaipoint.in/');
    expect(safeExternalUrl('http://chaipoint.in/menu')).toBe('http://chaipoint.in/menu');
    expect(safeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(safeExternalUrl('')).toBeNull();
  });
});
