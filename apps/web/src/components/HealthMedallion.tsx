interface Props {
  /** 0 to 100, or null while there is nothing to score yet: the medallion then shows a dash. */
  score: number | null;
  /** What a screen reader says for the number shown in the middle. */
  label: string;
}

/** The health score on a thick gold disc: the bright arc is the score out of 100. */
export function HealthMedallion({ score, label }: Props) {
  const clamped = score === null ? 0 : Math.min(100, Math.max(0, score));
  return (
    <span className="pp-medal" data-testid="health-medallion">
      <span className="pp-medal-disc">
        <span
          className="pp-medal-arc"
          aria-hidden="true"
          style={{ ['--score' as string]: clamped }}
        />
        <span className="pp-medal-face">
          <span aria-label={label} className="text-3xl font-bold">
            {score === null ? '\u2013' : score}
          </span>
        </span>
      </span>
    </span>
  );
}
