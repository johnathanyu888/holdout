import { useEffect, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { startTutorialReward } from './tutorialRewardRenderer';

/** The tutorial's earned stars continue directly into the existing victory card. */
export function TutorialReward({ children }: { children: ComponentChildren }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const symbols = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (canvas.current && symbols.current) return startTutorialReward(canvas.current, symbols.current);
  }, []);
  return <div class="tutorial-reward" role="status" aria-label="Tutorial complete. Three stars earned.">
    <canvas ref={canvas} aria-hidden="true" />
    <div ref={symbols} hidden>{children}</div>
  </div>;
}
