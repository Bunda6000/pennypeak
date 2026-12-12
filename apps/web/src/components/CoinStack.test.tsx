import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CoinStack, coinsFor } from './CoinStack';
import { HealthMedallion } from './HealthMedallion';

afterEach(cleanup);

describe('coinsFor', () => {
  it('rounds down to twelfths, but any progress shows a coin', () => {
    expect(coinsFor(0)).toBe(0);
    expect(coinsFor(-1)).toBe(0);
    expect(coinsFor(0.01)).toBe(1);
    expect(coinsFor(0.62)).toBe(7);
    expect(coinsFor(0.38)).toBe(4);
    expect(coinsFor(0.999)).toBe(11);
    expect(coinsFor(1)).toBe(12);
    expect(coinsFor(3)).toBe(12);
    expect(coinsFor(Number.NaN)).toBe(0);
  });
});

describe('CoinStack', () => {
  it('draws filled coins and dashed places for the rest, with a spoken label', () => {
    const { container } = render(<CoinStack progress={0.62} label="Fund: 62%" />);
    const stack = screen.getByRole('img', { name: 'Fund: 62%' });
    expect(stack.getAttribute('data-coins')).toBe('7');
    expect(container.querySelectorAll('.pp-stack-coin')).toHaveLength(7);
    expect(container.querySelectorAll('.pp-stack-slot')).toHaveLength(5);
  });
});

describe('HealthMedallion', () => {
  it('shows the score and keeps the arc within 0 to 100', () => {
    const { container } = render(<HealthMedallion score={140} label="Score 140" />);
    expect(screen.getByLabelText('Score 140').textContent).toBe('140');
    expect(
      (container.querySelector('.pp-medal-arc') as HTMLElement).style.getPropertyValue('--score'),
    ).toBe('100');
  });
});
