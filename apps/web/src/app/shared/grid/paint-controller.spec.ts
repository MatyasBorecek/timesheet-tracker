import { signal } from '@angular/core';
import { SLOTS_PER_DAY } from './grid-math';
import { PaintController } from './paint-controller';

const grid = (...taken: number[]): boolean[] => {
  const occupied = new Array<boolean>(SLOTS_PER_DAY).fill(false);
  for (const slot of taken) occupied[slot] = true;
  return occupied;
};

describe('PaintController', () => {
  it('starts inactive with no preview', () => {
    const paint = new PaintController(() => grid());
    expect(paint.active()).toBe(false);
    expect(paint.preview()).toBeNull();
    expect(paint.end()).toBeNull();
  });

  it('begin activates and previews the single anchor slot', () => {
    const paint = new PaintController(() => grid());
    expect(paint.begin(10)).toBe(true);
    expect(paint.active()).toBe(true);
    expect(paint.preview()).toEqual({ start: 10, end: 11 });
  });

  it('begin clamps the slot into the grid', () => {
    const paint = new PaintController(() => grid());
    expect(paint.begin(500)).toBe(true);
    expect(paint.preview()).toEqual({ start: 95, end: 96 });
  });

  it('move extends the preview in both directions', () => {
    const paint = new PaintController(() => grid());
    paint.begin(10);
    paint.move(14);
    expect(paint.preview()).toEqual({ start: 10, end: 15 });
    paint.move(6);
    expect(paint.preview()).toEqual({ start: 6, end: 11 });
  });

  it('move is ignored when not painting', () => {
    const paint = new PaintController(() => grid());
    paint.move(20);
    expect(paint.active()).toBe(false);
    expect(paint.preview()).toBeNull();
  });

  it('end returns the committed range and resets', () => {
    const paint = new PaintController(() => grid());
    paint.begin(8);
    paint.move(11);
    expect(paint.end()).toEqual({ start: 8, end: 12 });
    expect(paint.active()).toBe(false);
    expect(paint.preview()).toBeNull();
  });

  it('cancel discards the range', () => {
    const paint = new PaintController(() => grid());
    paint.begin(8);
    paint.move(11);
    paint.cancel();
    expect(paint.active()).toBe(false);
    expect(paint.preview()).toBeNull();
    expect(paint.end()).toBeNull();
  });

  it('cannot begin on an occupied slot', () => {
    const paint = new PaintController(() => grid(10));
    expect(paint.begin(10)).toBe(false);
    expect(paint.active()).toBe(false);
    expect(paint.preview()).toBeNull();
  });

  it('preview stops before an occupied slot', () => {
    const paint = new PaintController(() => grid(15));
    paint.begin(10);
    paint.move(30);
    expect(paint.preview()).toEqual({ start: 10, end: 15 });
    paint.move(2);
    expect(paint.preview()).toEqual({ start: 2, end: 11 });
  });

  it('re-evaluates occupancy when it changes mid-paint', () => {
    const occupied = signal(grid());
    const paint = new PaintController(() => occupied());
    paint.begin(10);
    paint.move(20);
    expect(paint.preview()).toEqual({ start: 10, end: 21 });
    occupied.set(grid(14));
    expect(paint.preview()).toEqual({ start: 10, end: 14 });
  });

  it('can start a new paint after finishing one', () => {
    const paint = new PaintController(() => grid());
    paint.begin(1);
    paint.end();
    expect(paint.begin(5)).toBe(true);
    expect(paint.preview()).toEqual({ start: 5, end: 6 });
  });
});
