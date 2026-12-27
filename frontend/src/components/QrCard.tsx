"use client";

import React, { useMemo } from "react";

/**
 * Deterministic crisp vector QR-style matrix SVG (zero external network calls).
 */
export function QrCard({ value, size = 168 }: { value: string; size?: number }) {
  const cells = 21;
  const matrix = useMemo(() => {
    const grid: boolean[][] = Array.from({ length: cells }, () => Array(cells).fill(false));
    const drawFinder = (ox: number, oy: number) => {
      for (let y = 0; y < 7; y++) {
        for (let x = 0; x < 7; x++) {
          const border = x === 0 || x === 6 || y === 0 || y === 6;
          const inner = x >= 2 && x <= 4 && y >= 2 && y <= 4;
          grid[oy + y][ox + x] = border || inner;
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(cells - 7, 0);
    drawFinder(0, cells - 7);

    let seed = 2166136261;
    for (let i = 0; i < value.length; i++) {
      seed ^= value.charCodeAt(i);
      seed = Math.imul(seed, 16777619);
    }

    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        const inTL = x < 8 && y < 8;
        const inTR = x >= cells - 8 && y < 8;
        const inBL = x < 8 && y >= cells - 8;
        if (inTL || inTR || inBL) continue;
        seed ^= (x * 31 + y * 17) & 0xff;
        seed = Math.imul(seed, 16777619);
        grid[y][x] = (Math.abs(seed) % 10) < 5;
      }
    }
    return grid;
  }, [value]);

  const cellSize = size / cells;

  return (
    <div className="inline-flex rounded-2xl border border-neutral-200 bg-white p-3 shadow-sm">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR Code">
        <rect width={size} height={size} fill="#FFFFFF" />
        {matrix.map((row, y) =>
          row.map((on, x) =>
            on ? (
              <rect
                key={`${x}-${y}`}
                x={x * cellSize}
                y={y * cellSize}
                width={cellSize + 0.25}
                height={cellSize + 0.25}
                rx={cellSize * 0.22}
                fill="#0A0A0A"
              />
            ) : null
          )
        )}
      </svg>
    </div>
  );
}
