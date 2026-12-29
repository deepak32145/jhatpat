import { expect, it } from 'vitest';
import { durationText, percentOff, rupees } from './format.ts';

it('writes money and time the way people read them', () => {
  expect(rupees(12_345_600)).toBe('₹1,23,456');
  expect(rupees(2850)).toBe('₹28.50');
  expect(percentOff(5000, 6250)).toBe(20);
  expect([durationText(59), durationText(60), durationText(75)]).toEqual(['59 min', '1 h', '1 h 15 min']);
});
