import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { CircleMarker, DiamondMarker, SquareMarker } from '../charts/TrendChart';
import { isPlotPoint } from '../../lib/chartPoint';

describe('TrendChart markers', () => {
  it('draw nothing for a night with no price (Recharts passes null), and a shape otherwise', () => {
    for (const Marker of [CircleMarker, SquareMarker, DiamondMarker]) {
      for (const bad of [{ cx: 10, cy: null }, { cx: null, cy: 10 }, { cx: 10 }, { cx: Number.NaN, cy: 5 }]) {
        const { container, unmount } = render(<svg><Marker {...bad} stroke="#000" /></svg>);
        expect(container.querySelector('svg')?.childElementCount).toBe(0);
        unmount();
      }
      const { container } = render(<svg><Marker cx={10} cy={20} stroke="#000" /></svg>);
      const shape = container.querySelector('svg')?.firstElementChild;
      expect(shape).not.toBeNull();
      expect(shape?.outerHTML).not.toMatch(/null|NaN|undefined/);
    }
    expect(isPlotPoint({ cx: 0, cy: 0 })).toBe(true);
  });
});
